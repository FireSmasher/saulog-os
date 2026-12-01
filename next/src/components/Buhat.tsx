import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Move } from './Move'
import '../styles/buhat.css'
import { localDate } from '../lib/day'
import { fullDate } from '../lib/dates'
import {
  clockActive,
  clockPaused,
  exerciseState,
  fmtKg,
  isAssisted,
  isoLocal,
  setClock as setTimeOf,
  rotationNext,
  SPLITS,
  workoutDays,
  type Clock,
  GUIDE,
  GUIDE_ALL,
  groupWords,
  isBest,
  sameExercise,
  restSeconds,
  setsLabel,
  todaySplit,
  workedToday,
  type SplitName,
  type WorkoutRow,
  type WSet,
} from '../lib/buhat'
import type { KainData } from '../lib/food'
import type { SessionRow } from '../lib/workouts'
import { gain as gainOf } from '../lib/rewards'
import { rewardsOf, type ToastAction } from './Kain'
import { BodyMap } from './BodyMap'
import { CheckIcon, FlameIcon, MedalIcon, MinusIcon, PlusIcon } from './Icons'

export type BuhatApi = {
  load: () => Promise<WorkoutRow[]>
  saveSet: (row: WorkoutRow | null, split: string, exercise: string, set: WSet, date: string) => Promise<WorkoutRow>
  saveSets: (row: WorkoutRow | null, split: string, exercise: string, sets: WSet[], date: string) => Promise<WorkoutRow | null>
  removeLastSet: (row: WorkoutRow) => Promise<WorkoutRow | null>
  readCache: () => WorkoutRow[] | null
  writeCache: (rows: WorkoutRow[]) => void
  readKain: () => KainData | null
  writeKain: (d: KainData) => void
  loadKain?: (today: string) => Promise<KainData> // fills the Move card when Kain has not cached yet
  saveSession?: (s: SessionRow) => Promise<void> // workout_sessions, one row per day
}

type Props = { api: BuhatApi; footer?: ReactNode; top?: ReactNode; onToast: (text: string, action?: ToastAction) => void }

type Rest = { endAt: number; total: number; best: { name: string; set: WSet } | null }
const REST_KEY = 'saulog-next-rest'
const CLOCK_KEY = 'saulog-next-clock'
const SESSIONS_KEY = 'saulog-next-sessions' // date -> { active, paused } in ms, this phone only
type SessionTimes = Record<string, { active: number; paused: number; start?: number; end?: number; split?: string }>
// Days whose session row still has to reach Supabase (offline, or the table not made yet).
const DIRTY_KEY = 'saulog-next-session-dirty'
const BACKFILL_KEY = 'saulog-next-session-backfill-v1'
function readJson<T>(k: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(k) || 'null') as T) ?? fallback
  } catch {
    return fallback
  }
}
function writeJson(k: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, JSON.stringify(v))
  } catch {
    // storage full or blocked: fine
  }
}
const ADDED_KEY = 'saulog-next-added' // date -> exercise names he added to that day, this phone only
type GuideItemT = (typeof GUIDE)[SplitName][number]
const minutes = (ms: number) => `${Math.round(ms / 60_000)} min`

