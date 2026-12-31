import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Move } from './Move'
import '../styles/buhat.css'
import { localDate, localTime } from '../lib/day'
import { fullDate } from '../lib/dates'
import {
  clockActive,
  clockPaused,
  exerciseState,
  isAssisted,
  isoLocal,
  setClock as setTimeOf,
  rotationNext,
  SPLITS,
  workoutDays,
  type Clock,
  GUIDE,
  GUIDE_ALL,
  isBest,
  sameExercise,
  restSeconds,
  isTimed,
  setLabel,
  setsLabel,
  todaySplit,
  PUSHUPS,
  startsOn,
  isPushUp,
  pushUps,
  climb,
  readWorkout,
  similarTo,
  workedToday,
  type SplitName,
  type WorkoutRow,
  type WSet,
} from '../lib/buhat'
import type { KainData } from '../lib/food'
import { openCard, type CardSet, type Draft, type SetQueue } from '../lib/set-queue'
import { userKey } from '../lib/user-store'
import { closeClock, createSessionQueue, finishClock, resumeClock, sessionFields, workoutDay, type SessionRow, type SessionTimes } from '../lib/session-sync'
import { gain as gainOf } from '../lib/rewards'
import { rewardsOf, type ToastAction } from './Kain'
import { BodyMap } from './BodyMap'
import { PushUps } from './PushUps'
import { MoodPic, SaveLabel, tickTime, Wheel, type Saving } from './Moves'
import { useAwake } from '../lib/awake'
import { playRestOver, wakeSound } from '../lib/sound'
import { CheckIcon, ChevronRightIcon, PlayIcon, PlusIcon, SwapIcon } from './Icons'

export type BuhatApi = {
  uid: string // the account, part of every key on the phone
  sets: SetQueue // the rows on screen, and every change to a set
  readKain: () => KainData | null
  writeKain: (d: KainData) => void
  loadKain?: (today: string) => Promise<KainData> // fills the Move card when Kain has not cached yet
  saveSession?: (s: SessionRow) => Promise<void> // workout_sessions, one row per day
}

type Props = { api: BuhatApi; footer?: ReactNode; weight: ReactNode; onToast: (text: string, action?: ToastAction) => void }
type View = 'today' | 'history'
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
      data-long={text.length > 4 || undefined}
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
  const [busy, setBusy] = useState<Saving>(false)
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
    setBusy('busy')
    await onSave(existing, opened.current.row?.sets ?? [], existing?.exercise ?? name.trim(), clean(), date)
    setBusy('done')
    await tickTime()
    onClose()
  }

  return (
    <section className="card" aria-label="Log by hand">
        <h2 className="card-title">Log by hand</h2>
        <label className="field">
          Exercise
          <input list="buhat-names" value={name} placeholder="DB Bench Press" autoCapitalize="words" onChange={(e) => setName(e.target.value)} />
          <datalist id="buhat-names">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        <label className="field">
          Day
          <input type="date" value={date} max={localDate()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <label className="assist-toggle">
          <input type="checkbox" checked={assisted} onChange={(e) => setAssisted(e.target.checked)} />
          Assisted machine: kg is the help, saved as minus kg
        </label>
        {existing && <span className="small muted">Already logged that day: {setsLabel(existing.sets, existing.exercise)}. Saving changes only what you change here.</span>}
        <div className="manual-sets">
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
        {bad && <span className="small muted">Each set needs kg and whole reps.</span>}
        <div className="card-foot">
          <button className="link-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!canSave} onClick={() => void save()}>
            <SaveLabel saving={busy}>{!name.trim() ? 'Name the exercise first' : bad || (!cleanCount && !opened.current.row) ? 'Fill in a set first' : !cleanCount ? 'Remove this exercise' : 'Save'}</SaveLabel>
          </button>
        </div>
    </section>
  )
}

// One line of the table: kilos, reps, tick. The numbers are typed in place.
function SetRow({ n, set, state, timed, busy, onChange, onKg, onTick }: {
  n: number
  set: WSet
  state: 'done' | 'now' | 'later'
  timed: boolean
  busy: boolean
  onChange: (s: WSet) => void
  onKg: (s: WSet) => void // opens the wheel
  onTick: () => void
}) {
  const [draft, setDraft] = useState(set)
  useEffect(() => setDraft(set), [set.weight, set.reps]) // eslint-disable-line
  // A logged set is saved when he leaves the field, not on every key.
  const edit = (s: WSet) => (setDraft(s), state === 'now' && onChange(s))
  const help = draft.weight < 0
  return (
    <li className={`set-row ${state}`} onBlur={() => state === 'done' && (draft.weight !== set.weight || draft.reps !== set.reps) && onChange(draft)}>
      <b>
        Set {n}
        {state === 'done' && setTimeOf(set) && <small className="set-time">{setTimeOf(set)}</small>}
      </b>
      <fieldset disabled={state === 'later'}>
        <label>
          <button className="num-field" aria-label={`Set ${n}, ${Math.abs(draft.weight)} ${help ? 'kilos of help' : 'kilos'}. Change`} onClick={() => onKg(draft)}>
            {Math.abs(draft.weight)}
          </button>
          {help ? 'kg help' : 'kg'}
        </label>
        <label>
          <NumField label={`Set ${n}, ${timed ? 'seconds' : 'reps'}`} value={draft.reps} decimal={false} onChange={(reps) => edit({ ...draft, reps })} />
          {timed ? 'sec' : 'reps'}
        </label>
      </fieldset>
      <button className="set-tick" aria-label={state === 'done' ? `Set ${n} done, tap to take it back` : `Set ${n} done`} aria-pressed={state === 'done'} disabled={busy || state === 'later'} onClick={onTick}>
        <CheckIcon />
      </button>
    </li>
  )
}

