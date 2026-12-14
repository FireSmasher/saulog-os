import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Move } from './Move'
import '../styles/buhat.css'
import { localDate, localTime } from '../lib/day'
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
import { openCard, type CardSet, type Draft, type SetQueue } from '../lib/set-queue'
import { stepWeight } from '../lib/step-weight'
import { userKey } from '../lib/user-store'
import { closeClock, createSessionQueue, finishClock, resumeClock, sessionFields, workoutDay, type SessionRow, type SessionTimes } from '../lib/session-sync'
import { gain as gainOf } from '../lib/rewards'
import { rewardsOf, type ToastAction } from './Kain'
import { BodyMap } from './BodyMap'
import { CheckIcon, FlameIcon, MedalIcon, MinusIcon, PlusIcon } from './Icons'

export type BuhatApi = {
  uid: string // the account, part of every key on the phone
  sets: SetQueue // the rows on screen, and every change to a set
  readKain: () => KainData | null
  writeKain: (d: KainData) => void
  loadKain?: (today: string) => Promise<KainData> // fills the Move card when Kain has not cached yet
  saveSession?: (s: SessionRow) => Promise<void> // workout_sessions, one row per day
}

type Props = { api: BuhatApi; footer?: ReactNode; top?: ReactNode; onToast: (text: string, action?: ToastAction) => void }

type Rest = { endAt: number; total: number; best: { name: string; set: WSet } | null }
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

