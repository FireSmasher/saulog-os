import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  addDays,
  SLOTS,
  slotOf,
  fmt,
  gramsLabel,
  habits,
  localDate,
  localTime,
  meals,
  nextCard,
  totals,
  usualFoods,
  usualMeal,
  week,
  type FoodLog,
  type Usual,
} from '../lib/day'
import { HISTORY_DAYS, type KainData } from '../lib/food'
import { gain as gainOf, rewards as rewardsFrom, summarise, withOneStreak, type Gain, type MoveDay } from '../lib/rewards'
import { Bar, JustLogged, Milestone, StreakSheet } from './Rewards'
import { toRow, type PlateItem } from '../lib/plate'
import type { confirmSnap, dropSnap, openSnaps, saveMeal, Snap, snapMeal } from '../lib/capture'
import { saveOnce } from '../lib/save-once'
import { storedUser, userKey } from '../lib/user-store'
import type { CaptureMode } from './Capture'
// The capture screen (photo, voice, scanner, search) loads on first use; the service worker
// precaches it, so it opens offline too.
const Capture = lazy(() => import('./Capture').then((m) => ({ default: m.Capture })))
import { CameraIcon, CheckIcon, ClockIcon, FlameIcon } from './Icons'

const shortName = (name: string) => name.split(',')[0]

export type KainApi = {
  load: (today: string) => Promise<KainData>
  logAgain: (template: FoodLog, today: string, id: string, time?: string) => Promise<FoodLog>
  deleteLog: (id: string) => Promise<void>
  readCache: () => KainData | null
  writeCache: (data: KainData) => void
  saveMeal: typeof saveMeal
  // Snap it: photo in, foods found later, he only says Yes or No.
  snaps: { send: typeof snapMeal; open: typeof openSnaps; yes: typeof confirmSnap; no: typeof dropSnap }
  deleteLogs: (ids: string[]) => Promise<void>
  markRestDay: (date: string) => Promise<void>
}

// Streak and XP from all his days: the server summary for old days, his live rows for the
// last six weeks (so a save or an Undo shows at once).
export function rewardsOf(d: KainData, today: string) {
  const cutoff = addDays(d.today, -HISTORY_DAYS)
  const days = [...d.days.filter((x) => x.date < cutoff), ...summarise(d.history)]
  const own = rewardsFrom({
    days,
    workoutDays: new Set(d.workoutDays),
    restDays: new Set(d.restDays),
    activity: moveDays(d),
    steps: new Map(Object.entries(d.steps ?? {})),
    today,
    proteinTarget: d.targets?.protein ?? 0,
    extraXp: 25 * (d.workoutBests ?? 0),
  })
  return withOneStreak(own, d.oneStreak)
}

export function moveDays(d: KainData): Map<string, MoveDay> {
  const m = new Map<string, MoveDay>()
  for (const a of d.activity ?? []) {
    const x = m.get(a.date) ?? { minutes: 0, steps: d.steps?.[a.date] ?? 0 }
    x.minutes += a.minutes ?? 0
    x.steps = Math.max(x.steps, a.steps ?? 0)
    m.set(a.date, x)
  }
  return m
}

function firstTime(days: number, date: string): boolean {
  const SEEN = userKey('milestones', storedUser(localStorage))
  const key = `${days}:${date}`
  const seen = JSON.parse(localStorage.getItem(SEEN) || '[]') as string[]
  if (seen.includes(key)) return false
  localStorage.setItem(SEEN, JSON.stringify([...seen, key].slice(-20)))
  return true
}

type Sheet =
  | { kind: 'logged'; rows: FoodLog[]; gain: Gain }
  | { kind: 'streak' }
  | { kind: 'milestone'; days: number; freezeEarned: boolean }
  | null

export type ToastAction = { label: string; run: () => void }

type Props = {
  api: KainApi
  footer?: ReactNode
  onToast: (text: string, action?: ToastAction) => void
  plusSignal: number // goes up each time the + in the tab bar is tapped
}

// ---------- Screen ----------