function todayLabel(date = new Date()): string {
  return `${date.toLocaleDateString('en-GB', { weekday: 'long' })}, ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`

// Typed numbers: comma or point, iOS shows the number pad (decimal for kg, digits for reps).
export function parseNum(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null
}

// Kilos may be minus: the help on an assisted machine (-20 = 20 kg of help).
export function parseKg(text: string): number | null {
  const n = Number(text.trim().replace(',', '.').replace('−', '-'))
  return text.trim() !== '' && Number.isFinite(n) ? n : null
}

function NumField({ label, value, decimal, onChange }: { label: string; value: number; decimal: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(String(value))
  }, [value])
  return (
    <input
      className="num-field"
      aria-label={label}
      inputMode={decimal ? 'decimal' : 'numeric'}
      pattern={decimal ? '-?[0-9]*[.,]?[0-9]*' : '[0-9]*'}
      enterKeyHint="done"
      value={text}
      onFocus={(e) => {
        focused.current = true
        e.currentTarget.select()
      }}
      onBlur={() => {
        focused.current = false
        setText(String(value))
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onChange={(e) => {
        setText(e.target.value)
        const n = decimal ? parseKg(e.target.value) : parseNum(e.target.value)
        if (n !== null && (decimal || (Number.isInteger(n) && n > 0))) onChange(Math.round(n * 100) / 100)
      }}
    />
  )
}

type Draft = { w: string; r: string; at?: string }
const draftOf = (sets: WSet[]): Draft[] => sets.map((x) => ({ w: String(x.weight), r: String(x.reps), at: x.at }))

// Log by hand: any exercise, any day, any number of sets. An exercise already logged
// that day opens with its sets so a wrong one can be fixed.
function ManualPanel({ rows, names, start, today, onClose, onSave }: {
  rows: WorkoutRow[]
  names: string[]
  start: { name: string; date: string }
  today: string
  onClose: () => void
  onSave: (row: WorkoutRow | null, exercise: string, sets: WSet[], date: string) => Promise<boolean>
}) {
  const [name, setName] = useState(start.name)
  const [date, setDate] = useState(start.date)
  const [sets, setSets] = useState<Draft[]>([{ w: '', r: '' }])
  const [assisted, setAssisted] = useState(isAssisted(start.name))
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setName(start.name)
    setDate(start.date)
    setAssisted(isAssisted(start.name))
  }, [start])
  const existing = useMemo(
    () => (name.trim() ? rows.filter((r) => r.date === date && sameExercise({ ex: name, sets: '', cue: '' }, r.exercise)).at(-1) ?? null : null),
    [rows, name, date],
  )
  const loaded = useRef<string | null>(null)
  useEffect(() => {
    if (existing && loaded.current !== existing.id) {
      loaded.current = existing.id
      const help = existing.sets.some((x) => x.weight < 0)
      setAssisted(help)
      setSets(draftOf(help ? existing.sets.map((x) => ({ ...x, weight: Math.abs(x.weight) })) : existing.sets))
    } else if (!existing && loaded.current) {
      loaded.current = null
      setSets([{ w: '', r: '' }])
    }
  }, [existing])

  const parsed = sets.map((d) => {
    const w = parseKg(d.w)
    return { weight: w === null ? null : assisted ? -Math.abs(w) : w, reps: parseNum(d.r), at: d.at }
  })
  const filled = parsed.filter((p) => p.weight !== null || p.reps !== null)
  const bad = filled.some((p) => p.weight === null || p.reps === null || !Number.isInteger(p.reps) || p.reps < 1)
  // A set keeps the time it was first logged; a new one gets the time of this Save.
  const clean = (): WSet[] => {
    const now = isoLocal()
    return filled.filter(() => !bad).map((p) => ({ weight: p.weight!, reps: p.reps!, at: p.at ?? now }))
  }
  const cleanCount = bad ? 0 : filled.length
  const canSave = !busy && name.trim() !== '' && !bad && (cleanCount > 0 || existing !== null)

  function put(i: number, field: keyof Draft, v: string) {
    setSets((xs) => xs.map((x, j) => (j === i ? { ...x, [field]: v } : x)))
  }

  async function save() {
    if (!canSave) return
    setBusy(true)
    const ok = await onSave(existing, existing?.exercise ?? name.trim(), clean(), date)
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <section className="glass card manual-sheet manual-inline" aria-label="Log by hand">
        <h2 className="card-title manual-full">Log by hand</h2>
        <label className="field manual-full">
          Exercise
          <input list="buhat-names" value={name} placeholder="DB Bench Press" autoCapitalize="words" onChange={(e) => setName(e.target.value)} />
          <datalist id="buhat-names">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        <label className="field manual-full">
          Day
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <label className="manual-full assist-toggle">
          <input type="checkbox" checked={assisted} onChange={(e) => setAssisted(e.target.checked)} />
          Assisted machine: kg is the help, saved as minus kg
        </label>
        {existing && <span className="small muted manual-full">Already logged that day: {setsLabel(existing.sets)}. Saving replaces it.</span>}
        <div className="manual-sets manual-full">
          {sets.map((d, i) => (
            <div className="manual-set" key={i}>
              <span className="small muted">Set {i + 1}</span>
              <label className="manual-num">
                <input aria-label={`Set ${i + 1} kg`} inputMode="decimal" placeholder="kg" value={d.w} onChange={(e) => put(i, 'w', e.target.value)} />
                <small>{assisted ? 'kg help' : 'kg'}</small>
              </label>
              <span className="muted">×</span>
              <label className="manual-num">
                <input aria-label={`Set ${i + 1} reps`} inputMode="numeric" pattern="[0-9]*" placeholder="reps" value={d.r} onChange={(e) => put(i, 'r', e.target.value)} />
                <small>reps</small>
              </label>
              <button className="manual-x" aria-label={`Remove set ${i + 1}`} onClick={() => setSets((xs) => xs.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
          ))}
          <button
            className="way manual-add"
            onClick={() => setSets((xs) => [...xs, { w: xs.at(-1)?.w ?? '', r: '' }])}
          >
            + Add set
          </button>
        </div>
        {bad && <span className="small muted manual-full">Each set needs kg and whole reps.</span>}
        <button className="btn sheet-btn" disabled={!canSave} onClick={() => void save()}>
          {busy ? 'Saving' : existing && !cleanCount ? 'Remove this exercise' : 'Save'}
        </button>
        <button className="link-btn" onClick={onClose}>
          Cancel
        </button>
    </section>
  )
}

// Option A (Edwin picked 1 Dec 2026): one big button, prefilled with the set to log. While
// resting, the countdown runs inside it; tapping it still logs the next set at once.
function LogButton({ set, rest, saving, onLog }: { set: WSet; rest: Rest | null; saving: boolean; onLog: () => void }) {
  const [now, setNow] = useState(Date.now())
  const buzzed = useRef(false)
  useEffect(() => {
    if (!rest) return
    buzzed.current = false
    const t = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(t)
  }, [rest])
  const left = rest ? Math.max(0, (rest.endAt - now) / 1000) : 0
  useEffect(() => {
    if (rest && left <= 0 && !buzzed.current) {
      buzzed.current = true
      navigator.vibrate?.([200, 100, 200])
    }
  }, [rest, left])
  const frac = rest && rest.total > 0 ? left / rest.total : 0
  const what = `${fmtKg(set.weight)} × ${set.reps}${set.weight < 0 ? ' assisted' : ''}`
  return (
    <button
      className={rest ? 'log-big resting' : 'log-big'}
      disabled={saving}
      onClick={onLog}
      aria-label={`Log set, ${what}${rest ? `, rest ${left > 0 ? mmss(Math.ceil(left)) + ' left' : 'done'}` : ''}`}
    >
      {rest && <span className="log-rest-fill" style={{ transform: `scaleX(${frac})` }} aria-hidden="true" />}
      <span className="log-big-text">
        <CheckIcon />
        <strong>Log set</strong>
        <small>{fmtKg(set.weight).replace(' kg', ' kg')} × {set.reps}</small>
      </span>
      {rest && <span className="log-rest-time">{left > 0 ? `Rest ${mmss(Math.ceil(left))}` : 'Rest done'}</span>}
    </button>
  )
}

export function Buhat({ api, footer, top, onToast }: Props) {
  const [rows, setRows] = useState<WorkoutRow[] | null>(() => api.readCache())
  const [error, setError] = useState('')
  const [override, setOverride] = useState<SplitName | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [edit, setEdit] = useState<WSet | null>(null)
  const [, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [manual, setManual] = useState<{ name: string; date: string } | null>(null)
  const [rest, setRest] = useState<Rest | null>(() => {
    try {
      const r = JSON.parse(localStorage.getItem(REST_KEY) || 'null') as Rest | null
      return r && r.endAt > Date.now() - 60_000 ? r : null
    } catch {
      return null
    }
  })
  const [kain, setKain] = useState<KainData | null>(() => api.readKain())
  const today = localDate()
  const [clock, setClock] = useState<Clock | null>(() => {
    const c = readJson<Clock | null>(CLOCK_KEY, null)
    return c && c.date === localDate() ? c : null
  })
  const [times, setTimes] = useState<SessionTimes>(() => readJson<SessionTimes>(SESSIONS_KEY, {}))
  const [tick, setTick] = useState(Date.now())
  const [openDay, setOpenDay] = useState<string | null>(null)
  const [historyCount, setHistoryCount] = useState(7)
  const manualRef = useRef<HTMLDivElement>(null)
  const [added, setAdded] = useState<Record<string, string[]>>(() => readJson<Record<string, string[]>>(ADDED_KEY, {}))
  const [adding, setAdding] = useState<string | null>(null)
  function addExercise(name: string) {
    const n = name.trim()
    if (!n) return
    const list = added[today] ?? []
    if (list.some((x) => x.toLowerCase() === n.toLowerCase())) return setAdding(null)
    const next = { ...added, [today]: [...list, n] }
    setAdded(next)
    writeJson(ADDED_KEY, next)
    setAdding(null)
    onToast(`${n} added to today`)
  }

  // ---- Cloud copy of sessions (Edwin 1 Dec: "always add it up to the cloud") ----
  const latest = useRef<{ clock: Clock | null; times: SessionTimes; added: Record<string, string[]>; rows: WorkoutRow[] | null; split: SplitName }>(null!)
  function sessionRow(d: string): SessionRow {
    const { clock: c, times: t, added: a, rows: rs, split: sp } = latest.current
    const live = c && c.date === d ? c : null
    const now = Date.now()
    const daySplit = t[d]?.split ?? (d === today ? sp : rs?.find((x) => x.date === d && SPLITS.includes(x.split as SplitName))?.split ?? null)
    const start = live?.start ?? t[d]?.start
    const end = live ? live.end : t[d]?.end
    const active = live ? clockActive(live, now) : t[d]?.active
    const paused = live ? clockPaused(live, now) : t[d]?.paused
    return {
      date: d,
      split: daySplit ?? null,
      started_at: start ? new Date(start).toISOString() : null,
      finished_at: end ? new Date(end).toISOString() : null,
      active_seconds: active !== undefined ? Math.round(active / 1000) : null,
      paused_seconds: paused !== undefined ? Math.round(paused / 1000) : null,
      added_exercises: a[d] ?? [],
    }
  }
  const flushing = useRef(false)
  const flush = useCallback(async () => {
    if (!api.saveSession || flushing.current) return
    flushing.current = true
    try {
      for (const d of readJson<string[]>(DIRTY_KEY, [])) {
        try {
          await api.saveSession(sessionRow(d))
          writeJson(DIRTY_KEY, readJson<string[]>(DIRTY_KEY, []).filter((x) => x !== d))
        } catch {
          break // offline or table missing: keep the list, try again next time
        }
      }
    } finally {
      flushing.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api])
  function markDirty(dates: string[]) {
    const cur = readJson<string[]>(DIRTY_KEY, [])
    writeJson(DIRTY_KEY, [...new Set([...cur, ...dates])])
    void flush()
  }
  // Backfill once: every day this phone kept a session or added exercises for.
  useEffect(() => {
    if (readJson<boolean>(BACKFILL_KEY, false)) return
    const ds = new Set([...Object.keys(times), ...Object.keys(added), ...(clock ? [clock.date] : [])])
    writeJson(BACKFILL_KEY, true)
    if (ds.size) markDirty([...ds])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Any change to today's clock, times or added list: send today's row.
  useEffect(() => {
    if (clock?.date === today || times[today] || added[today]) markDirty([today])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock?.start, clock?.pauseAt, clock?.end, times, added])

  useEffect(() => writeJson(CLOCK_KEY, clock), [clock])
  useEffect(() => {
    if (!clock || clock.end !== null) return
    const t = window.setInterval(() => setTick(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [clock])

  // The workout clock starts with the first set of the day (tracker or by hand).
  function startClock() {
    setClock((c) => (c && c.date === today ? c : { date: today, start: Date.now(), paused: 0, pauseAt: null, end: null }))
  }
  function togglePause() {
    const now = Date.now()
    setClock((c) => c && (c.pauseAt !== null ? { ...c, paused: c.paused + (now - c.pauseAt), pauseAt: null } : { ...c, pauseAt: now }))
  }
  function finishWorkout() {
    if (!clock) return
    const now = Date.now()
    const done = { ...clock, end: now }
    const t = { ...times, [today]: { active: clockActive(done, now), paused: clockPaused(done, now), start: done.start, end: now, split } }
    setClock(done)
    setTimes(t)
    writeJson(SESSIONS_KEY, t)
    setRest(null)
    onToast(`Workout done · ${minutes(t[today].active)} active, ${minutes(t[today].paused)} paused`)
  }
  function resumeWorkout() {
    setClock((c) => c && { ...c, end: null, paused: c.paused + (Date.now() - (c.end ?? Date.now())) })
  }

  const refresh = useCallback(async () => {
    try {
      const fresh = await api.load()
      setRows(fresh)
      api.writeCache(fresh)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [api])

  // Move needs Kain's data. If Buhat opens before Kain ever cached it, load it here.
  useEffect(() => {
    if (kain || !api.loadKain) return
    api
      .loadKain(today)
      .then((k) => {
        setKain(k)
        api.writeKain(k)
      })
      .catch(() => {})
  }, [api, kain, today])

  useEffect(() => {
    void refresh()
    const onVisible = () => document.visibilityState === 'visible' && (void refresh(), setKain(api.readKain()), void flush())
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh, api, flush])

  useEffect(() => {
    if (rest) localStorage.setItem(REST_KEY, JSON.stringify(rest))
    else localStorage.removeItem(REST_KEY)
  }, [rest])

  const split = override ?? (rows ? todaySplit(rows, today) : 'Full Body')
  latest.current = { clock, times, added, rows, split }
  // Today's plan: the session's template plus anything he added for today.
  const plan = useMemo<GuideItemT[]>(() => {
    const base = GUIDE[split]
    const extra = (added[today] ?? [])
      .filter((n) => !base.some((it) => sameExercise(it, n)))
      .map((n) => GUIDE_ALL.find((it) => sameExercise(it, n)) ?? { ex: n, sets: isAssisted(n) ? '3 x 6-10' : '3 x 8-12', cue: 'Added today' })
    return [...base, ...extra]
  }, [split, added, today])
  const states = useMemo(() => (rows ? plan.map((item) => exerciseState(item, rows, today, split)) : []), [rows, plan, split, today])
  const firstOpen = states.findIndex((s) => !s.complete)
  const curIndex = selected !== null && states[selected] && !states[selected].complete ? selected : firstOpen
  const cur = curIndex >= 0 ? states[curIndex] : null
  const shown = edit ?? cur?.next ?? null
  const worked = useMemo(() => workedToday(states.filter((s) => s.done.length).map((s) => s.item.ex)), [states])
  const r = kain ? rewardsOf(kain, today) : null
  const allDone = states.length > 0 && firstOpen === -1
  const setsToday = states.reduce((t, s) => t + s.done.length, 0)
  const nextSplit = rows ? rotationNext(rows, today, true) : 'Full Body'
  const days = useMemo(() => (rows ? workoutDays(rows).filter((d) => d.date !== today) : []), [rows, today])
  const curAssisted = !!cur && (isAssisted(cur.item.ex) || (shown?.weight ?? 0) < 0)

  // The newest set logged today, for Undo.
  const lastToday = useMemo(() => {
    if (!rows) return null
    const t = rows.filter((x) => x.date === today && x.sets.length)
    return t.sort((a, b) => a.time.localeCompare(b.time)).at(-1) ?? null
  }, [rows, today])

  function change(field: 'weight' | 'reps', dir: -1 | 1) {
    if (!shown) return
    const a = Math.abs(shown.weight)
    // Assisted machines move in 2.5 kg of help (as drawn in option A).
    const step = field === 'weight' ? (curAssisted ? 2.5 : a >= 40 ? 2.5 : a < 10 ? 0.5 : 1) : 1
    const min = field === 'weight' ? (curAssisted ? -500 : 0) : 1
    const v = Math.max(min, Math.round((shown[field] + dir * step) * 10) / 10)
    setEdit({ ...shown, [field]: field === 'weight' && curAssisted ? Math.min(0, v) : v })
  }

  function setTo(field: 'weight' | 'reps', n: number) {
    if (!shown) return
    setEdit({ ...shown, [field]: n })
  }

  // Today's rows that are not in this session's plan (a swap, an extra), shown under the list.
  const extras = useMemo(
    () => (rows ? rows.filter((x) => x.date === today && x.sets.length && !plan.some((it) => sameExercise(it, x.exercise))) : []),
    [rows, today, plan],
  )
  const names = useMemo(() => {
    const all = [...Object.values(GUIDE).flatMap((g) => g.flatMap((it) => [it.ex, ...(it.alt ?? [])])), ...(rows ?? []).map((x) => x.exercise)]
    const seen = new Map<string, string>()
    for (const n of all) if (!seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n)
    return [...seen.values()].sort((a, b) => a.localeCompare(b))
  }, [rows])

  async function saveManual(row: WorkoutRow | null, exercise: string, sets: WSet[], date: string): Promise<boolean> {
    if (!rows) return false
    const daySplit = row?.split ?? rows.find((x) => x.date === date && SPLITS.includes(x.split as SplitName))?.split ?? split
    try {
      const saved = await api.saveSets(row, daySplit, exercise, sets, date)
      const next = row ? (saved ? rows.map((x) => (x.id === saved.id ? saved : x)) : rows.filter((x) => x.id !== row.id)) : saved ? [...rows, saved] : rows
      setRows(next)
      api.writeCache(next)
      setEdit(null)
      setEditing(false)
      if (saved && kain && !kain.workoutDays.includes(date)) {
        const k = { ...kain, workoutDays: [...kain.workoutDays, date] }
        api.writeKain(k)
        setKain(k)
      }
      onToast(saved ? `Saved ${exercise} ${setsLabel(saved.sets)}` : `Removed ${exercise}`)
      // Logged by hand today counts like a tracked set: clock runs, rest timer starts.
      if (saved && date === today && !(clock && clock.end !== null)) {
        startClock()
        const st = plan.find((it) => sameExercise(it, exercise))
        const total = st ? restSeconds(exerciseState(st, next, today, split).target) : 135
        setRest({ endAt: Date.now() + total * 1000, total, best: null })
      }
      return true
    } catch {
      onToast('Not saved. Check your connection and try again.')
      return false
    }
  }

  async function logSet(shownSet: WSet | null = shown) {
    if (!cur || !shownSet || !rows || saving) return
    const set: WSet = { weight: shownSet.weight, reps: shownSet.reps, at: isoLocal() }
    setSaving(true)
    const best = isBest(rows, cur.item, set)
    try {
      const saved = await api.saveSet(cur.row, split, cur.row?.exercise ?? cur.item.ex, set, today)
      navigator.vibrate?.(15)
      startClock()
      const next = cur.row ? rows.map((x) => (x.id === saved.id ? saved : x)) : [...rows, saved]
      setRows(next)
      api.writeCache(next)
      setEdit(null)
      setEditing(false)
      // Streak and XP live in Kain's saved day; a workout day counts too.
      if (kain) {
        const before = rewardsOf(kain, today)
        const k = { ...kain, workoutDays: [...new Set([...kain.workoutDays, today])], workoutBests: kain.workoutBests + (best ? 1 : 0) }
        const g = gainOf(before, rewardsOf(k, today))
        api.writeKain(k)
        setKain(k)
        if (g.dayNowSafe && g.streak) onToast(`Workout day · +${g.xp} XP · Day ${g.streak} is safe`)
      }
      const doneNow = saved.sets.length >= cur.target.sets
      const moreLeft = states.some((s, i) => i !== curIndex && !s.complete)
      if (!doneNow || moreLeft || best) {
        const total = restSeconds(cur.target)
        setRest({ endAt: Date.now() + total * 1000, total, best: best ? { name: cur.item.ex, set } : null })
      }
      if (doneNow) setSelected(null)
    } catch {
      onToast('Set not saved. Check your connection and tap again.')
    } finally {
      setSaving(false)
    }
  }

  async function undoLast() {
    if (!lastToday || !rows) return
    try {
      const after = await api.removeLastSet(lastToday)
      const next = after ? rows.map((x) => (x.id === after.id ? after : x)) : rows.filter((x) => x.id !== lastToday.id)
      setRows(next)
      api.writeCache(next)
      setRest(null)
      onToast('Last set removed')
    } catch {
      onToast('Could not undo. Check your connection.')
    }
  }


  return (
    <>
      <header className="header">
        <div>
          <p className="header-date">{todayLabel()}</p>
          <h1 className="header-title">Buhat</h1>
        </div>
        {r && (
          <div className="header-pills">
            <span className={r.streak > 0 ? 'pill pill-reward' : 'pill'}>
              <FlameIcon />
              {r.streak}
            </span>
            <span className="pill">Lv {r.level.level}</span>
          </div>
        )}
      </header>

      <div className="split-chips" role="group" aria-label="Session">
        {SPLITS.map((s) => (
          <button
            key={s}
            className={s === split ? 'when-chip on' : 'when-chip'}
            onClick={() => {
              setOverride(s === (rows ? todaySplit(rows, today) : 'Full Body') ? null : s)
              setSelected(null)
              setEdit(null)
            }}
          >
            {s}
          </button>
        ))}
      </div>

      {error && !rows && <section className="glass card small muted">Could not load your workouts: {error}</section>}
      {!rows && !error && <section className="glass card small muted">Loading your workouts</section>}

      {kain && (
        <Move
          activity={kain.activity ?? []}
          steps={kain.steps ?? {}}
          today={today}
          onToast={onToast}
          onChange={(activity) => {
            const next = { ...kain, activity }
            setKain(next)
            api.writeKain(next)
          }}
        />
      )}

      {rows && rest?.best && (
        <div className="best-banner">
          <span className="best-icon">
            <MedalIcon />
          </span>
          <span className="best-text">
            <small>New best</small>
            <strong>
              {rest.best.name} {fmtKg(rest.best.set.weight)} × {rest.best.set.reps}
            </strong>
          </span>
          <span className="best-xp">+25 XP</span>
        </div>
      )}
      {rows && cur && shown ? (
        <section className="log-card" aria-label="Log a set">
          <div className="log-top">
            <span className="small muted">
              Set {cur.done.length + 1} of {cur.target.sets} · {split} · {curIndex + 1} of {states.length}
            </span>
            <span className="log-dots" aria-hidden="true">
              {Array.from({ length: cur.target.sets }, (_, i) => (
                <i key={i} className={i < cur.done.length + 1 ? 'on' : ''} />
              ))}
            </span>
          </div>
          <h2 className="log-name">{cur.item.ex}</h2>
          <span className="small muted log-last">
            {cur.last.length ? `Last time ${setsLabel(cur.last)}` : cur.item.cue || cur.nudge}
            {cur.target.perSide ? ' · each side' : ''}
          </span>
          <div className="log-step">
            <button aria-label={shown.weight < 0 ? 'More help' : 'Less weight'} onClick={() => change('weight', -1)}>
              <MinusIcon />
            </button>
            <label className="log-val">
              <NumField label={shown.weight < 0 ? 'Kilos of help' : 'Weight in kilos'} value={shown.weight} decimal onChange={(n) => setTo('weight', n)} />
              <small>{shown.weight < 0 ? 'kg help' : 'kg'}</small>
            </label>
            <button aria-label={shown.weight < 0 ? 'Less help' : 'More weight'} onClick={() => change('weight', 1)}>
              <PlusIcon />
            </button>
          </div>
          <div className="log-step">
            <button aria-label="One rep less" onClick={() => change('reps', -1)}>
              <MinusIcon />
            </button>
            <label className="log-val">
              <NumField label="Reps" value={shown.reps} decimal={false} onChange={(n) => setTo('reps', n)} />
              <small>reps</small>
            </label>
            <button aria-label="One rep more" onClick={() => change('reps', 1)}>
              <PlusIcon />
            </button>
          </div>
          <LogButton
            set={shown}
            rest={rest}
            saving={saving}
            onLog={() => {
              setRest(null)
              void logSet()
            }}
          />
          <div className="log-links">
            {rest && (
              <button className="link-btn" onClick={() => setRest(null)}>
                Skip rest
              </button>
            )}
            <button className="link-btn" onClick={() => setTo('weight', -shown.weight || -20)}>
              {shown.weight < 0 ? 'Normal kg' : 'Assisted (minus kg)'}
            </button>
            <button className="link-btn" onClick={() => setManual({ name: cur.row?.exercise ?? cur.item.ex, date: today })}>
              Type sets by hand
            </button>
          </div>
        </section>
      ) : rows && allDone ? (
        <section className="next-set done" aria-label="Session done">
          <div className="next-set-top">
            <span>Done for today</span>
            <span>{setsToday} sets</span>
          </div>
          <span className="next-set-name">{split} is in the book</span>
          <span className="next-set-last">Next time: {nextSplit}</span>
        </section>
      ) : null}

      {rows && manual && (
        <div ref={manualRef}>
          <ManualPanel rows={rows} names={names} start={manual} today={today} onClose={() => setManual(null)} onSave={saveManual} />
        </div>
      )}

      {clock && (
        <section className="glass workout-clock" aria-label="Workout clock">
          <span className="clock-text">
            <small>{clock.end !== null ? 'Workout done' : clock.pauseAt !== null ? 'Paused' : 'Workout'}</small>
            <strong>{mmss(clockActive(clock, tick) / 1000)}</strong>
            <small className="muted">
              active
              {clockPaused(clock, tick) >= 1000 ? ` · ${mmss(clockPaused(clock, tick) / 1000)} paused, not counted` : ''}
            </small>
          </span>
          {clock.end === null ? (
            <span className="clock-actions">
              <button className="way" onClick={togglePause}>
                {clock.pauseAt !== null ? 'Resume' : 'Pause'}
              </button>
              <button className="way" onClick={finishWorkout}>
                Finish
              </button>
            </span>
          ) : (
            <span className="clock-actions">
              <button className="way" onClick={resumeWorkout}>
                Keep going
              </button>
            </span>
          )}
        </section>
      )}

      {rows && lastToday && !rest && (
        <button className="link-btn undo-set" onClick={undoLast}>
          Undo last set ({lastToday.exercise} {fmtKg(lastToday.sets.at(-1)!.weight)} × {lastToday.sets.at(-1)!.reps})
        </button>
      )}

      {rows && (
        <section className="glass card worked" aria-label="Worked today">
          <div className="worked-head">
            <h2 className="card-title">Worked today</h2>
            <span className="small muted">{groupWords(worked.main) || 'Nothing yet'}</span>
          </div>
          <BodyMap main={worked.main} helper={worked.helper} />
          <div className="legend">
            <span><i className="lg-main" /> Main</span>
            <span><i className="lg-helper" /> Helper</span>
            <span><i className="lg-rest" /> Rest</span>
          </div>
        </section>
      )}

      {rows && (
        <section className="glass ex-list" aria-label={`${split} exercises`}>
          {states.map((s, i) => (
            <button
              key={s.item.ex + i}
              className={i === curIndex && !rest ? 'ex-row current' : 'ex-row'}
              onClick={() => {
                if (!s.complete) {
                  setSelected(i)
                  setEdit(null)
                  setRest(null)
                } else setManual({ name: s.row?.exercise ?? s.item.ex, date: today })
              }}
            >
              <span className={s.complete ? 'ex-dot done' : i === curIndex ? 'ex-dot now' : 'ex-dot'}>{s.complete && <CheckIcon />}</span>
              <span className="ex-text">
                <span className="food-name">{s.item.ex}</span>
                <span className="food-sub">
                  {s.done.length
                    ? s.complete
                      ? setsLabel(s.done)
                      : `Set ${s.done.length + 1} of ${s.target.sets} · ${setsLabel(s.done)}`
                    : `${i === curIndex ? `Set 1 of ${s.target.sets}` : s.item.sets.replace(' x ', ' × ')}${s.last.length ? ` · last ${setsLabel(s.last)}` : ''}`}
                </span>
              </span>
            </button>
          ))}
          {extras.map((x) => (
            <button key={x.id} className="ex-row" onClick={() => setManual({ name: x.exercise, date: today })}>
              <span className="ex-dot done">
                <CheckIcon />
              </span>
              <span className="ex-text">
                <span className="food-name">{x.exercise}</span>
                <span className="food-sub">Also today · {setsLabel(x.sets)}</span>
              </span>
            </button>
          ))}
        </section>
      )}
      {rows && adding === null && (
        <button className="way manual-open" onClick={() => setAdding('')}>
          <PlusIcon /> Add exercise to today
        </button>
      )}
      {rows && adding !== null && (
        <section className="glass card add-ex" aria-label="Add exercise to today">
          <label className="field manual-full">
            Add any exercise to today
            <input
              list="buhat-add-names"
              value={adding}
              autoFocus
              placeholder="Assisted Pull-Up"
              autoCapitalize="words"
              enterKeyHint="done"
              onChange={(e) => setAdding(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addExercise(adding)}
            />
            <datalist id="buhat-add-names">
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </label>
          <div className="clock-actions">
            <button className="btn" disabled={!adding.trim()} onClick={() => addExercise(adding)}>
              Add
            </button>
            <button className="link-btn" onClick={() => setAdding(null)}>
              Cancel
            </button>
          </div>
        </section>
      )}
      {top}
      {rows && !manual && (
        <button
          className="way manual-open"
          onClick={() => {
            setManual({ name: '', date: today })
            window.setTimeout(() => manualRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
          }}
        >
          <PlusIcon /> Log by hand
        </button>
      )}
      {rows && days.length > 0 && (
        <section className="glass card history" aria-label="Past workouts">
          <h2 className="card-title">Past workouts</h2>
          {days.slice(0, historyCount).map((d) => (
            <div key={d.date} className="history-day">
              <button className="ex-row history-head" aria-expanded={openDay === d.date} onClick={() => setOpenDay((o) => (o === d.date ? null : d.date))}>
                <span className="ex-text">
                  <span className="food-name">{fullDate(d.date)}</span>
                  <span className="food-sub">
                    {d.splits.join(' + ') || 'Workout'} · {d.rows.length} {d.rows.length === 1 ? "exercise" : "exercises"} · {d.sets} sets
                    {times[d.date] ? ` · ${minutes(times[d.date].active)} active` : ''}
                  </span>
                </span>
                <span className="history-caret">{openDay === d.date ? '−' : '+'}</span>
              </button>
              {openDay === d.date && (
                <ul className="history-list">
                  {d.rows.map((x) => (
                    <li key={x.id}>
                      <button
                        className="history-ex"
                        onClick={() => {
                          setManual({ name: x.exercise, date: d.date })
                          window.setTimeout(() => manualRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
                        }}
                      >
                        <span className="food-name">{x.exercise}</span>
                        <span className="food-sub history-sets">
                          {x.sets.map((st, k) => (
                            <span key={k} className="set-cell">
                              <span>
                                {fmtKg(st.weight)} × {st.reps}
                              </span>
                              {setTimeOf(st) && <small className="set-time">{setTimeOf(st)}</small>}
                            </span>
                          ))}
                          {x.sets.some((st) => st.weight < 0) && <span>(assisted)</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {days.length > historyCount && (
            <button className="link-btn" onClick={() => setHistoryCount((n) => n + 14)}>
              Show older workouts
            </button>
          )}
        </section>
      )}
      {footer}
    </>
  )
}