// Log by hand: any exercise, any day, any number of sets. An exercise already logged
// that day opens with its sets so a wrong one can be fixed. Save sends only what changed on
// the card, so a set logged while it is open stays.
function ManualPanel({ rows, names, start, onClose, onSave }: {
  rows: WorkoutRow[]
  names: string[]
  start: { name: string; date: string }
  onClose: () => void
  onSave: (row: WorkoutRow | null, opened: WSet[], exercise: string, sets: CardSet[], date: string) => Promise<void>
}) {
  const [name, setName] = useState(start.name)
  const [date, setDate] = useState(start.date)
  const existing = useMemo(
    () => (name.trim() ? rows.filter((r) => r.date === date && sameExercise({ ex: name, sets: '', cue: '' }, r.exercise)).at(-1) ?? null : null),
    [rows, name, date],
  )
  const [first] = useState(() => openCard(existing, start.name))
  const [sets, setSets] = useState(first.sets)
  const [assisted, setAssisted] = useState(first.assisted)
  const [busy, setBusy] = useState(false)
  // What the card opened with. Filled once per exercise and day: sets logged later, or a row
  // that appears while he types, never replace what is on the card.
  const place = `${date}|${name.trim().toLowerCase()}`
  const opened = useRef({ place, row: existing })
  useEffect(() => {
    if (opened.current.place === place) return
    const before = opened.current.row
    opened.current = { place, row: existing }
    if (!existing && !before) return // still typing a new name: keep his numbers
    const card = openCard(existing, name)
    setSets(card.sets)
    setAssisted(card.assisted)
  }, [existing, place])

  const parsed = sets.map((d) => {
    const w = parseKg(d.w)
    return { weight: w === null ? null : assisted ? -Math.abs(w) : w, reps: parseNum(d.r), at: d.at, from: d.from }
  })
  const filled = parsed.filter((p) => p.weight !== null || p.reps !== null)
  const bad = filled.some((p) => p.weight === null || p.reps === null || !Number.isInteger(p.reps) || p.reps < 1)
  // A set keeps the time it was first logged, or none; a new one gets the time of this Save.
  const clean = (): CardSet[] => {
    const now = isoLocal()
    return filled.filter(() => !bad).map((p) => ({ weight: p.weight!, reps: p.reps!, at: p.from === undefined ? now : p.at, from: p.from }))
  }
  const cleanCount = bad ? 0 : filled.length
  const canSave = !busy && name.trim() !== '' && !bad && (cleanCount > 0 || opened.current.row !== null)

  function put(i: number, field: keyof Draft, v: string) {
    setSets((xs) => xs.map((x, j) => (j === i ? { ...x, [field]: v } : x)))
  }

  async function save() {
    if (!canSave) return
    setBusy(true)
    await onSave(existing, opened.current.row?.sets ?? [], existing?.exercise ?? name.trim(), clean(), date)
    setBusy(false)
    onClose()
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
          <input type="date" value={date} max={localDate()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <label className="manual-full assist-toggle">
          <input type="checkbox" checked={assisted} onChange={(e) => setAssisted(e.target.checked)} />
          Assisted machine: kg is the help, saved as minus kg
        </label>
        {existing && <span className="small muted manual-full">Already logged that day: {setsLabel(existing.sets)}. Saving changes only what you change here.</span>}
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
          {busy ? 'Saving' : opened.current.row && !cleanCount ? 'Remove this exercise' : 'Save'}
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
  const REST_KEY = userKey('rest', api.uid)
  const CLOCK_KEY = userKey('clock', api.uid)
  const SESSIONS_KEY = userKey('sessions', api.uid) // date -> { active, paused } in ms, this phone only
  // Days whose session row still has to reach Supabase (offline, or the table not made yet).
  const DIRTY_KEY = userKey('session-dirty', api.uid)
  const BACKFILL_KEY = userKey('session-backfill-v1', api.uid)
  const ADDED_KEY = userKey('added', api.uid) // date -> exercise names he added to that day, this phone only
  const rows = useSyncExternalStore(api.sets.subscribe, api.sets.rows)
  const [error, setError] = useState('')
  const [override, setOverride] = useState<SplitName | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [edit, setEdit] = useState<WSet | null>(null)
  const [, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [waiting, setWaiting] = useState(() => api.sets.waiting())
  // n: a new number on every opening, so the card always starts fresh.
  const [manual, setCard] = useState<{ name: string; date: string; n: number } | null>(null)
  const setManual = (m: { name: string; date: string } | null) => setCard((was) => m && { ...m, n: (was?.n ?? 0) + 1 })
  const [rest, setRest] = useState<Rest | null>(() => {
    try {
      const r = JSON.parse(localStorage.getItem(REST_KEY) || 'null') as Rest | null
      return r && r.endAt > Date.now() - 60_000 ? r : null
    } catch {
      return null
    }
  })
  const [kain, setKain] = useState<KainData | null>(() => api.readKain())
  const [kept, setClock] = useState<Clock | null>(() => readJson<Clock | null>(CLOCK_KEY, null))
  // Over midnight a running workout keeps its own day, so its sets and plan stay together.
  const today = workoutDay(kept)
  const clock = kept?.date === today ? kept : null
  const timeNow = () => (today === localDate() ? localTime() : '23:59') // after midnight: last of that day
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
  const sessions = useMemo(
    () =>
      createSessionQueue(localStorage, DIRTY_KEY, async (d) => {
        const s = sessionFields(d, latest.current, Date.now())
        if (s) await api.saveSession?.(s)
      }),
    [api],
  )
  // Backfill once: every day this phone kept a session or added exercises for.
  useEffect(() => {
    if (readJson<boolean>(BACKFILL_KEY, false)) return
    const ds = new Set([...Object.keys(times), ...Object.keys(added), ...(clock ? [clock.date] : [])])
    writeJson(BACKFILL_KEY, true)
    if (ds.size) void sessions.mark([...ds])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Any change to today's clock, times, added list or newest set: send today's row.
  useEffect(() => {
    if (clock?.date === today || times[today] || added[today]) void sessions.mark([today])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock?.start, clock?.pauseAt, clock?.end, times, added, rows && api.sets.newest(today)?.set.at])

  useEffect(() => writeJson(CLOCK_KEY, kept), [kept])
  // A clock of an earlier day: keep its times for that day, then let it go.
  useEffect(() => {
    if (!kept || kept.date === today || !rows) return
    const t = kept.end === null ? closeClock(kept, rows) : null
    if (t) keepTimes(kept.date, t, null)
    setClock(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kept, today, rows])
  function keepTimes(d: string, entry: SessionTimes[string], c: Clock | null) {
    const t = { ...times, [d]: entry }
    setClock(c)
    setTimes(t)
    writeJson(SESSIONS_KEY, t)
    latest.current = { ...latest.current, clock: c, times: t }
    void sessions.mark([d])
  }
  useEffect(() => {
    if (!clock || clock.end !== null) return
    const t = window.setInterval(() => setTick(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [clock])

  // The workout clock starts with the first set of the day (tracker or by hand).
  function startClock() {
    setClock((c) => (c?.date === today ? c : { date: today, start: Date.now(), paused: 0, pauseAt: null, end: null }))
  }
  function togglePause() {
    const now = Date.now()
    setClock((c) => c && (c.pauseAt !== null ? { ...c, paused: c.paused + (now - c.pauseAt), pauseAt: null } : { ...c, pauseAt: now }))
  }
  function finishWorkout() {
    if (!clock) return
    const now = Date.now()
    const done = finishClock(clock, now)
    const active = clockActive(done, now)
    keepTimes(clock.date, { active, paused: done.paused, start: done.start, end: now, split }, done)
    setRest(null)
    onToast(`Workout done · ${minutes(active)} active, ${minutes(done.paused)} paused`)
  }
  function resumeWorkout() {
    setClock((c) => c && resumeClock(c, Date.now()))
  }

  const refresh = useCallback(async () => {
    try {
      await api.sets.load()
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [api])

  // Move needs Kain's data. If Buhat opens before Kain ever cached it, load it here.
  useEffect(() => {
    if (kain || !api.loadKain) return
    api
      .loadKain(localDate())
      .then((k) => {
        setKain(k)
        api.writeKain(k)
      })
      .catch(() => {})
  }, [api, kain])

  useEffect(() => {
    void refresh()
    const onVisible = () => document.visibilityState === 'visible' && (void refresh(), setKain(api.readKain()), void sessions.flush())
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh, api, sessions])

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
  const lastToday = useMemo(() => rows && api.sets.newest(today), [api, rows, today])

  // A change is already on the phone and on screen. Give the network a moment before the
  // button works again (no double tap) and before saying "waiting to send".
  useEffect(() => api.sets.subscribe(() => setWaiting((n) => Math.min(n, api.sets.waiting()))), [api])
  async function settle(sending: Promise<void>): Promise<boolean> {
    await Promise.race([sending, new Promise((r) => window.setTimeout(r, 1500))])
    setWaiting(api.sets.waiting())
    return api.sets.waiting() === 0
  }

  function change(field: 'weight' | 'reps', dir: -1 | 1) {
    if (!shown) return
    const v = field === 'weight' ? stepWeight(shown.weight, dir, curAssisted) : Math.max(1, shown.reps + dir)
    setEdit({ ...shown, [field]: v })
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

  async function saveManual(row: WorkoutRow | null, opened: WSet[], exercise: string, sets: CardSet[], date: string): Promise<void> {
    if (!rows) return
    const daySplit = row?.split ?? rows.find((x) => x.date === date && SPLITS.includes(x.split as SplitName))?.split ?? split
    const sending = api.sets.saveCard({ row, opened, next: sets, date, time: timeNow(), split: daySplit, exercise })
    const next = api.sets.rows() ?? rows
    const saved = next.find((x) => x.date === date && (x.id === row?.id || x.exercise === exercise))
    setEdit(null)
    setEditing(false)
    if (saved && kain && !kain.workoutDays.includes(date)) {
      const k = { ...kain, workoutDays: [...kain.workoutDays, date] }
      api.writeKain(k)
      setKain(k)
    }
    // Logged by hand today counts like a tracked set: clock runs, rest timer starts.
    if (saved && date === today && !(clock && clock.end !== null)) {
      startClock()
      const st = plan.find((it) => sameExercise(it, exercise))
      const total = st ? restSeconds(exerciseState(st, next, today, split).target) : 135
      setRest({ endAt: Date.now() + total * 1000, total, best: null })
    }
    const up = await settle(sending)
    const what = saved ? `${exercise} ${setsLabel(saved.sets)}` : `Removed ${exercise}`
    onToast(up ? (saved ? `Saved ${what}` : what) : `${what} · on the phone, waiting to send`)
  }

  async function logSet(shownSet: WSet | null = shown) {
    if (!cur || !shownSet || !rows || saving) return
    const set: WSet = { weight: shownSet.weight, reps: shownSet.reps, at: isoLocal() }
    setSaving(true)
    const best = isBest(rows, cur.item, set)
    const sending = api.sets.log({ row: cur.row, date: today, time: timeNow(), split, exercise: cur.row?.exercise ?? cur.item.ex, set })
    navigator.vibrate?.(15)
    startClock()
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
    const doneNow = cur.done.length + 1 >= cur.target.sets
    const moreLeft = states.some((s, i) => i !== curIndex && !s.complete)
    if (!doneNow || moreLeft || best) {
      const total = restSeconds(cur.target)
      setRest({ endAt: Date.now() + total * 1000, total, best: best ? { name: cur.item.ex, set } : null })
    }
    if (doneNow) setSelected(null)
    await settle(sending)
    setSaving(false)
  }

  async function undoLast() {
    if (!lastToday) return
    const sending = api.sets.undo(today)
    setRest(null)
    onToast('Last set removed')
    await settle(sending)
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
          <ManualPanel key={manual.n} rows={rows} names={names} start={manual} onClose={() => setManual(null)} onSave={saveManual} />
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
          Undo last set ({lastToday.row.exercise} {fmtKg(lastToday.set.weight)} × {lastToday.set.reps})
        </button>
      )}
      {waiting > 0 && (
        <p className="small muted undo-set" role="status" style={{ margin: 0 }}>
          {waiting} {waiting === 1 ? 'change' : 'changes'} waiting to send
        </p>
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