const KILOS = Array.from({ length: 401 }, (_, i) => i / 2)

function KgSheet({ set, onDone, onClose }: { set: WSet; onDone: (s: WSet) => void; onClose: () => void }) {
  const [kg, setKg] = useState(Math.abs(set.weight))
  const [values] = useState(() => [...new Set([...KILOS, Math.abs(set.weight)])].sort((a, b) => a - b))
  const help = set.weight < 0
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label="Kilos" onClick={(e) => e.stopPropagation()}>
        <span className="sheet-grip" />
        <h2 className="sheet-title">{help ? 'Kilos of help' : 'Kilos'}</h2>
        <Wheel label={help ? 'Kilos of help' : 'Kilos'} values={values} value={kg} show={(n) => `${n} kg`} onChange={setKg} />
        <label className="type-kg small muted">
          Or type it
          <NumField label="Type the kilos" value={kg} decimal onChange={(n) => setKg(Math.abs(n))} />
        </label>
        <button className="btn sheet-btn" onClick={() => onDone({ ...set, weight: help ? -kg || 0 : kg })}>
          Done
        </button>
      </section>
    </div>
  )
}

// Slow breathing, 4 seconds in and 6 out: about six breaths a minute, the pace used to calm the
// heart down. Then 3, 2, 1, Go, and it closes itself.
function RestScreen({ rest, next, onEnd }: { rest: Rest; next: string; onEnd: () => void }) {
  const [now, setNow] = useState(Date.now())
  const [from] = useState(Date.now)
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(t)
  }, [])
  const left = Math.ceil((rest.endAt - now) / 1000)
  const over = left <= 0
  useEffect(() => {
    if (!over) return
    if (Date.now() - rest.endAt > 2000) return onEnd() // the phone slept through it
    playRestOver()
    const t = window.setTimeout(onEnd, 800)
    return () => window.clearTimeout(t)
  }, [over]) // eslint-disable-line
  const last = left <= 3
  return (
    <div className="page rest" role="dialog" aria-modal="true" aria-label="Rest">
      <p className="card-title">{last ? '' : ((now - from) / 1000) % 10 < 4 ? 'Breathe in' : 'Breathe out'}</p>
      <div className={last ? 'breath is-last' : 'breath'}>
        <p key={last ? left : 'time'} className="rest-time" role="timer">
          {over ? 'Go' : last ? left : mmss(left)}
        </p>
      </div>
      <p className="muted">{next}</p>
      <button className="btn btn-out btn-tall" autoFocus onClick={onEnd}>
        Skip rest
      </button>
    </div>
  )
}

function DayMuscles({ names }: { names: string }) {
  const m = useMemo(() => workedToday(names.split('|')), [names])
  return <BodyMap main={m.main} helper={m.helper} />
}

function Climb({ points }: { points: number[] }) {
  if (points.length < 2) return null
  const lo = Math.min(...points)
  const span = Math.max(...points) - lo || 1
  const at = points.map((p, i) => [6 + (i / (points.length - 1)) * 288, 50 - ((p - lo) / span) * 40])
  const end = at[at.length - 1]
  return (
    <svg className="climb" viewBox="0 0 300 58" role="img" aria-label={`Your last ${points.length} times, ${points[points.length - 1] >= points[0] ? 'going up' : 'going down'}`}>
      <polyline pathLength={1} points={at.map((p) => p.join(',')).join(' ')} />
      <circle cx={end[0]} cy={end[1]} r="5" />
    </svg>
  )
}