export function Kain({ api, footer, onToast, plusSignal }: Props) {
  const [data, setData] = useState<KainData | null>(() => api.readCache())
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => new Date())
  const [sheet, setSheet] = useState<Sheet>(null)
  const [afterSheet, setAfterSheet] = useState<Sheet>(null)
  const [capture, setCapture] = useState<{ mode: CaptureMode; file?: File; snap?: Snap } | null>(() => {
    // Dev only: ?demo&capture=voice opens the capture screen for screenshots.
    const m = import.meta.env.DEV ? new URLSearchParams(location.search).get('capture') : null
    return m ? { mode: m as CaptureMode } : null
  })
  const [snaps, setSnaps] = useState<Snap[]>([])
  const [answering, setAnswering] = useState(false)
  const loading = useRef(false)
  const lastLoad = useRef(0)
  const cameraRef = useRef<HTMLInputElement>(null)
  const lastPlus = useRef(plusSignal)

  useEffect(() => {
    if (plusSignal !== lastPlus.current) {
      lastPlus.current = plusSignal
      setCapture({ mode: 'plate' })
    }
  }, [plusSignal])

  // The camera has to open inside the tap itself (iOS rule), so the next-meal card
  // clicks a file input here and the capture screen opens with the photo in hand.
  const openCamera = () => cameraRef.current?.click()

  function applyRows(rows: FoodLog[]): Gain | null {
    if (!data) return null
    const before = rewardsOf(data, today)
    const next = { ...data, history: [...data.history, ...rows] }
    const after = rewardsOf(next, today)
    setData(next)
    api.writeCache(next)
    const g = gainOf(before, after)
    if (g.milestone && firstTime(g.milestone, today)) setAfterSheet({ kind: 'milestone', days: g.milestone, freezeEarned: g.freezeEarned })
    return g
  }

  function logged(rows: FoodLog[]) {
    setCapture(null)
    const g = applyRows(rows)
    if (g) setSheet({ kind: 'logged', rows, gain: g })
  }

  async function snap(file: File) {
    onToast('Sending your photo')
    try {
      await api.snaps.send(file, localDate(), localTime())
      onToast('Got it. Say yes or no when it suits you.')
      setSnaps(await api.snaps.open())
    } catch {
      onToast('Photo not sent. Check the plate and tap Log.')
      setCapture({ mode: 'photo', file })
    }
  }

  async function answer(list: Snap[], yes: boolean) {
    if (answering) return
    setAnswering(true)
    const done = await Promise.allSettled(list.map((s) => (yes ? api.snaps.yes(s) : api.snaps.no(s).then(() => [] as FoodLog[]))))
    setAnswering(false)
    const ok = list.filter((_, i) => done[i].status === 'fulfilled')
    setSnaps((l) => l.filter((s) => !ok.some((x) => x.id === s.id)))
    const rows = done.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    if (ok.length < list.length) onToast('Not all saved. Check your connection and tap again.')
    if (rows.length) snapLogged(rows, ok.length === list.length)
  }

  function snapLogged(rows: FoodLog[], all = true) {
    if (rows.every((r) => r.date === today)) return logged(rows)
    setCapture(null)
    applyRows(rows)
    if (all) onToast('Logged on the day you ate it')
  }

  // He changed what it was: his plate is what gets logged, at the photo's own time.
  async function saveChanged(snap: Snap, items: PlateItem[]) {
    const rows = await api.snaps.yes({ ...snap, rows: items.map((i) => toRow(i, snap.date, snap.time)) })
    setSnaps((l) => l.filter((s) => s.id !== snap.id))
    return rows
  }

  async function undoRows(rows: FoodLog[]) {
    const ids = new Set(rows.map((r) => r.id))
    setData((d) => d && { ...d, history: d.history.filter((l) => !ids.has(l.id)) })
    setAfterSheet(null)
    try {
      await api.deleteLogs([...ids])
    } catch {
      onToast('Could not undo. Check your connection.')
      void refresh()
    }
  }

  function closeSheet() {
    setSheet(afterSheet)
    setAfterSheet(null)
  }

  async function restToday() {
    setSheet(null)
    setData((d) => d && { ...d, restDays: [...new Set([...d.restDays, today])] })
    try {
      await api.markRestDay(today)
      onToast('Rest day saved. Your streak is safe today.')
    } catch {
      onToast('Rest day kept on this phone. It syncs when you are back online.')
    }
  }



  const today = localDate(now)

  const refresh = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    try {
      const fresh = await api.load(localDate())
      setData(fresh)
      lastLoad.current = Date.now()
      setError('')
      api.writeCache(fresh)
      setSnaps(await api.snaps.open())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      loading.current = false
    }
  }, [api])

  // Load on open, again whenever he comes back to the app, and keep the clock current
  // so the next-meal card and "today" roll over on their own.
  useEffect(() => {
    void refresh()
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setNow(new Date())
        if (Date.now() - lastLoad.current > 60_000) void refresh()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    const tick = window.setInterval(() => setNow(new Date()), 60_000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.clearInterval(tick)
    }
  }, [refresh])

  // While a fresh photo is being read and the app is open, look for the answer.
  const reading = snaps.some((s) => !s.rows && now.getTime() - s.since < 5 * 60_000)
  useEffect(() => {
    if (!reading) return
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void api.snaps.open().then(
          // Keep the photo links it already has, or every photo reloads.
          (l) => setSnaps((old) => l.map((s) => ({ ...s, photo: old.find((o) => o.id === s.id)?.photo || s.photo }))),
          () => {},
        )
    }, 5000)
    return () => window.clearInterval(t)
  }, [api, reading])

  // Dev only: ?demo&sheet=logged|milestone|streak opens a reward screen for screenshots.
  const devSheet = useRef(import.meta.env.DEV ? new URLSearchParams(location.search).get('sheet') : null)
  useEffect(() => {
    if (!devSheet.current || !data) return
    const k = devSheet.current
    devSheet.current = null
    const rows = data.history.filter((l) => l.date === data.today)
    const g: Gain = { xp: 15, levelUp: null, dayNowSafe: true, streak: 13, milestone: null, freezeEarned: false }
    if (k === 'logged') setSheet({ kind: 'logged', rows, gain: g })
    if (k === 'milestone') setSheet({ kind: 'milestone', days: 7, freezeEarned: true })
    if (k === 'streak') setSheet({ kind: 'streak' })
  }, [data])

  // A cached day from yesterday is not today's: refetch when the date moves on.
  useEffect(() => {
    if (data && data.today !== today) void refresh()
  }, [data, today, refresh])

  const view = useMemo(() => {
    if (!data) return null
    const history = data.history
    const todayLogs = history.filter((l) => l.date === today)
    const r = rewardsOf(data, today)
    const dates = new Set([...data.days.map((d) => d.date), ...data.restDays, ...data.workoutDays])
    for (const l of history) dates.add(l.date)
    if (!todayLogs.length && !data.restDays.includes(today) && !data.workoutDays.includes(today)) dates.delete(today)
    const hist = habits(history, today)
    const card = nextCard(todayLogs, hist, localTime(now))
    return {
      eaten: totals(todayLogs),
      meals: meals(todayLogs),
      rewards: r,
      streak: r.streak,
      loggedToday: r.todayCounts,
      week: week(dates, today, r.frozen),
      card,
      hist,
      usual: usualFoods(history, card.slot, today),
    }
  }, [data, today, now])

  // One tap: the rows show at once, the saves run behind them, Undo removes them again.
  // Each food is saved on its own, so one failed save never loses the others.
  async function logUsual(list: Usual[], time?: string) {
    if (!data) return
    setCapture(null)
    const stamp = Date.now()
    const temps = list.map((u, i): FoodLog => ({ ...u.template, id: `temp-${stamp}-${i}`, date: today, time: time ?? localTime() }))
    const tempIds = new Set(temps.map((t) => t.id))
    setData((d) => d && { ...d, history: [...d.history, ...temps] })
    const done = await Promise.allSettled(
      list.map((u) =>
        saveOnce(
          `${today}|${u.key}`,
          (id) => data.history.some((l) => l.id === id),
          (id) => api.logAgain(u.template, today, id, time),
        ),
      ),
    )
    const rows = done.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    const lost = list.filter((_, i) => done[i].status === 'rejected')
    setData((d) => {
      if (!d) return d
      const n = { ...d, history: [...d.history.filter((l) => !tempIds.has(l.id)), ...rows] }
      if (rows.length) api.writeCache(n)
      return n
    })
    if (!rows.length) return onToast('Not saved. Check your connection and tap again.')
    const g = gainOf(rewardsOf(data, today), rewardsOf({ ...data, history: [...data.history, ...rows] }, today))
    if (g.milestone && firstTime(g.milestone, today)) setSheet({ kind: 'milestone', days: g.milestone, freezeEarned: g.freezeEarned })
    const names = rows.map((r) => shortName(r.name)).join(', ')
    onToast(
      lost.length ? `Saved ${names}. Not saved: ${lost.map((u) => shortName(u.name)).join(', ')}` : `${names} logged${g.xp ? ` · +${g.xp} XP` : ''}`,
      { label: 'Undo', run: () => void undoRows(rows) },
    )
  }

  const header = (
    <header className="header">
      <h1 className="header-title">Kain</h1>
      {view && (
        <button
          className={view.streak > 0 ? 'pill pill-reward' : 'pill'}
          aria-label={`${view.streak} day streak. Open streak`}
          onClick={() => setSheet({ kind: 'streak' })}
        >
          <FlameIcon />
          {view.streak}
        </button>
      )}
    </header>
  )

  if (!data || !view) {
    return (
      <>
        {header}
        <section className="glass card small muted">
          {error ? `Could not load your day: ${error}` : 'Loading your day'}
        </section>
        {footer}
      </>
    )
  }

  const kcalTarget = data.targets?.kcal ?? 0
  const proteinTarget = data.targets?.protein ?? 0
  const kcalLeft = kcalTarget - view.eaten.kcal
  const next = view.hist.find((h) => h.id === view.card.slot)
  const usual = next ? usualMeal(view.usual, next.days) : []
  const ready = snaps.filter((s) => s.rows?.length)
  const early = next && next.id !== slotOf(localTime(now)) // logged ahead of its own time of day

  return (
    <>
      {header}

      {error && (
        <p className="small muted offline-note">Showing your last saved day. Could not refresh: {error}</p>
      )}

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void snap(file)
        }}
      />
      {snaps.length > 0 && (
        <section className="glass card snaps" aria-label="Meals to check">
          <h2 className="card-title">Did you eat this?</h2>
          {snaps.map((s) => (
            <div key={s.id} className="snap">
              {s.photo && <img src={s.photo} alt="Your meal" className="snap-photo" />}
              <div className="snap-main">
                <b>
                  {s.date === today ? '' : `${s.date === addDays(today, -1) ? 'Yesterday' : s.date} `}
                  {s.time}
                  {s.rows?.length ? ` · ${fmt(s.rows.reduce((t, r) => t + r.kcal, 0))} kcal` : ''}
                </b>
                <small className="muted">
                  {s.rows?.length
                    ? s.rows.map((r) => `${shortName(r.name)} ${gramsLabel(r.grams)}`).join(', ')
                    : s.rows
                      ? 'No food found in this photo'
                      : 'Waiting for your Mac to read it'}
                </small>
                <div className="snap-answer">
                  <button className="btn btn-out" disabled={answering} onClick={() => void answer([s], false)}>
                    {s.rows?.length ? 'No' : 'Remove'}
                  </button>
                  <button className="btn btn-out" disabled={answering} onClick={() => setCapture({ mode: 'plate', snap: s })}>
                    {s.rows?.length ? 'Change' : 'Type it'}
                  </button>
                  {!!s.rows?.length && (
                    <button className="btn" disabled={answering} onClick={() => void answer([s], true)}>
                      Yes
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          {ready.length > 1 && (
            <button className="btn" disabled={answering} onClick={() => void answer(ready, true)}>
              Yes to all {ready.length}
            </button>
          )}
        </section>
      )}
      <section aria-label="Today">
        <p className="lead-number">{fmt(kcalTarget > 0 ? Math.abs(kcalLeft) : view.eaten.kcal)}</p>
        <p className="lead-label">{kcalTarget > 0 ? (kcalLeft >= 0 ? 'kcal left today' : 'kcal over today') : 'kcal eaten today'}</p>
        {kcalTarget > 0 && (
          <>
            <div className="bar-row">
              <span>Calories</span>
              <span className="muted">
                {fmt(view.eaten.kcal)} of {fmt(kcalTarget)}
              </span>
            </div>
            <Bar value={view.eaten.kcal} target={kcalTarget} />
          </>
        )}
        <div className="bar-row">
          <span>Protein</span>
          <span className="muted">
            {fmt(view.eaten.protein)}
            {proteinTarget > 0 && ` of ${fmt(proteinTarget)}`} g
          </span>
        </div>
        {proteinTarget > 0 && <Bar value={view.eaten.protein} target={proteinTarget} />}
      </section>

      <section className="glass card" aria-label="Next meal">
        <p className="eyebrow">{next ? `Next, around ${next.usual}` : 'Anything else today?'}</p>
        <h2 className="card-title">{next?.label ?? 'Snack'}</h2>
        {usual.length > 0 && (
          <p className="detail">
            <ClockIcon />
            <span>Your usual: {usual.map((u) => `${shortName(u.name)} ${gramsLabel(u.grams)}`).join(', ')}</span>
          </p>
        )}
        <div className="card-foot">
          {usual.length > 0 ? (
            <button className="btn btn-out" onClick={() => void logUsual(usual, early ? next!.usual : undefined)}>
              <CheckIcon />
              Log usual
            </button>
          ) : (
            <span className="small muted">1 photo</span>
          )}
          <button className="btn" onClick={openCamera}>
            <CameraIcon />
            Snap it
          </button>
        </div>
      </section>

      {view.meals.map((m) => (
        <section key={m.id} aria-label={m.label}>
          <div className="list-head">
            <h2 className="list-title">{m.label}</h2>
            <span>
              {m.logs[0].time} · {fmt(m.totals.kcal)} kcal
            </span>
          </div>
          <ul className="list">
            {m.logs.map((l) => (
              <li key={l.id} className={l.id.startsWith('temp-') ? 'list-row saving' : 'list-row'}>
                <span className="list-main">
                  <b>{l.name}</b>
                  <small>{gramsLabel(l.grams)}</small>
                </span>
                <button
                  className="list-end"
                  aria-label={`${l.name}, ${fmt(l.kcal)} kcal. Remove`}
                  onClick={() => onToast(shortName(l.name), { label: 'Remove', run: () => void undoRows([l]) })}
                >
                  <b>{fmt(l.kcal)} kcal</b>
                  <small>{fmt(l.protein)} g protein</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {footer}

      {sheet?.kind === 'logged' && (() => {
        const rows = sheet.rows
        const slot = slotOf(rows[0]?.time ?? localTime())
        const label = SLOTS.find((x) => x.id === slot)!.label
        const added = totals(rows)
        const kLeft = (data.targets?.kcal ?? 0) - view.eaten.kcal
        const pLeft = (data.targets?.protein ?? 0) - view.eaten.protein
        const nh = view.hist.find((h) => h.id === view.card.slot)
        let detail = ''
        if (data.targets) {
          if (kLeft <= 0) detail = 'You are at your calories for today.'
          else {
            const fits = view.usual
              .filter((u) => u.template.kcal <= kLeft)
              .sort((a, b) => b.template.protein - a.template.protein)
              .slice(0, 2)
            detail = `${fmt(kLeft)} kcal and ${fmt(Math.max(0, pLeft))} g protein left.`
            if (fits.length && fits.reduce((t, u) => t + u.template.kcal, 0) <= kLeft)
              detail += ` ${fits.map((u) => u.name.split(',')[0]).join(' + ')} fits.`
          }
        }
        const nextLine = view.card.slot && nh ? { title: `Next: ${nh.label.toLowerCase()} around ${nh.usual}`, detail } : detail ? { title: 'Rest of today', detail } : null
        return (
          <JustLogged
            title={`${label} logged`}
            count={rows.length}
            added={added}
            eaten={view.eaten}
            targets={data.targets}
            gain={sheet.gain}
            next={nextLine}
            onDone={closeSheet}
            onUndo={() => {
              setSheet(null)
              void undoRows(rows)
            }}
          />
        )
      })()}
      {sheet?.kind === 'milestone' && (
        <Milestone days={sheet.days} rewards={view.rewards} freezeEarned={sheet.freezeEarned} onDone={() => setSheet(null)} />
      )}
      {sheet?.kind === 'streak' && (
        <StreakSheet rewards={view.rewards} week={view.week} canRest={!view.loggedToday && !view.rewards.one} onRest={restToday} onClose={() => setSheet(null)} />
      )}

      {capture && (
        <Suspense fallback={<div className="capture-wait" />}>
        <Capture
          mode={capture.mode}
          initialFile={capture.file}
          snap={capture.snap}
          history={data.history}
          usual={view.usual}
          onUsual={(u) => void logUsual([u])}
          saveRows={capture.snap ? (items) => saveChanged(capture.snap!, items) : api.saveMeal}
          onClose={() => setCapture(null)}
          onLogged={capture.snap ? (rows) => snapLogged(rows) : logged}
        />
        </Suspense>
      )}
    </>
  )
}