export function Buhat({ api, footer, weight, onToast }: Props) {
  const REST_KEY = userKey('rest', api.uid)
  const CLOCK_KEY = userKey('clock', api.uid)
  const SESSIONS_KEY = userKey('sessions', api.uid) // date -> { active, paused } in ms, this phone only
  // Days whose session row still has to reach Supabase (offline, or the table not made yet).
  const DIRTY_KEY = userKey('session-dirty', api.uid)
  const BACKFILL_KEY = userKey('session-backfill-v1', api.uid)
  const ADDED_KEY = userKey('added', api.uid) // date -> exercise names he added to that day, this phone only
  const rows = useSyncExternalStore(api.sets.subscribe, api.sets.rows)
  const [error, setError] = useState('')
  const [choice, setChoice] = useState<{ date: string; split: SplitName } | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [edit, setEdit] = useState<WSet | null>(null)
  const [, setEditing] = useState(false)
  const [more, setMore] = useState<Record<string, number>>({}) // sets added to an exercise today
  const [saving, setSaving] = useState(false)
  const [waiting, setWaiting] = useState(() => api.sets.waiting())
  // n: a new number on every opening, so the card always starts fresh.
  const [manual, setCard] = useState<{ name: string; date: string; n: number } | null>(null)
  const setManual = (m: { name: string; date: string } | null) => setCard((was) => m && { ...m, n: (was?.n ?? 0) + 1 })
  const [rest, setRest] = useState<Rest | null>(() => {
    try {
      const r = JSON.parse(localStorage.getItem(REST_KEY) || 'null') as Rest | null
      return r && r.endAt > Date.now() ? r : null
    } catch {
      return null
    }
  })
  const [kain, setKain] = useState<KainData | null>(() => api.readKain())
  const [kept, setClock] = useState<Clock | null>(() => readJson<Clock | null>(CLOCK_KEY, null))
  // Over midnight a running workout keeps its own day, so its sets and plan stay together.
  const today = workoutDay(kept)
  // His pick is for that day only: the app can stay open for days.
  const override = choice?.date === today ? choice.split : null
  const setOverride = (split: SplitName | null) => setChoice(split && { date: today, split })
  const clock = kept?.date === today ? kept : null
  const timeNow = () => (today === localDate() ? localTime() : '23:59') // after midnight: last of that day
  const [times, setTimes] = useState<SessionTimes>(() => readJson<SessionTimes>(SESSIONS_KEY, {}))
  const [tick, setTick] = useState(Date.now())
  const [openDay, setOpenDay] = useState<string | null>(null)
  const [historyCount, setHistoryCount] = useState(7)
  const [view, setView] = useState<View>('today')
  const [started, setStarted] = useState(false) // Start workout tapped, no set yet: the clock waits for the first set
  const [picking, setPicking] = useState(false)
  const manualRef = useRef<HTMLDivElement>(null)
  const [added, setAdded] = useState<Record<string, string[]>>(() => readJson<Record<string, string[]>>(ADDED_KEY, {}))
  const [adding, setAdding] = useState<string | null>(null)
  const SWAPS_KEY = userKey('swaps', api.uid) // 'date|exercise' -> what he does instead, this phone only
  const [swaps, setSwaps] = useState<Record<string, string>>(() => readJson<Record<string, string>>(SWAPS_KEY, {}))
  const [kgFor, setKgFor] = useState<{ k: number; set: WSet } | null>(null)
  const [newBest, setNewBest] = useState<Rest['best']>(null)
  const [written, setWritten] = useState<string | null>(null)
  const [drag, setDrag] = useState(0)
  const dragFrom = useRef<[number, number] | null>(null)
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
    return [...base, ...extra].map((it) => {
      const name = swaps[`${today}|${it.ex}`]
      return name ? { ...GUIDE_ALL.find((x) => x.ex === name), ex: name, sets: it.sets, rest: it.rest, cue: `Instead of ${it.ex}` } : it
    })
  }, [split, added, today, swaps])
  const states = useMemo(() => (
    (rows ? plan.map((item) => {
      const s = exerciseState(item, rows, today, split)
      const extra = more[`${today}|${item.ex}`]
      if (!extra) return s
      const sets = s.target.sets + extra
      const complete = s.done.length >= sets
      return { ...s, target: { ...s.target, sets }, complete, next: complete ? null : s.next ?? s.done.at(-1) ?? null }
    }) : [])
  ), [rows, plan, split, today, more])
  const firstOpen = states.findIndex((s) => !s.complete)
  const curIndex = selected !== null && states[selected] && !states[selected].complete ? selected : firstOpen
  const cur = curIndex >= 0 ? states[curIndex] : null
  const shown = edit ?? cur?.next ?? null
  const worked = useMemo(() => workedToday(states.filter((s) => s.done.length).map((s) => s.item.ex)), [states])
  const allDone = states.length > 0 && firstOpen === -1
  const setsToday = states.reduce((t, s) => t + s.done.length, 0)
  const nextSplit = rows ? rotationNext(rows, today, true) : 'Full Body'
  const days = useMemo(() => (rows ? workoutDays(rows).filter((d) => d.date !== today && d.date >= startsOn(api.uid)) : []), [rows, today, api.uid])
  const timed = !!cur && isTimed(cur.item.ex)

  // A change is already on the phone and on screen. Give the network a moment before the
  // button works again (no double tap) and before saying "waiting to send".
  useEffect(() => api.sets.subscribe(() => setWaiting((n) => Math.min(n, api.sets.waiting()))), [api])
  async function settle(sending: Promise<void>): Promise<boolean> {
    await Promise.race([sending, new Promise((r) => window.setTimeout(r, 1500))])
    setWaiting(api.sets.waiting())
    return api.sets.waiting() === 0
  }

  // Machine taken: swipe the exercise away and a similar one comes.
  const original = cur ? Object.entries(swaps).find(([k, v]) => k.startsWith(`${today}|`) && v === cur.item.ex)?.[0].slice(11) ?? cur.item.ex : ''
  const instead = cur && !cur.done.length ? similarTo(original, cur.item.ex, plan.map((it) => it.ex)) : null
  function swap() {
    if (!instead) return
    const { [`${today}|${original}`]: _, ...rest } = swaps
    const next = instead === original ? rest : { ...rest, [`${today}|${original}`]: instead }
    setSelected(curIndex)
    setEdit(null)
    setSwaps(next)
    writeJson(SWAPS_KEY, next)
  }

  // A day with anything logged counts for the streak.
  function countDay(day = today) {
    if (!kain || kain.workoutDays.includes(day)) return
    const k = { ...kain, workoutDays: [...kain.workoutDays, day] }
    api.writeKain(k)
    setKain(k)
  }

  // Took sets back: a day with none left counts no more, also before it is sent.
  function recountDays() {
    if (!kain) return
    const k = { ...kain, workoutDays: api.sets.days(kain.workoutDays) }
    api.writeKain(k)
    setKain(k)
  }

  const push = useMemo(() => pushUps(rows ?? [], today), [rows, today])
  async function savePushUps(reps: number) {
    const set: WSet = { weight: 0, reps, at: isoLocal() }
    // The page can stand open over midnight: the day is the one of this tap.
    const date = workoutDay(kept)
    const { row } = pushUps(rows ?? [], date)
    const sending = api.sets.log({ row, date, time: date === localDate() ? localTime() : '23:59', split: PUSHUPS, exercise: row?.exercise ?? 'Push-Ups', set })
    navigator.vibrate?.(15)
    countDay(date)
    const up = await settle(sending)
    onToast(`${count(reps, 'push-up')} saved at ${setTimeOf(set)}${up ? '' : ', waiting to send'}`)
  }
  async function removePushUps(at: number) {
    const { row, index, set } = push.done[at]
    const next = row.sets.map((s, from) => ({ ...s, from })).filter((_, i) => i !== index)
    const sending = api.sets.saveCard({ row, opened: row.sets, next, date: row.date, time: row.time, split: row.split, exercise: row.exercise })
    recountDays()
    const up = await settle(sending)
    onToast(`${count(set.reps, 'push-up')} taken back${up ? '' : ', waiting to send'}`)
  }

  async function saveWritten() {
    const { done, missed } = readWorkout(written ?? '')
    if (!done.length) return onToast('Write it like this: Bench press 3x10 60kg')
    const at = isoLocal()
    let sending = Promise.resolve()
    for (const { exercise, sets } of done) {
      const row = (api.sets.rows() ?? []).find((x) => x.date === today && x.exercise.toLowerCase() === exercise.toLowerCase()) ?? null
      const opened = row?.sets ?? []
      sending = api.sets.saveCard({ row, opened, next: [...opened.map((x, from) => ({ ...x, from })), ...sets.map((x) => ({ ...x, at }))], date: today, time: timeNow(), split: isPushUp(exercise) ? PUSHUPS : split, exercise })
    }
    countDay()
    setWritten(missed.length ? missed.join('\n') : null)
    const up = await settle(sending)
    onToast(missed.length ? `Could not read: ${missed[0]}` : `${count(done.length, 'exercise')} saved${up ? '' : ', waiting to send'}`)
  }

  // Fix or take back a set that is already logged.
  async function fixSet(k: number, set: WSet | null) {
    const row = cur?.row
    if (!row) return
    const next = row.sets.flatMap((s, i) => (i !== k ? [{ ...s, from: i }] : set ? [{ ...set, at: s.at, from: i }] : []))
    if (!set) setRest(null)
    const sending = api.sets.saveCard({ row, opened: row.sets, next, date: today, time: timeNow(), split, exercise: row.exercise })
    if (!set) recountDays()
    const up = await settle(sending)
    onToast(`${set ? `Set ${k + 1} changed` : `Set ${k + 1} taken back`}${up ? '' : ', waiting to send'}`)
  }

  function nextExercise() {
    const order = states.map((_, i) => (curIndex + 1 + i) % states.length)
    const to = order.find((i) => i !== curIndex && !states[i].complete)
    if (to === undefined) return leave()
    setSelected(to)
    setEdit(null)
    window.scrollTo(0, 0)
  }

  // Today's rows that are not in this session's plan (a swap, an extra), shown under the list.
  const extras = useMemo(
    () => (rows ? rows.filter((x) => x.date === today && x.sets.length && !isPushUp(x.exercise) && !plan.some((it) => sameExercise(it, x.exercise))) : []),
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
    const daySplit = row?.split ?? (isPushUp(exercise) ? PUSHUPS : null) ?? rows.find((x) => x.date === date && SPLITS.includes(x.split as SplitName))?.split ?? split
    const sending = api.sets.saveCard({ row, opened, next: sets, date, time: timeNow(), split: daySplit, exercise })
    const next = api.sets.rows() ?? rows
    const saved = next.find((x) => x.date === date && (x.id === row?.id || x.exercise === exercise))
    setEdit(null)
    setEditing(false)
    if (!saved) recountDays()
    if (saved && kain && !kain.workoutDays.includes(date)) {
      const k = { ...kain, workoutDays: [...kain.workoutDays, date] }
      api.writeKain(k)
      setKain(k)
    }
    // Logged by hand today counts like a tracked set: clock runs, rest timer starts.
    if (saved && date === today && !isPushUp(exercise) && !(clock && clock.end !== null)) {
      startClock()
      const st = sets.length > opened.length && plan.find((it) => sameExercise(it, exercise))
      const total = st ? restSeconds(exerciseState(st, next, today, split).target, st) : 0
      if (total) setRest({ endAt: Date.now() + total * 1000, total, best: null })
    }
    const up = await settle(sending)
    const what = saved ? `${exercise} ${setsLabel(saved.sets, exercise)}` : `Removed ${exercise}`
    onToast(up ? (saved ? `Saved ${what}` : what) : `${what} · on the phone, waiting to send`)
  }

  async function logSet(shownSet: WSet | null = shown) {
    if (!cur || !shownSet || !rows || saving) return
    const set: WSet = { weight: shownSet.weight, reps: shownSet.reps, at: isoLocal() }
    setSaving(true)
    const best = isBest(rows, cur.item, set)
    const sending = api.sets.log({ row: cur.row, date: today, time: timeNow(), split, exercise: cur.row?.exercise ?? cur.item.ex, set })
    navigator.vibrate?.(15)
    wakeSound()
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
    if (best) setNewBest({ name: cur.item.ex, set })
    if (!doneNow || moreLeft) {
      const total = restSeconds(cur.target, cur.item)
      setRest(total ? { endAt: Date.now() + total * 1000, total, best: best ? { name: cur.item.ex, set } : null } : null)
    }
    // Pairs: no rest after the first one, so go to its partner, and back after the partner's set.
    const partner = cur.item.rest === 0 ? curIndex + 1 : states[curIndex - 1]?.item.rest === 0 ? curIndex - 1 : -1
    if (states[partner] && !states[partner].complete) setSelected(partner)
    else if (doneNow) setSelected(null)
    await settle(sending)
    setSaving(false)
  }

  const dim = useAwake(view === 'today' && (started || (!!clock && clock.end === null && clock.pauseAt === null)))
  const lifting = started || (!!clock && clock.end === null)
  const finished = !!clock && clock.end !== null && !lifting
  const screen = view !== 'today' ? view : lifting ? 'lift' : finished ? 'done' : 'before'
  const title = useRef<HTMLHeadingElement>(null)
  const was = useRef(screen)
  // A new screen starts at the top. Start and Finish take their own button away, so the title gets the focus.
  useLayoutEffect(() => {
    const before = was.current
    if (before === screen) return
    was.current = screen
    window.scrollTo(0, 0)
    if (view === 'today' && before !== 'history') title.current?.focus({ preventScroll: true })
  }, [screen, view])

  function show(v: View) {
    setView(v)
    setManual(null)
    setPicking(false)
  }
  function openManual(name: string, date: string) {
    setManual({ name, date })
    window.setTimeout(() => manualRef.current?.scrollIntoView({ block: 'center' }), 50)
  }
  function leave() {
    setPicking(false)
    setStarted(false)
    finishWorkout()
  }

  const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
  const setsText = (s: string) => s.replace(/ x /g, ' × ').replace(' /side', ', each side')

  const splitChips = picking && (
    <div className="split-chips" role="group" aria-label="Workout">
      {SPLITS.map((s) => (
        <button
          key={s}
          className={s === split ? 'when-chip on' : 'when-chip'}
          aria-pressed={s === split}
          onClick={() => {
            setOverride(s === (rows ? todaySplit(rows, today) : 'Full Body') ? null : s)
            setSelected(null)
            setEdit(null)
            setPicking(false)
          }}
        >
          {s}
        </button>
      ))}
    </div>
  )

  const manualPanel = rows && manual && (
    <div ref={manualRef}>
      <ManualPanel key={manual.n} rows={rows} names={names} start={manual} onClose={() => setManual(null)} onSave={saveManual} />
    </div>
  )

  const waitingNote = waiting > 0 && (
    <p className="small muted center" role="status">
      {count(waiting, 'change')} waiting to send
    </p>
  )

  const addPanel =
    adding === null ? (
      <button className="link-btn" onClick={() => setAdding('')}>
        <PlusIcon /> Add exercise
      </button>
    ) : (
      <section className="card" aria-label="Add exercise to today">
        <label className="field">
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
        <div className="card-foot">
          <button className="link-btn" onClick={() => setAdding(null)}>
            Cancel
          </button>
          <button className="btn" disabled={!adding.trim()} onClick={() => addExercise(adding)}>
            {adding.trim() ? 'Add' : 'Type a name first'}
          </button>
        </div>
      </section>
    )

  const liftSeconds = states.reduce((t, s) => t + s.target.sets * (restSeconds(s.target, s.item) + 45), 0)

  // Exercises with sets today. A tap opens the sets to fix them.
  const doneRows = (items: { key: string; name: string; sets: WSet[] }[]) =>
    items.map((x) => (
      <li key={x.key}>
        <button className="list-row" onClick={() => openManual(x.name, today)}>
          <span className="done-tick">
            <CheckIcon />
          </span>
          <span className="list-main">
            <b>{x.name}</b>
            <small>
              {setsLabel(x.sets, x.name)}
              {x.sets.at(-1) && setTimeOf(x.sets.at(-1)!) ? `, at ${setTimeOf(x.sets.at(-1)!)}` : ''}
            </small>
          </span>
          <ChevronRightIcon />
        </button>
      </li>
    ))
  const extraRows = extras.map((x) => ({ key: x.id, name: x.exercise, sets: x.sets }))
  const doneItems = (all: boolean) => [
    ...states.filter((s) => (all ? s.done.length > 0 : s.complete)).map((s) => ({ key: s.item.ex, name: s.row?.exercise ?? s.item.ex, sets: s.done })),
    ...extraRows,
  ]

  const overlays = (
    <>
      {dim && <div className="dim" aria-hidden="true" />}
      {newBest && (
        <button className="moment" autoFocus onClick={() => setNewBest(null)}>
          <MoodPic mood="proud" size={220} />
          <span className="header-title">New best</span>
          <b className="best-set">{setLabel(newBest.set, newBest.name)}</b>
          <span className="muted">{newBest.name}</span>
        </button>
      )}
    </>
  )

  const cards = (
    <div className="pick-cards" role="group" aria-label="Pick a workout">
      {SPLITS.map((x) => {
        const m = workedToday(GUIDE[x].map((it) => it.ex))
        return (
          <button
            key={x}
            aria-pressed={x === split}
            onClick={() => {
              setOverride(rows && x === todaySplit(rows, today) ? null : x)
              setSelected(null)
              setEdit(null)
            }}
          >
            <BodyMap main={m.main} helper={m.helper} />
            <b>{x}</b>
          </button>
        )
      })}
    </div>
  )

  const header =
    screen === 'lift' ? (
      <header className="header lift-head">
        <span className="muted">{cur ? `Exercise ${curIndex + 1} of ${states.length}` : split}</span>
        {!allDone && (
          <button className="link-btn" onClick={leave}>
            Finish
          </button>
        )}
      </header>
    ) : screen === 'history' ? (
      <div>
        <button className="icon-btn" data-back aria-label="Back to Gym" autoFocus onClick={() => show('today')}>
          <ChevronRightIcon className="flip" />
        </button>
        <header className="header">
          <h1 className="header-title">Past workouts</h1>
        </header>
      </div>
    ) : (
      <header className="header">
        <h1 className="header-title" ref={title} tabIndex={-1}>
          {screen === 'before' ? split : `${split} done`}
        </h1>
      </header>
    )

  const loading = !rows && (
    <section className="card small muted">{error ? `Could not load your workouts: ${error}` : 'Loading your workouts'}</section>
  )

  if (screen === 'history') {
    return (
      <>
        {header}
        {loading}
        {rows && (
          <section aria-label="Past workouts">
            <div className="list-head">
              <span>{count(days.length, 'day')}</span>
              <button className="link-btn" onClick={() => openManual('', today)}>
                <PlusIcon /> Log by hand
              </button>
            </div>
            {manualPanel}
            {waitingNote}
            {days.length === 0 && <p className="small muted">Your finished workouts show here.</p>}
            <ul className="list">
              {days.slice(0, historyCount).map((d) => (
                <li key={d.date}>
                  <button className="list-row" aria-expanded={openDay === d.date} onClick={() => setOpenDay((o) => (o === d.date ? null : d.date))}>
                    <span className="list-main">
                      <b>{d.splits.join(' + ') || 'Workout'}</b>
                      <small>{fullDate(d.date)}</small>
                    </span>
                    <DayMuscles names={d.rows.map((x) => x.exercise).join('|')} />
                    <span className="list-end">
                      <small>{count(d.sets, 'set')}</small>
                    </span>
                    <ChevronRightIcon className="turn" />
                  </button>
                  {openDay === d.date && (
                    <div className="day-body">
                      <p className="small muted">
                        {count(d.rows.length, 'exercise')}
                        {times[d.date] ? `, ${minutes(times[d.date].active)} active` : ''}
                      </p>
                      {d.rows.map((x) => (
                        <button key={x.id} className="history-ex" onClick={() => openManual(x.exercise, d.date)}>
                          <b>{x.exercise}</b>
                          <span className="history-sets">
                            {x.sets.map((st, k) => (
                              <span key={k} className="set-cell">
                                <span>
                                  {setLabel(st, x.exercise)}
                                </span>
                                {setTimeOf(st) && <small className="set-time">{setTimeOf(st)}</small>}
                              </span>
                            ))}
                            {x.sets.some((st) => st.weight < 0) && <span>(assisted)</span>}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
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

  if (screen === 'lift') {
    const next = states.map((s, i) => ({ s, i })).filter(({ s, i }) => !s.complete && i !== curIndex)
    const done = doneItems(false)
    return (
      <>
        {header}
        {loading}
        {rows && cur && shown && (
          <section
            key={cur.item.ex}
            className="lift-now"
            aria-label="Log your sets"
            style={drag ? { transform: `translateX(${drag}px) rotate(${drag / 40}deg)`, opacity: 1 - Math.abs(drag) / 400 } : undefined}
            onTouchStart={(e) => (dragFrom.current = instead ? [e.touches[0].clientX, e.touches[0].clientY] : null)}
            onTouchMove={(e) => {
              if (!dragFrom.current) return
              const x = e.touches[0].clientX - dragFrom.current[0]
              const y = e.touches[0].clientY - dragFrom.current[1]
              if (!drag && Math.abs(y) > Math.abs(x)) return void (dragFrom.current = null) // he scrolls
              setDrag(x)
            }}
            onTouchEnd={() => {
              if (Math.abs(drag) > 110) swap()
              setDrag(0)
              dragFrom.current = null
            }}
          >
            <h1 className="lift-title" ref={title} tabIndex={-1}>
              {cur.item.ex}
            </h1>
            {cur.last.length > 0 && <p className="lift-line">Last time {setsLabel(cur.last, cur.item.ex)}</p>}
            {(cur.item.cue || cur.nudge) && <p className="lift-line">{cur.item.cue || cur.nudge}</p>}
            {cur.item.rest === 0 && <p className="lift-line">No rest, then {states[curIndex + 1]?.item.ex}</p>}
            <Climb points={climb(rows, cur.item)} />
            <ul className="set-table">
              {Array.from({ length: Math.max(cur.target.sets, cur.done.length + 1) }, (_, k) => (
                <SetRow
                  key={k}
                  n={k + 1}
                  set={cur.done[k] ?? shown}
                  state={k < cur.done.length ? 'done' : k === cur.done.length ? 'now' : 'later'}
                  timed={timed}
                  busy={saving}
                  onChange={(set) => (k < cur.done.length ? void fixSet(k, set) : setEdit(set))}
                  onKg={(set) => setKgFor({ k, set })}
                  onTick={() => (k < cur.done.length ? void fixSet(k, null) : void logSet())}
                />
              ))}
            </ul>
            <div className="log-links">
              {instead && (
                <button className="link-btn" onClick={swap}>
                  Machine taken
                </button>
              )}
              <button className="link-btn" onClick={() => setMore((m) => ({ ...m, [`${today}|${cur.item.ex}`]: (m[`${today}|${cur.item.ex}`] ?? 0) + 1 }))}>
                Add a set
              </button>
              <button className="link-btn" onClick={() => setEdit({ ...shown, weight: -shown.weight || -20 })}>
                {shown.weight < 0 ? 'Normal kg' : 'Assisted'}
              </button>
            </div>
          </section>
        )}
        {rows && allDone && (
          <section className="card" aria-label="All exercises done">
            <div>
              <h1 className="lift-title" ref={title} tabIndex={-1}>
                All {states.length} exercises done
              </h1>
              <p className="lift-line">{count(setsToday, 'set')}</p>
            </div>
            <button className="btn btn-tall" onClick={leave}>
              <CheckIcon />
              Finish workout
            </button>
          </section>
        )}
        {waitingNote}
        {manualPanel}
        {next.length > 0 && (
          <section aria-label="Next exercises">
            <h2 className="list-title">Next</h2>
            <ul className="list">
              {next.map(({ s, i }) => (
                <li key={s.item.ex}>
                  <button
                    className="list-row"
                    onClick={() => {
                      setSelected(i)
                      setEdit(null)
                      setRest(null)
                      window.scrollTo(0, 0)
                    }}
                  >
                    <span className="list-main">
                      <b>{s.item.ex}</b>
                    </span>
                    <span className="list-end">
                      <small>{s.done.length ? `${s.done.length} of ${s.target.sets} sets done` : setsText(s.item.sets)}</small>
                    </span>
                    <ChevronRightIcon />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {done.length > 0 && (
          <section aria-label="Done exercises">
            <h2 className="list-title">Done</h2>
            <ul className="list">{doneRows(done)}</ul>
          </section>
        )}
        {clock && (
          <section className="list-row clock-row" aria-label="Workout time">
            <span className="list-main">
              <b className="clock-time">{mmss(clockActive(clock, tick) / 1000)}</b>
              <small>
                {clock.pauseAt !== null ? 'Paused' : 'Active time'}
                {clockPaused(clock, tick) >= 1000 ? `, ${mmss(clockPaused(clock, tick) / 1000)} of pause not counted` : ''}
              </small>
            </span>
            <button className="way" onClick={togglePause}>
              {clock.pauseAt !== null ? 'Resume' : 'Pause'}
            </button>
          </section>
        )}
        {rows && (
          <div className="lift-links">
            {addPanel}
            <button className="link-btn" aria-expanded={picking} onClick={() => setPicking((p) => !p)}>
              <SwapIcon /> Change workout
            </button>
            {splitChips}
          </div>
        )}
        {rows && cur && (
          <div className="dock">
            <button className="btn btn-tall" onClick={nextExercise}>
              {next.length ? 'Next exercise' : 'Finish workout'}
            </button>
          </div>
        )}
        {overlays}
        {kgFor && cur && (
          <KgSheet
            set={kgFor.set}
            onClose={() => setKgFor(null)}
            onDone={(set) => {
              if (kgFor.k < cur.done.length) void fixSet(kgFor.k, set)
              else setEdit(set)
              setKgFor(null)
            }}
          />
        )}
        {rest && !newBest && cur?.next && <RestScreen key={rest.endAt} rest={rest} next={`Next: ${cur.item.ex}, ${setLabel(cur.next, cur.item.ex)}`} onEnd={() => setRest(null)} />}
      </>
    )
  }

  return (
    <>
      {header}
      {loading}
      {rows && finished && clock && (
        <section className="card lights" aria-label="Workout done">
          <BodyMap main={worked.main} helper={worked.helper} />
          <p className="detail center">
            {count(setsToday + extras.reduce((t, x) => t + x.sets.length, 0), 'set')}, {minutes(clockActive(clock, tick))} active
          </p>
          <div className="card-foot">
            <span className="small muted">Next time: {nextSplit}</span>
            <button className="btn btn-out" onClick={resumeWorkout}>
              Keep going
            </button>
          </div>
        </section>
      )}
      {rows && !finished && (
        <section aria-label="Today's workout">
          {splitChips}
          {cards}
          <p className="muted">
            {count(plan.length, 'exercise')}, about {Math.max(5, Math.round(liftSeconds / 300) * 5)} minutes. Tap one to start there.
          </p>
        </section>
      )}
      {waitingNote}
      {manualPanel}
      {rows && (
        <section aria-label="Exercises">
          <ul className="list">
            {finished
              ? doneRows(doneItems(true))
              : states.map((s, i) => (
                  <li key={s.item.ex}>
                    <button
                      className="list-row"
                      onClick={() => {
                        setSelected(i)
                        setStarted(true)
                      }}
                    >
                      <span className="list-main">
                        <b>{s.item.ex}</b>
                        {(s.done.length > 0 || s.last.length > 0) && <small>{s.done.length ? `Today ${setsLabel(s.done, s.item.ex)}` : `Last time ${setsLabel(s.last, s.item.ex)}`}</small>}
                      </span>
                      <span className="list-end">
                        <small>{setsText(s.item.sets)}</small>
                      </span>
                    </button>
                  </li>
                ))}
            {!finished && doneRows(extraRows)}
          </ul>
          <div className="add-links">
          {!finished && addPanel}
          {written === null ? (
            <button className="link-btn" onClick={() => setWritten('')}>
              Write a workout
            </button>
          ) : (
            <section className="card" aria-label="Write a workout">
              <label className="field">
                One exercise a line
                <textarea rows={4} autoFocus placeholder={'Bench press 3x10 60kg\nPlank 2x40'} value={written} onChange={(e) => setWritten(e.target.value)} />
              </label>
              <div className="card-foot">
                <button className="link-btn" onClick={() => setWritten(null)}>
                  Cancel
                </button>
                <button className="btn" disabled={!written.trim()} onClick={() => void saveWritten()}>
                  {written.trim() ? 'Save' : 'Write it first'}
                </button>
              </div>
            </section>
          )}
          </div>
        </section>
      )}
      {rows && <PushUps key={today} sets={push.done.map((d) => d.set)} week={push.week} last={push.last} onSave={savePushUps} onRemove={removePushUps} />}
      {weight}
      {kain && (
        <section aria-label="Walk, run or bike">
          <h2 className="list-title">Walk, run or bike</h2>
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
        </section>
      )}
      {rows && (
        <button className="list-row" onClick={() => show('history')}>
          <span className="list-main">
            <b>Past workouts</b>
            <small>{count(days.length, 'day')}</small>
          </span>
          <ChevronRightIcon />
        </button>
      )}
      {footer}
      {rows && !finished && (
        <div className="dock">
          <button className="btn btn-tall" onClick={() => setStarted(true)}>
            <PlayIcon />
            {setsToday > 0 ? 'Continue workout' : 'Start workout'}
          </button>
        </div>
      )}
    </>
  )
}
