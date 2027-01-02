import { flushSync } from 'react-dom'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  addDays,
  fmt,
  habits,
  localDate,
  localTime,
  mealName,
  meals,
  nextCard,
  totals,
  usualCards,
  usualFoods,
  week,
  type FoodLog,
  type Usual,
} from '../lib/day'
import { HISTORY_DAYS, type KainData } from '../lib/food'
import { gain as gainOf, rewards as rewardsFrom, summarise, type Gain, type MoveDay } from '../lib/rewards'
import { calm } from '../lib/gestures'
import { MOODS, MOOD_LINES, moodOf, pickLine, type Mood } from '../lib/mood'
import { headline } from '../lib/words'
import { FileInput } from './FileInput'
import { JustLogged } from './Rewards'
import { BigDay, DayMoment, flameClass, StreakPage } from './Streak'
import { HoldButton, Count, MoodPic, SaveLabel, tickTime, Wheel, type Saving } from './Moves'
import { itemFromRow, remembered, toRow, type DraftRow, type MealRow, type PlateItem } from '../lib/plate'
import { besideOwn, keyOf, lessonOf, placeOf, sift, type Asked, type Double } from '../lib/doubles'
import { afterUndo } from '../lib/undo-time'
import type { confirmSnap, dropSnap, joinSnap, KeptPhoto, learnDouble, logsBetween, mealPhotos, openSnaps, SaveMeal, Snap } from '../lib/capture'
import { openingReady } from '../lib/opening'
import { hasUnsent, type PhotoQueue, type Unsent } from '../lib/photo-queue'
import { byMeal, MAX_PICTURES, sameMeal, takenAt, takenOf, type Taken } from '../lib/photo-time'
import { loadStill, orReload } from '../lib/fresh'
import { shared } from '../lib/shared'
import { saveAllOnce, saveOnce } from '../lib/save-once'
import { hasPlan, startsOn } from '../lib/buhat'
import { storedUser, userKey } from '../lib/user-store'
import type { CaptureMode } from './Capture'
// The capture screen (photo, voice, scanner, search) loads on first use; the service worker
// precaches it, so it opens offline too.
const Capture = lazy(() => orReload(() => import('./Capture'), hasUnsent).then((m) => ({ default: m.Capture })))
import { AddPicture, type NewMeal } from './AddPicture'
import { CheckMeals, dayName, MealView, Pictures, shortName } from './Meal'
import { MealList, Month } from './Month'
import { UsualCards } from './UsualCards'
import { CalendarIcon, CameraIcon, CheckIcon, ChevronRightIcon, FlameIcon, PictureIcon, TypeIcon } from './Icons'
import { FirstOpen, WeekPage, YearStory } from './Recap'
import { AskAlerts } from './Reminder'

export type KainApi = {
  load: (today: string) => Promise<KainData>
  logAgain: (template: FoodLog, today: string, id: string, time?: string) => Promise<FoodLog>
  readCache: () => KainData | null
  writeCache: (data: KainData) => void
  // Log, edit and delete are done once they are on the phone; `waiting` counts what a try left behind.
  saveMeal: SaveMeal
  // `refused`: 'date time' of a food the server does not take, '' when there is none.
  waiting: { get: () => number; refused: () => string; subscribe: (f: () => void) => () => void }
  photos: PhotoQueue
  unsend: (s: { id: string; date: string; time: string }) => Promise<void>
  // Take a photo: it logs itself once the foods are read. Photos his Mac found wait for a Yes.
  snaps: { open: typeof openSnaps; yes: typeof confirmSnap; no: typeof dropSnap; join: typeof joinSnap; learn: typeof learnDouble; kept: typeof mealPhotos }
  logsBetween: typeof logsBetween
  deleteLogs: (ids: string[], pics?: { id: string; path: string }[]) => Promise<void>
  markRestDay: (date: string) => Promise<void>
  saveGoal: (kcal: number) => Promise<void>
}

// Streak and XP from all his days: the server summary for old days, his live rows for the
// last six weeks (so a save or an Undo shows at once).
export function rewardsOf(d: KainData, today: string, plan = hasPlan(storedUser(localStorage))) {
  const cutoff = addDays(d.today, -HISTORY_DAYS)
  const days = [...d.days.filter((x) => x.date < cutoff), ...summarise(d.history)]
  return rewardsFrom({
    plan,
    days,
    workoutDays: new Set(d.workoutDays),
    restDays: new Set(d.restDays),
    activity: moveDays(d),
    steps: new Map(Object.entries(d.steps ?? {})),
    today,
    proteinTarget: d.targets?.protein ?? 0,
    extraXp: 25 * (d.workoutBests ?? 0),
  })
}

// Stays when he closes the app.
function useSaved<T>(name: string, start: T) {
  const key = userKey(name, storedUser(localStorage))
  const [value, set] = useState<T>(() => {
    try {
      return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? start
    } catch {
      return start
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // full: it holds until he closes the app
    }
  }, [key, value])
  return [value, set] as const
}
type Left = { id: string; date: string; time: string; out: Asked[] } // foods of one photo that were not counted again

const ownTimes = (photos: { path: string }[]) => photos.filter((p) => p.path.includes('-app-')).map((p) => takenOf(p.path))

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

const GOALS = Array.from({ length: 57 }, (_, i) => 1200 + i * 50) // 1,200 to 4,000 kcal

type Sheet =
  | { kind: 'logged'; rows: FoodLog[]; gain: Gain }
  | { kind: 'streak' }
  | { kind: 'day'; streak: number; gold: boolean; saved: boolean }
  | { kind: 'milestone'; days: number; freezeEarned: boolean }
  | null

// Counts the saves, so a load that started before one goes again. Outside the page: a food he
// logged just before a look at the gym lands when the page is a new one.
const changes = shared(0)

// Rows he deleted. They stay out of sight also when a load that started before the delete comes in.
const deleted = shared<ReadonlySet<string>>(new Set())
const hide = (ids: string[]) => deleted.set(new Set([...deleted.get(), ...ids]))
const unhide = (ids: string[]) => deleted.set(new Set([...deleted.get()].filter((x) => !ids.includes(x))))

// The meal he has open: logged rows, or a photo that is not logged yet.
type Open = { rows: MealRow[]; logs?: FoodLog[]; snap?: Snap; pic?: Pick<KeptPhoto, 'photo'> & Partial<KeptPhoto>; date: string; time: string; pick?: string }

export type ToastAction = { label: string; run: () => void }

type Props = {
  api: KainApi
  footer?: ReactNode
  onToast: (text: string, action?: ToastAction) => void
  shot: File | null // the photo he just took with the round button
  onShot: () => void // it is on its way
  onCamera: () => void
}

// ---------- Screen ----------

export function Kain({ api, footer, onToast, shot, onShot, onCamera }: Props) {
  const [data, setData] = useState<KainData | null>(() => api.readCache())
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => new Date())
  const [sheet, setSheet] = useState<Sheet>(null)
  const [afterSheet, setAfterSheet] = useState<Sheet>(null)
  const [capture, setCapture] = useState<{ mode: CaptureMode; snap?: Snap } | null>(() => {
    // Dev only: ?demo&capture=voice opens the capture screen for screenshots.
    const m = import.meta.env.DEV ? new URLSearchParams(location.search).get('capture') : null
    return m ? { mode: m as CaptureMode } : null
  })
  const [snaps, setSnaps] = useState<Snap[]>([])
  const [kept, setKept] = useState<KeptPhoto[]>([])
  const [open, setOpen] = useState<Open | null>(null)
  const [keptIn, setKeptIn] = useState(false) // `kept` is there, so the Mac's copy of his own picture can be told
  const [told, setTold] = useSaved<Record<string, boolean>>('doubles-told', {}) // the same food or another one, by `keyOf`
  const [left, setLeft] = useSaved<Left[]>('doubles-left', [])
  const [checking, setChecking] = useState(false)
  const [month, setMonth] = useState<string | null>(null) // the open month page, '2026-12'
  const [day, setDay] = useState<string | null>(null) // the day before today he looks at
  const [past, setPast] = useState<{ day: string; logs: FoodLog[]; photos: KeptPhoto[] } | null>(null) // from the server: days too old for `data` and `kept`
  const [pastFailed, setPastFailed] = useState(false)
  const gone = useSyncExternalStore(deleted.subscribe, deleted.get)
  const [pull, setPull] = useState(0)
  const [edits, setEdits] = useState(0) // the month page loads again after a change
  const sending = useSyncExternalStore(api.photos.subscribe, api.photos.get)
  const unsaved = useSyncExternalStore(api.waiting.subscribe, api.waiting.get)
  const [refusedOn, refusedAt] = useSyncExternalStore(api.waiting.subscribe, api.waiting.refused).split(' ')
  const own = useRef(false) // this page made the change, so it shows it already
  const changed = () => {
    own.current = true
    changes.set(changes.get() + 1)
    own.current = false
  }
  // The loading page goes once there is a day, or the word that there is none.
  useEffect(() => {
    if (data || error) openingReady()
  }, [data, error])
  const loading = useRef(false)
  const lastLoad = useRef(0)
  const settled = useRef(new Set<string>()) // photos answered here: a late reply must not bring them back
  const yeses = useRef(0)
  const proteinTimer = useRef(0)
  const points = useRef(0) // from photo meals, not shown yet
  const [goal, setGoal] = useState<number | null>(null) // the wheel is open
  const [goalSaving, setGoalSaving] = useState<Saving>(false)
  const taken = useRef<File | null>(null)
  const library = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState<NewMeal[]>([]) // pictures he looks over before they go off, one meal at a time

  useEffect(() => {
    if (!shot || taken.current === shot) return
    taken.current = shot
    onShot()
    setMonth(null)
    setDay(null)
    snap(shot)
  }, [shot]) // eslint-disable-line

  // Rows he saved again replace the old ones. Older days live in the month page only.
  const withRows = (d: KainData, rows: FoodLog[]): KainData => ({
    ...d,
    history: [...d.history.filter((l) => !rows.some((r) => r.id === l.id)), ...rows.filter((r) => r.date >= addDays(d.today, -HISTORY_DAYS))],
  })

  function applyRows(rows: FoodLog[]): Gain | null {
    if (!data) return null
    changed()
    if (rows.some((r) => deleted.get().has(r.id))) unhide(rows.map((r) => r.id)) // saved again
    const before = rewardsOf(data, today)
    const next = withRows(data, rows)
    const after = rewardsOf(next, today)
    setData((d) => d && withRows(d, rows))
    setPast((p) => p && { ...p, logs: [...p.logs.filter((l) => !rows.some((r) => r.id === l.id)), ...rows.filter((r) => r.date === p.day)] })
    api.writeCache(withRows(api.readCache() ?? data, rows)) // not from `data`: another save may be newer
    setEdits((n) => n + 1)
    const g = gainOf(before, after)
    celebrate(g, before.frozen.size < after.frozen.size || after.frozen.has(addDays(today, -1)))
    const goal = data.targets?.protein ?? 0
    const had = (d: KainData) => totals(d.history.filter((l) => l.date === today)).protein
    // After the "logged" line and its Undo, which would hide it.
    if (goal && had(data) < goal && had(next) >= goal) proteinTimer.current = window.setTimeout(() => onToast(`${fmt(goal)} g protein. Muscles say thanks.`), 4600)
    return g
  }

  // The big moments come after the "logged" page when there is one, at once when there is none.
  function celebrate(g: Gain, saved: boolean) {
    const s: Sheet =
      g.milestone && firstTime(g.milestone, today)
        ? { kind: 'milestone', days: g.milestone, freezeEarned: g.freezeEarned }
        : g.dayNowSafe && g.streak > 0
          ? { kind: 'day', streak: g.streak, gold: g.gold, saved }
          : null
    if (s) setSheet(s)
  }

  function logged(rows: FoodLog[]) {
    setCapture(null)
    const g = applyRows(rows)
    const page: Sheet = g && { kind: 'logged', rows, gain: g }
    if (g?.dayNowSafe || g?.milestone) setAfterSheet(page)
    else setSheet(page)
  }

  // On the "Add" sheet and on the phone, until he sends it or says no.
  const holdMeal = (m: NewMeal) => void api.photos.hold({ id: m.id, files: m.files, ...m.at, ask: m.ask })
  function lookOver(meals: Omit<NewMeal, 'id'>[]) {
    const l = meals.map((m) => ({ ...m, id: crypto.randomUUID() }))
    l.forEach(holdMeal)
    setAdding((all) => [...all, ...l])
  }
  // He closed the app, or looked at the gym, before he sent them.
  useEffect(() => {
    void api.photos.held().then((l) => setAdding((all) => [...all, ...l.filter((h) => !all.some((m) => m.id === h.id)).map(({ id, files, date, time, ask }) => ({ id, files, at: { date, time }, ask }))]))
  }, [api])

  // A new photo: he can turn it, add a close-up or say what it is, then Send.
  function snap(file: File) {
    setCapture(null)
    lookOver([{ files: [file], at: { date: localDate(), time: localTime() }, ask: false }])
  }

  // Pictures from his photos belong to the time they were taken. Without one inside, he is asked.
  async function insert(files: File[]) {
    const pics: { file: File; at: Taken | null }[] = []
    for (const file of files) {
      try {
        ;(await createImageBitmap(file)).close()
        pics.push({ file, at: takenAt(await file.arrayBuffer()) })
      } catch {
        onToast(files.length > 1 ? 'One picture does not open. The others are here.' : 'This picture does not open. Pick another one.')
      }
    }
    const now = { date: day ?? localDate(), time: localTime() } // the day he looks at
    // More close-ups than fit: the rest is asked as its own.
    const fit = byMeal(pics).flatMap((m) => Array.from({ length: Math.ceil(m.length / MAX_PICTURES) }, (_, i) => m.slice(i * MAX_PICTURES, (i + 1) * MAX_PICTURES)))
    lookOver(fit.map((m) => ({ files: m.map((p) => p.file), at: m[0].at ?? now, ask: !m[0].at })))
  }

  // It goes off and the screen is free: the meal is logged the next time he opens the app.
  function addMeal(id: string, [file, ...more]: File[], at: Taken, about: string) {
    setAdding((l) => l.filter((m) => m.id !== id))
    void api.photos.add(file, at.date, at.time, undefined, { more, about }, id)
    goDay(today) // there he sees it being sent
    onToast(`Added: ${mealName(at.time)}, ${at.date === today ? '' : `${dayName(at.date)}, `}${at.time}`)
  }

  // A part of it may have arrived, so the server hears of it too.
  function unsend(s: Unsent) {
    if (api.photos.busy(s.id)) return // it just started again
    settled.current.add(s.id)
    api.photos.forget(s.id)
    void api.unsend({ id: s.id, date: s.date, time: s.time }).catch(() => {})
  }

  const showSnaps = (l: Snap[]) => {
    setSnaps(l.filter((s) => !settled.current.has(s.id)))
    // It said not sent, but it arrived and is read.
    for (const u of api.photos.get()) if (u.failed && l.some((s) => s.id === u.id && s.rows)) api.photos.forget(u.id)
  }

  const keepPhoto = (s: Snap, rows: FoodLog[]) =>
    s.photo && rows.length && setKept((k) => [{ id: s.id, path: s.path, photo: s.photo, more: s.more, logs: rows.map((r) => r.id) }, ...k])

  const xp = () => {
    const n = points.current
    points.current = 0
    return n ? ` · +${n} XP` : ''
  }

  // Logs or drops one photo. false: it did not reach the server and stays. null: another phone was
  // first, and its answer counts. `byHand`: he tapped it, so then he is told. `typed`: he also saw the weights.
  async function settle(s: Snap, rows: DraftRow[] | null, byHand = false, typed = false): Promise<FoodLog[] | false | null> {
    settled.current.add(s.id)
    try {
      const { rows: saved, by } = rows ? await api.snaps.yes({ ...s, rows }, typed) : { rows: [], by: (await api.snaps.no(s)) ? 'here' : 'elsewhere' }
      setSnaps((l) => l.filter((x) => x.id !== s.id))
      if (by !== 'here') {
        if (byHand) onToast(by === 'gone' ? 'You removed this one on another phone, so it is not logged.' : 'Already logged on another phone. That one counts.')
        void refresh()
        return null
      }
      keepPhoto(s, saved)
      if (saved.length) points.current += applyRows(saved)?.xp ?? 0
      return saved
    } catch {
      settled.current.delete(s.id)
      return false
    }
  }

  // Where the food is that a new photo may show again.
  const place = (s: Snap) => (d: Double) => placeOf(s, snaps, (data?.history ?? []).filter((l) => !gone.has(l.id)), addDays(today, -HISTORY_DAYS), d)
  // Says what it did not count twice by itself, until he taps it away. One tap counts it after all, and it learns from that.
  function leftOut(s: Snap, out: Asked[]) {
    const own = out.filter((o) => !(keyOf(o) in told))
    if (own.length) setLeft((l) => [...l.filter((x) => x.id !== s.id), { id: s.id, date: s.date, time: s.time, out: own }])
  }
  async function addLeft(l: Left) {
    setLeft((all) => all.filter((x) => x.id !== l.id))
    try {
      applyRows(await api.saveMeal(l.out.map((o) => itemFromRow(o.row)), l.date, l.time, null))
      for (const o of l.out) learn(o, false)
    } catch {
      setLeft((all) => [...all, l])
      onToast('Not saved. Check your connection and try again.')
    }
  }
  const outOf = (s: Snap) => foundAll.find((f) => f.s.id === s.id)?.out ?? []
  const learn = (q: Asked, same: boolean) => void api.snaps.learn(lessonOf(q, same)).catch(() => {}) // it asks again next time
  async function join(s: Snap, out: Asked[]) {
    settled.current.add(s.id)
    try {
      await api.snaps.join(s, [...new Set(out.map((o) => o.double.id))])
      setSnaps((l) => l.filter((x) => x.id !== s.id))
      leftOut(s, out)
    } catch {
      settled.current.delete(s.id)
    }
  }
  // His own photos log themselves, with what he fixed on the same meal before.
  useEffect(() => {
    if (!data) return
    for (const s of snaps) {
      if (s.id === capture?.snap?.id) continue // he is typing this one himself
      if (!s.own || !s.rows?.length || settled.current.has(s.id) || api.photos.get().some((u) => u.id === s.id)) continue
      const { eat, out, ask, wait } = sift(s.rows, place(s), told)
      if (ask.length || wait) continue
      if (!eat.length) {
        void join(s, out)
        continue
      }
      const rows = remembered(eat, data.history)
      const known = rows.some((x, i) => x.grams !== eat[i].grams)
      void settle(s, rows).then((ok) => {
        if (!ok) return
        const plus = xp()
        leftOut(s, out)
        if (s.date !== today) onToast(`${mealName(s.time)} of ${dayName(s.date)} is logged${plus}`)
        else if (known) onToast(`Same as last time, so I used those weights.${plus}`)
        else if (plus) onToast(`${mealName(s.time)} logged${plus}`)
      })
    }
  }, [snaps, data, sending, capture, told]) // eslint-disable-line

  async function answer(s: Snap, yes: boolean): Promise<boolean> {
    const out = outOf(s)
    const ok = await settle(s, yes ? s.rows : null, true)
    if (ok === false) {
      onToast('Not saved. Check your connection and try again.')
      return false
    }
    if (yes && ok) {
      yeses.current++
      leftOut(s, out)
    }
    if (found.length <= 1) endCheck()
    return true
  }

  function endCheck() {
    setChecking(false)
    if (yeses.current) onToast(`${yeses.current === 1 ? 'Logged' : `${yeses.current} meals logged`}${xp()}. Nothing left to check.`)
    yeses.current = 0
  }

  // Save on the meal page. Only rows he touched, or whose weight was a guess, are written again.
  async function saveOpen(o: Open, items: PlateItem[], removed: string[]): Promise<() => void> {
    if (o.snap) {
      const out = outOf(o.snap)
      const ok = await settle(o.snap, items.map((i) => toRow(i, o.date, o.time)), true, true)
      if (ok === false) throw new Error('not saved')
      if (ok) leftOut(o.snap, out)
      return () => {
        setOpen(null)
        if (checking) {
          if (ok) yeses.current++
          if (found.length <= 1) endCheck()
        } else if (ok) onToast(`${mealName(o.time)} logged${xp()}`)
      }
    }
    const logs = o.logs ?? []
    const byTime = new Map<string, PlateItem[]>()
    for (const i of items) {
      const l = logs.find((x) => x.id === i.key)
      const was = l && itemFromRow(l)
      if (was && was.name === i.name && was.grams === i.grams && !was.gramsGuess) continue
      const time = l?.time ?? o.time
      byTime.set(time, [...(byTime.get(time) ?? []), i])
    }
    const saved = (await Promise.all([...byTime].map(([time, list]) => api.saveMeal(list, o.date, time, null)))).flat()
    if (removed.length) await api.deleteLogs(removed)
    changed()
    if (saved.length) applyRows(saved)
    takeOut(new Set(removed))
    setEdits((n) => n + 1)
    return () => {
      setOpen(null)
      onToast('Saved')
    }
  }

  // Not mine: the meal leaves the page at once and the server when Undo is over or the app closes.
  function dropMeal(logs: FoodLog[], pic?: Open['pic']) {
    const ids = logs.map((l) => l.id)
    const pics = [...new Set([...kept.filter((p) => p.logs.some((l) => ids.includes(l))), ...(pic?.id ? [pic as KeptPhoto] : [])])]
    setOpen(null)
    hide(ids)
    const said = `${mealName(logs[0].time)} deleted`
    const undo = afterUndo((left) => {
      void undoRows(logs, pics.filter((p) => p.path)).then((ok) => ok && setKept((k) => k.filter((p) => !pics.includes(p))))
      if (left) onToast(said) // the Undo goes
    }, 5000)
    onToast(said, { label: 'Undo', run: () => void (undo() && unhide(ids)) })
  }

  // The same meal again, now.
  async function copyMeal(logs: FoodLog[]) {
    const day = localDate() // `today` can be a minute old
    try {
      const rows = await saveAllOnce(
        logs.map((l) => `copy|${day}|${l.id}`),
        (id) => !!data?.history.some((l) => l.id === id),
        (ids) => api.saveMeal(logs.map((l, i) => ({ ...itemFromRow(l), key: ids[i] })), day, localTime(), null),
      )
      goDay(day)
      applyRows(rows)
      onToast(`${mealName(logs[0].time)} copied to today`, { label: 'Undo', run: () => void undoRows(rows) })
    } catch {
      onToast('Not saved. Check your connection and try again.')
    }
  }

  // Off the page and out of the copy on the phone, or it is back the next time without internet.
  // The copy is changed on its own: this page can be closed already when the 5 s are over.
  const takeOut = (ids: ReadonlySet<string>) => {
    const without = (d: KainData): KainData => ({ ...d, history: d.history.filter((l) => !ids.has(l.id)) })
    hide([...ids])
    const copy = api.readCache()
    if (copy) api.writeCache(without(copy))
    setData((d) => d && without(d))
  }

  async function undoRows(rows: FoodLog[], pics: KeptPhoto[] = []): Promise<boolean> {
    window.clearTimeout(proteinTimer.current)
    const ids = new Set(rows.map((r) => r.id))
    takeOut(ids)
    setAfterSheet(null)
    setEdits((n) => n + 1)
    try {
      await api.deleteLogs([...ids], pics.map(({ id, path }) => ({ id, path })))
      changed()
      return true
    } catch {
      unhide([...ids])
      changed()
      onToast('Not removed. Check your connection.')
      void refresh()
      return false
    }
  }

  async function saveGoal(kcal: number) {
    setGoalSaving('busy')
    try {
      await api.saveGoal(kcal)
      changed()
      const put = (d: KainData | null) => d && { ...d, targets: d.targets && { ...d.targets, kcal } }
      setData(put)
      const n = put(api.readCache() ?? data)
      if (n) api.writeCache(n)
      setGoalSaving('done')
      await tickTime()
      setGoal(null)
    } catch {
      onToast('Not saved. Check your connection and try again.')
    }
    setGoalSaving(false)
  }

  function closeSheet() {
    setSheet(afterSheet)
    setAfterSheet(null)
  }

  async function restToday() {
    setSheet(null)
    changed()
    setData((d) => d && { ...d, restDays: [...new Set([...d.restDays, today])] })
    try {
      await api.markRestDay(today)
      onToast('Rest day saved. Your streak is safe today.')
    } catch {
      onToast('Rest day kept on this phone. It syncs when you are back online.')
    }
  }

  const today = localDate(now)

  // Today closes the streak and the month page too; the back arrow of another day returns to them.
  function goDay(d: string) {
    setDay(d < today ? d : null)
    if (d >= today) {
      setSheet(null)
      setMonth(null)
    }
  }
  useEffect(() => void scrollTo(0, 0), [day])

  const refresh = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    let seen: number | null = null
    try {
      const fresh = await loadStill(() => api.load(localDate()), changes.get)
      seen = changes.get()
      setData(fresh)
      setEdits((n) => n + 1) // an open month page gets new photo links
      lastLoad.current = Date.now()
      setError('')
      api.writeCache(fresh)
      const open = await api.snaps.open().catch(() => null) // the day is there, so this is not "no internet"
      // Back to the oldest photo his Mac found. What was logged while this loaded stays.
      const from = [addDays(localDate(), -6), ...(open ?? []).filter((s) => !s.own).map((s) => s.date)].sort()[0]
      await api.snaps.kept(from, localDate()).then(
        (l) => {
          setKept((k) => [...l, ...k.filter((p) => !l.some((x) => x.id === p.id))])
          setKeptIn(true)
        },
        () => setKeptIn(false), // no pictures is fine
      )
      if (open) showSnaps(open)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      loading.current = false
      if (seen !== null && seen !== changes.get()) void refresh() // saved while the photos loaded
    }
  }, [api])

  // A save of the page that was open before this one.
  useEffect(() => changes.subscribe(() => void (own.current || refresh())), [refresh])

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

  // It says "no internet": look again on its own, so the words go when the internet is back.
  useEffect(() => {
    if (!error) return
    const look = () => void (document.visibilityState === 'visible' && refresh())
    const t = window.setInterval(look, 15_000)
    window.addEventListener('online', look)
    return () => {
      window.clearInterval(t)
      window.removeEventListener('online', look)
    }
  }, [error, refresh])

  // Pull down at the top: the flame stretches, let go and it jumps while the day loads again.
  const free = goal === null && !adding.length && !open && !checking && !capture && !sheet && !day && !month
  useEffect(() => {
    if (!free) return
    let from: number | null = null
    let far = 0
    const down = (e: TouchEvent) => (from = scrollY <= 0 ? e.touches[0].clientY : null)
    const move = (e: TouchEvent) => {
      if (from === null) return
      far = Math.max(0, Math.min(120, (e.touches[0].clientY - from) / 2))
      setPull(far)
    }
    const up = () => {
      if (far > 60) void refresh()
      from = null
      far = 0
      setPull(0)
    }
    addEventListener('touchstart', down, { passive: true })
    addEventListener('touchmove', move, { passive: true })
    addEventListener('touchend', up)
    addEventListener('touchcancel', up)
    return () => {
      removeEventListener('touchstart', down)
      removeEventListener('touchmove', move)
      removeEventListener('touchend', up)
      removeEventListener('touchcancel', up)
    }
  }, [free, refresh])

  // A photo arrived, maybe sent while he was on the gym page: show it as being read.
  const onWay = useRef(sending.length)
  useEffect(() => {
    if (sending.length < onWay.current) void api.snaps.open().then(showSnaps, () => {})
    onWay.current = sending.length
  }, [api, sending])

  // While a fresh photo is being read and the app is open, look for the answer.
  const reading = snaps.some((s) => !s.rows && now.getTime() - s.since < 5 * 60_000)
  useEffect(() => {
    if (!reading) return
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void api.snaps.open().then(showSnaps, () => {})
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
    const g: Gain = { xp: 15, levelUp: null, dayNowSafe: true, streak: 13, milestone: null, freezeEarned: false, gold: false }
    if (k === 'logged') setSheet({ kind: 'logged', rows, gain: g })
    if (k === 'milestone') setSheet({ kind: 'milestone', days: 7, freezeEarned: true })
    if (k === 'streak') setSheet({ kind: 'streak' })
    if (k === 'day') setSheet({ kind: 'day', streak: 13, gold: false, saved: false })
    if (k === 'saved') setSheet({ kind: 'day', streak: 13, gold: false, saved: true })
    if (k === 'daypage') setDay(addDays(data.today, -1))
    if (k === 'meal') {
      const l = meals(rows).at(-1)!.logs
      setOpen({ rows: l, logs: l, date: l[0].date, time: l[0].time, pick: l[0].id })
    }
    if (k === 'check') setChecking(true)
    if (k === 'week' || k === 'year' || k === 'first') setRecap(k)
    if (k === 'month') setMonth(data.today.slice(0, 7))
  }, [api, data])

  // The very first time he opens it, and the week when he taps the Sunday alert.
  // A tap on the streak widget opens the streak.
  useEffect(() => {
    if (new URLSearchParams(location.search).get('go') === 'streak') setSheet({ kind: 'streak' })
    if (new URLSearchParams(location.search).has('go')) history.replaceState(null, '', location.pathname)
  }, [])
  const [held, setHeld] = useState<{ logs: FoodLog[]; pic?: KeptPhoto } | null>(null)
  const [recap, setRecap] = useState<'week' | 'year' | 'first' | null>(() => {
    const q = new URLSearchParams(location.search)
    if (q.has('week')) return 'week'
    return !q.has('demo') && !localStorage.getItem('saulog-first') ? 'first' : null
  })
  const closeRecap = () => {
    if (recap === 'first') localStorage.setItem('saulog-first', '1')
    if (recap === 'week' && new URLSearchParams(location.search).has('week')) history.replaceState(null, '', location.pathname)
    setRecap(null)
  }

  // A cached day from yesterday is not today's: refetch when the date moves on.
  useEffect(() => {
    if (data && data.today !== today) void refresh()
  }, [data, today, refresh])

  const view = useMemo(() => {
    if (!data) return null
    const history = data.history.filter((l) => !gone.has(l.id))
    const todayLogs = history.filter((l) => l.date === today)
    const r = rewardsOf({ ...data, history }, today)
    const dates = new Set([...data.days.map((d) => d.date), ...data.restDays, ...data.workoutDays, ...(data.activity ?? []).map((a) => a.date)])
    for (const d of r.rested) dates.add(d)
    for (const l of history) dates.add(l.date)
    if (!r.todayCounts) dates.delete(today)
    const hist = habits(history, today)
    const card = nextCard(todayLogs, hist, localTime(now))
    return {
      eaten: totals(todayLogs),
      logs: todayLogs,
      meals: meals(todayLogs),
      rewards: r,
      streak: r.streak,
      loggedToday: r.todayCounts,
      history,
      dates,
      week: week(dates, today, r.frozen),
      card,
      hist,
      usual: usualFoods(history, card.slot, today),
      cards: usualCards(history, card.slot, today, localTime(now)),
    }
  }, [data, today, now, gone])

  // The 1 on the app picture while today does not count yet.
  const counts = view?.loggedToday
  useEffect(() => {
    if (counts !== undefined) void navigator.setAppBadge?.(counts ? 0 : 1).catch(() => {}) // only a Home Screen app has one
  }, [counts])

  // Photos his Mac found, with what he fixed on the same meal before. One that he also put in himself
  // waits for his own, then the foods on his own are left out.
  const foundAll = useMemo(() => {
    if (!keptIn) return []
    const coming: Taken[] = [...ownTimes(snaps), ...sending]
    return snaps
      .filter((s) => !s.own && s.rows?.length && !coming.some((m) => sameMeal(m, s)))
      .map((s) => {
        const mine = kept.filter((p) => ownTimes([p]).some((m) => sameMeal(m, s))).flatMap((p) => p.logs)
        const rows = besideOwn(s.rows!, (data?.history ?? []).filter((l) => mine.includes(l.id)), s)
        return { s, copy: mine.length > 0, ...sift(rows, place(s), told) }
      })
  }, [snaps, data, kept, keptIn, sending, told, gone]) // eslint-disable-line
  const found = useMemo(
    () => foundAll.filter((f) => f.eat.length && !f.ask.length && !f.wait).map((f) => ({ ...f.s, rows: remembered(f.eat, data?.history ?? []) })),
    [foundAll, data],
  )
  // A picture with nothing new on it is no question.
  useEffect(() => {
    for (const f of foundAll) {
      if (f.eat.length || f.ask.length || f.wait || settled.current.has(f.s.id)) continue
      // His own picture is there already: the copy goes.
      if (f.copy) void settle(f.s, null).then((ok) => ok && leftOut(f.s, f.out))
      else void join(f.s, f.out)
    }
  }, [foundAll]) // eslint-disable-line
  // One question per photo at a time: the same food again, or more of it?
  const asking = data
    ? [...snaps.filter((s) => s.own && s.rows?.length).map((s) => ({ s, ...sift(s.rows!, place(s), told) })), ...foundAll].flatMap((f) => (f.ask.length ? [{ s: f.s, q: f.ask[0] }] : []))
    : []
  const loadMonth = useCallback(
    async (from: string, to: string) => {
      const [logs, photos] = await Promise.all([api.logsBetween(from, to), api.snaps.kept(from, to)])
      return { logs: logs.filter((l) => !gone.has(l.id)), photos }
    },
    [api, edits, gone], // eslint-disable-line
  )
  useEffect(() => {
    setPastFailed(false)
    if (!day || day >= addDays(today, -6)) return
    let live = true
    loadMonth(day, day).then((r) => live && setPast({ day, ...r }), () => live && setPastFailed(true))
    return () => {
      live = false
    }
  }, [day, today, loadMonth])

  // One short line when the day is over: after 21:00 with dinner in, once.
  useEffect(() => {
    if (!view || now.getHours() < 21 || snaps.length || !view.logs.some((l) => mealName(l.time) === 'Dinner')) return
    const key = userKey('daydone', storedUser(localStorage))
    if (localStorage.getItem(key) === today) return
    localStorage.setItem(key, today)
    onToast(`Day done. ${fmt(view.eaten.kcal)} kcal, ${fmt(view.eaten.protein)} g protein.`)
  }, [view, now, today, snaps.length]) // eslint-disable-line

  // One tap: the rows show at once, the saves run behind them, Undo removes them again.
  // Each food is saved on its own, so one failed save never loses the others.
  async function logUsual(list: Usual[], time?: string) {
    if (!data) return
    setCapture(null)
    const stamp = Date.now()
    const day = localDate() // `today` can be a minute old
    const temps = list.map((u, i): FoodLog => ({ ...u.template, id: `temp-${stamp}-${i}`, date: day, time: time ?? localTime() }))
    const tempIds = new Set(temps.map((t) => t.id))
    setData((d) => d && { ...d, history: [...d.history, ...temps] })
    const done = await Promise.allSettled(
      list.map((u) =>
        saveOnce(
          `${day}|${u.key}`,
          (id) => data.history.some((l) => l.id === id),
          (id) => api.logAgain(u.template, day, id, time),
        ),
      ),
    )
    const rows = done.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    const lost = list.filter((_, i) => done[i].status === 'rejected')
    changed()
    setData((d) => {
      if (!d) return d
      const n = withRows({ ...d, history: d.history.filter((l) => !tempIds.has(l.id)) }, rows) // a load may have brought them already
      if (rows.length) api.writeCache(n)
      return n
    })
    if (!rows.length) return onToast('Not saved. Check your connection and tap again.')
    const g = gainOf(rewardsOf(data, today), rewardsOf({ ...data, history: [...data.history, ...rows] }, today))
    celebrate(g, false)
    const names = rows.map((r) => shortName(r.name)).join(', ')
    onToast(
      lost.length ? `Saved ${names}. Not saved: ${lost.map((u) => shortName(u.name)).join(', ')}` : `${names} logged${g.xp ? ` · +${g.xp} XP` : ''}`,
      { label: 'Undo', run: () => void undoRows(rows) },
    )
  }

  const mood: Mood = view
    ? moodOf({ counts: view.loggedToday, hour: now.getHours(), streak: view.streak, gold: view.rewards.gold, frozenYesterday: view.rewards.frozen.has(addDays(today, -1)) })
    : 'sleepy'
  // Dev only: &mood=furious shows one mood for screenshots.
  const asked = import.meta.env.DEV ? (new URLSearchParams(location.search).get('mood') as Mood | null) : null
  const face = asked && MOODS.includes(asked) ? asked : mood

  const streak = view && (
    <button className={`streak ${flameClass(view.rewards)}`} aria-label={`${view.streak} day streak. Open streak`} onClick={() => (goDay(today), setSheet({ kind: 'streak' }))}>
      <FlameIcon />
      {view.streak}
    </button>
  )
  const puller = pull > 0 && (
    <span className="pull-flame" aria-hidden="true" style={{ height: pull, '--stretch': 0.6 + pull / 70 } as React.CSSProperties}>
      <FlameIcon />
    </span>
  )
  const header = (
    <header className="header">
      <h1 className="header-title">Today</h1>
      {streak}
    </header>
  )

  if (!data || !view) {
    return (
      <>
        {header}
        <section className="card small muted">
          {error ? 'No internet, so no day yet. ' : 'Loading your day'}
          {error && (
            <button className="link-btn" onClick={() => void refresh()}>
              Try again
            </button>
          )}
        </section>
        {footer}
      </>
    )
  }

  const kcalTarget = data.targets?.kcal ?? 0
  const proteinTarget = data.targets?.protein ?? 0
  const ahead = new Set((data?.ahead ?? []).filter((r) => r.date > today).map((r) => `${r.date} ${r.time}`)).size
  const waiting = snaps.filter((s) => !s.rows?.length && !sending.some((u) => u.id === s.id))
  // The photo he taps grows into the page, where the phone can do that.
  const openLogs = (logs: FoodLog[], pic?: KeptPhoto, pick?: string) => {
    const show = () => setOpen({ rows: logs, logs, pic, pick, date: logs[0].date, time: logs[0].time })
    const img = pic && document.querySelector<HTMLElement>(`img[src="${CSS.escape(pic.photo)}"]`)
    if (!img || !document.startViewTransition || calm()) return show()
    img.style.viewTransitionName = 'meal'
    document.startViewTransition(() => {
      img.style.viewTransitionName = ''
      flushSync(show)
    })
  }
  // Also a close-up that came later and joined the meal. By id: a link gets renewed while the page is open.
  const older = day && past?.day === day ? past : null
  const photos = older ? [...kept, ...older.photos.filter((p) => !kept.some((k) => k.id === p.id))] : kept
  const picturesFor = ({ pic, logs = [] }: Open) =>
    pic ? [pic, ...photos.filter((p) => p.id !== pic.id && logs.some((l) => p.logs.includes(l.id)))].flatMap((p) => [p.photo, ...(p.more ?? [])]).filter(Boolean) : []
  // The day on the page: today, or the one he tapped. Null while an old one loads.
  const logs = !day ? view.logs : day >= addDays(today, -HISTORY_DAYS) ? view.history.filter((l) => l.date === day) : (older?.logs.filter((l) => !gone.has(l.id)) ?? null)
  const eaten = totals(logs ?? [])
  const blank = !!day && !logs?.length // nothing logged is not "2,000 kcal left"
  const over = kcalTarget > 0 && eaten.kcal > kcalTarget
  const proteinDone = proteinTarget > 0 && eaten.protein >= proteinTarget
  // The last seven days, or the week around an older one.
  const end = day && day < addDays(today, -6) ? addDays(day, 3) : today
  const strip = Array.from({ length: 7 }, (_, i) => addDays(end, i - 6))
  const nextMeal = view.hist.find((h) => h.id === view.cards.slot)

  const sunday = new Date(`${today}T12:00`).getDay() === 0
  const lastDay = today.endsWith('-12-31') // the year story, that one day only
  const pages = (
    <>
      {recap === 'first' && <FirstOpen onClose={closeRecap} />}
      {recap === 'week' && <WeekPage today={today} history={view.history} photos={kept} workoutDays={data.workoutDays} onClose={closeRecap} />}
      {recap === 'year' && <YearStory today={today} history={view.history} photos={kept} workoutDays={data.workoutDays} best={view.rewards.best} load={loadMonth} onClose={closeRecap} />}
      {checking && found.length > 0 && !open && (
        <CheckMeals snaps={found} today={today} onAnswer={answer} onChange={(s) => setOpen({ rows: s.rows!, snap: s, pic: s, date: s.date, time: s.time })} onClose={() => setChecking(false)} />
      )}
      {open && (
        <MealView
          title={`${mealName(open.time)}, ${open.date === today ? '' : `${dayName(open.date)}, `}${open.time}`}
          photos={picturesFor(open)}
          rows={open.rows}
          pick={open.pick}
          draft={!!open.snap}
          history={data.history}
          onSave={(items, removed) => saveOpen(open, items, removed)}
          onDelete={open.logs && (() => dropMeal(open.logs!, open.pic))}
          onClose={() => setOpen(null)}
        />
      )}
      {held && (
        <div className="sheet-backdrop" onClick={() => setHeld(null)}>
          <section className="sheet" role="dialog" aria-label="Meal" onClick={(e) => e.stopPropagation()}>
            <span className="sheet-grip" />
            <h2 className="card-title">
              {mealName(held.logs[0].time)}, {held.logs[0].time}
            </h2>
            <button className="btn btn-out sheet-btn" onClick={() => (setHeld(null), openLogs(held.logs, held.pic))}>
              Change
            </button>
            <button className="btn btn-out sheet-btn" onClick={() => (setHeld(null), void copyMeal(held.logs))}>
              Copy to today
            </button>
            <HoldButton onDone={() => (setHeld(null), dropMeal(held.logs, held.pic))}>Delete</HoldButton>
          </section>
        </div>
      )}
    </>
  )

  if (month && !day)
    return (
      <>
        <Month
          start={month}
          today={today}
          history={view.history}
          kcalTarget={kcalTarget}
          from={startsOn(storedUser(localStorage))}
          load={loadMonth}
          onDay={(d, got) => {
            setMonth(d.slice(0, 7))
            setPast(got && { day: d, logs: got.logs.filter((l) => l.date === d), photos: got.photos })
            goDay(d)
          }}
          onClose={() => setMonth(null)}
        />
        {pages}
      </>
    )

  return (
    <>
      {puller}
      <header className="big">
        {day && (
          <>
            <button className="icon-btn" data-back aria-label="Back" onClick={() => setDay(null)}>
              <ChevronRightIcon className="flip" />
            </button>
            <p className="big-day-name card-title">{day >= addDays(today, -6) ? dayName(day) : new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</p>
          </>
        )}
        {streak}
        <h1>
          <span className="big-number">
            <Count value={kcalTarget > 0 && !blank ? Math.abs(kcalTarget - eaten.kcal) : eaten.kcal} />
          </span>
          <span className="big-label">{kcalTarget > 0 && !blank ? (over ? 'kcal over' : 'kcal left') : 'kcal eaten'}</span>
        </h1>
        {kcalTarget > 0 && (
          <button className="link-btn goal-btn" aria-label={`of ${fmt(kcalTarget)} kcal. Change your calorie goal`} onClick={() => setGoal(kcalTarget)}>
            of {fmt(kcalTarget)}
          </button>
        )}
        {over && <p className="small muted">{headline('over', day ?? today)}</p>}
      </header>
      <dl className="stats" aria-label={day ? dayName(day) : 'Today'}>
        <div>
          <dt>eaten</dt>
          <dd>{fmt(eaten.kcal)}</dd>
        </div>
        <div>
          <dt>protein</dt>
          <dd>{fmt(eaten.protein)} g</dd>
        </div>
        {proteinTarget > 0 && (
          <div>
            <dt>{proteinDone ? 'goal reached' : 'protein to go'}</dt>
            <dd>{proteinDone ? <CheckIcon className="tick" /> : `${fmt(proteinTarget - eaten.protein)} g`}</dd>
          </div>
        )}
      </dl>

      {unsaved > 0 && (
        <p className="small muted offline-note" role="status">
          {unsaved} {unsaved === 1 ? 'change waits' : 'changes wait'} on this phone.{' '}
          {!refusedOn
            ? `${unsaved === 1 ? 'It sends itself' : 'They send themselves'} when you have internet.`
            : refusedAt === '-'
              ? 'The server does not take it.'
              : `The server does not take ${mealName(refusedAt)}, ${refusedOn === today ? '' : `${dayName(refusedOn)}, `}${refusedAt}. Open it to correct or delete it.`}
        </p>
      )}
      {error && <p className="small muted offline-note">No internet. This is your last saved day.{' '}
        <button className="link-btn" onClick={() => void refresh()}>
          Try again
        </button>
      </p>}

      <nav className="strip" aria-label="Seven days">
        {strip.map((d) => (
          <button key={d} aria-current={d === (day ?? today) ? 'date' : undefined} aria-label={dayName(d)} onClick={() => goDay(d)}>
            {dayName(d)[0]}
            <b>{Number(d.slice(8))}</b>
            <i className={view.dates.has(d) ? 'on' : view.rewards.frozen.has(d) ? 'ice' : undefined} />
          </button>
        ))}
      </nav>

      {!day && (sending.length > 0 || waiting.length > 0 || found.length > 0 || asking.length > 0 || left.length > 0) && (
        <section className="news" aria-label="New photos">
          {sending.map((s) => (
            <div key={s.photo} className="news-row" role="status">
              {s.failed ? (
                <img src={s.photo} alt="" />
              ) : (
                <span className="scan">
                  <img src={s.photo} alt="" />
                </span>
              )}
              <div>
                <h2 className="card-title">
                  {mealName(s.time)}, {s.date === today ? '' : `${dayName(s.date)}, `}
                  {s.time}
                </h2>
                <p className="muted">
                  {s.failed ? 'Not sent yet. It sends itself when you have internet.' : 'Sending your photo.'}
                  {!s.stored && ' Keep the app open.'}
                </p>
                {s.others.length > 0 && <Pictures photos={s.others} />}
                {s.failed && (
                  <div className="row">
                    <button className="link-btn" onClick={() => void api.photos.retry(s.id)}>
                      Try again
                    </button>
                    <button className="link-btn" onClick={() => unsend(s)}>
                      Remove
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {waiting.map((s) => (
            <div key={s.id} className="news-row">
              {s.photo && (
                <span className={s.rows ? undefined : 'scan'}>
                  <img src={s.photo} alt="" />
                </span>
              )}
              <div>
                <h2 className="card-title">{s.rows ? headline('nofood', s.id) : `${mealName(s.time)}, ${s.date === today ? '' : `${dayName(s.date)}, `}${s.time}`}</h2>
                {!!s.more?.length && <Pictures photos={s.more} />}
                {s.rows ? (
                  <div className="row">
                    {/* The camera gives the time of now, so not for a meal of another day. */}
                    {s.date === today && (
                      <button className="link-btn" onClick={() => (void answer(s, false), onCamera())}>
                        Try again
                      </button>
                    )}
                    <button className="link-btn" onClick={() => setCapture({ mode: 'plate', snap: s })}>
                      Type it
                    </button>
                    <button className="link-btn" onClick={() => void answer(s, false)}>
                      Remove
                    </button>
                  </div>
                ) : now.getTime() - s.since < 5 * 60_000 ? (
                  <p className="muted">Working out the weights. You can close the app.</p>
                ) : (
                  <>
                    <p className="muted">Your Mac works out the weights when it is on.</p>
                    <div className="row">
                      <button className="link-btn" onClick={() => setCapture({ mode: 'plate', snap: s })}>
                        Type it
                      </button>
                      <button className="link-btn" onClick={() => void answer(s, false)}>
                        Remove
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
          {asking.map(({ s, q }) => {
            const { id, name, time } = q.double
            const before = id && (kept.find((p) => p.logs.includes(id)) ?? snaps.find((x) => x.rows?.some((r) => r.id === id)))?.photo
            const [mine, old] = [shortName(q.row.name), shortName(name)]
            const say = (same: boolean) => {
              setTold((t) => Object.fromEntries([...Object.entries(t), [keyOf(q), same]].slice(-200)))
              learn(q, same)
            }
            return (
              <div key={keyOf(q)} className="news-row ask-row">
                {before && <img src={before} alt={`Your photo of ${time}`} />}
                {s.photo && <img src={s.photo} alt={`Your photo of ${s.time}`} />}
                <div>
                  <h2 className="card-title">{!id ? `${mine}: one or two?` : mine === old ? `${mine}: the same as at ${time}?` : `${mine}: is it the ${old.toLowerCase()} from ${time}?`}</h2>
                  {!id && <p className="muted">It is on more than one picture.</p>}
                  {!!s.more?.length && <Pictures photos={s.more} />}
                  <div className="row">
                    <button className="link-btn" onClick={() => say(true)}>
                      {id ? 'Same one' : 'One'}
                    </button>
                    <button className="link-btn" onClick={() => say(false)}>
                      {id ? 'New one' : 'Two'}
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
          {left.map((l) => {
            const names = l.out.length > 2 ? `${l.out.length} foods` : l.out.map((o) => shortName(o.row.name)).join(' and ')
            const pic = kept.find((p) => p.logs.includes(l.out[0].double.id))?.photo
            return (
              <div key={l.id} className="news-row ask-row">
                {pic && <img src={pic} alt={`Your photo of ${l.out[0].double.time}`} />}
                <div>
                  <h2 className="card-title">{`${names}: already logged at ${l.out[0].double.time}`}</h2>
                  <p className="muted">Not counted again.</p>
                  <div className="row">
                    <button className="link-btn" onClick={() => setLeft((all) => all.filter((x) => x.id !== l.id))}>
                      OK
                    </button>
                    <button className="link-btn" onClick={() => void addLeft(l)}>
                      {l.out.length > 1 ? 'Add them' : 'Add it'}
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
          {found.length > 0 && (
            <button className="news-row" onClick={() => {
              yeses.current = points.current = 0
              setChecking(true)
            }}>
              {found[0].photo && <img src={found[0].photo} alt="" />}
              <div>
                <h2 className="card-title">{found.length === 1 ? '1 meal to check' : `${found.length} meals to check`}</h2>
                <p className="muted">From your photos. Swipe yes or no.</p>
              </div>
              <span className="btn">Check</span>
            </button>
          )}
        </section>
      )}

      {!day && (sunday || lastDay) && (
        <button className="news-row recap-row" onClick={() => setRecap(lastDay ? 'year' : 'week')}>
          <MoodPic mood="proud" size={56} />
          <b className="card-title">{lastDay ? 'Your year in food' : 'Your week'}</b>
          <ChevronRightIcon />
        </button>
      )}
      {!day && view.logs.length > 0 && <AskAlerts />}

      {!day && view.cards.foods.length > 0 && (
        <UsualCards key={`${today}-${view.cards.slot}`} title={nextMeal ? `Usual at ${nextMeal.label.toLowerCase()}` : 'Your usual foods'} around={nextMeal?.usual} foods={view.cards.foods} onLog={(u) => void logUsual([u])} />
      )}

      <div>
        {day && !logs && (
          <p className="muted">
            {pastFailed ? 'Could not load this day. Check your connection. ' : 'Loading'}
            {pastFailed && (
              <button className="link-btn" onClick={() => setEdits((n) => n + 1)}>
                Try again
              </button>
            )}
          </p>
        )}
        {day && logs && !logs.length && (
          <div className="empty-day">
            <MoodPic mood="off" size={170} />
            <h2 className="card-title">{headline('empty', day)}</h2>
          </div>
        )}
        {!day && !view.logs.length && !sending.length && !waiting.length && (
          <div className="empty-day">
            <MoodPic mood={face} size={170} />
            <h2 className="card-title">{view.loggedToday ? headline('empty', today) : pickLine(MOOD_LINES[face], today + face)}</h2>
            <button className="btn" onClick={onCamera}>
              <CameraIcon />
              Take a photo
            </button>
          </div>
        )}
        {!day && ahead > 0 && (
          <p className="muted">
            {ahead === 1 ? '1 meal is' : `${ahead} meals are`} saved for a day that has not started here yet.
          </p>
        )}
        <MealList logs={logs ?? []} photos={photos} onMeal={openLogs} onHold={(logs, pic) => setHeld({ logs, pic })} />
        <button className="list-row way-in" onClick={() => library.current?.click()}>
          <PictureIcon />
          <b className="list-main">Add pictures from your photos</b>
        </button>
        <FileInput ref={library} onFiles={(files) => void insert(files)} />
        <button className="list-row way-in" onClick={() => (setMonth((day ?? today).slice(0, 7)), setDay(null))}>
          <CalendarIcon />
          <b className="list-main">Other days</b>
        </button>
        {/* It saves at the time of now, so not on another day. */}
        {!day && (
          <button className="list-row way-in" onClick={() => setCapture({ mode: 'plate' })}>
            <TypeIcon />
            <b className="list-main">Log without a photo</b>
          </button>
        )}
      </div>

      {pages}

      {goal !== null && (
        <div className="sheet-backdrop" onClick={() => setGoal(null)}>
          <section className="sheet" role="dialog" aria-modal="true" aria-label="Calorie goal" onClick={(e) => e.stopPropagation()}>
            <span className="sheet-grip" />
            <h2 className="card-title">Calories a day</h2>
            <Wheel label="Calories a day" values={GOALS} value={goal} show={(n) => `${fmt(n)} kcal`} onChange={setGoal} />
            <button className="btn sheet-btn" disabled={!!goalSaving} onClick={() => void saveGoal(goal)}>
              <SaveLabel saving={goalSaving}>Save</SaveLabel>
            </button>
          </section>
        </div>
      )}

      {adding[0] && (
        <AddPicture
          key={adding[0].id}
          meal={adding[0]}
          today={today}
          day={adding[0].at.date === today ? '' : dayName(adding[0].at.date)}
          more={adding.length - 1}
          onSend={(...sent) => addMeal(adding[0].id, ...sent)}
          onClose={() => (api.photos.forget(adding[0].id), setAdding((l) => l.slice(1)))}
          onPics={(files) => holdMeal({ ...adding[0], files })}
          onBad={() => onToast('This picture does not open. Pick another one.')}
        />
      )}

      {sheet?.kind === 'logged' && (() => {
        const rows = sheet.rows
        const label = mealName(rows[0]?.time ?? localTime())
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
      {sheet?.kind === 'milestone' && <BigDay days={sheet.days} photos={kept.map((p) => p.photo)} freezeEarned={sheet.freezeEarned} onDone={closeSheet} />}
      {sheet?.kind === 'day' && <DayMoment streak={sheet.streak} gold={sheet.gold} saved={sheet.saved} onDone={closeSheet} />}
      {sheet?.kind === 'streak' && !day && !open && (
        <StreakPage
          rewards={view.rewards}
          mood={face}
          today={today}
          week={view.week}
          dates={view.dates}
          history={view.history}
          photos={kept}
          canRest={!view.loggedToday}
          onRest={restToday}
          onDay={goDay}
          onClose={() => setSheet(null)}
          onToast={onToast}
          settings={footer}
        />
      )}

      {capture && (
        <Suspense fallback={<div className="capture-wait" />}>
        <Capture
          mode={capture.mode}
          backdrop={kept[0]?.photo}
          onSnap={snap}
          snap={capture.snap}
          history={data.history}
          usual={view.usual}
          onUsual={(u) => void logUsual([u])}
          saveRows={
            capture.snap
              ? async (items) => {
                  const rows = await settle(capture.snap!, items.map((i) => toRow(i, capture.snap!.date, capture.snap!.time)), true, true)
                  if (rows === false) throw new Error('not saved')
                  return rows ?? []
                }
              : api.saveMeal
          }
          onClose={() => setCapture(null)}
          onLogged={capture.snap ? (rows) => (setCapture(null), rows.length && onToast(`Logged${xp()}`)) : logged}
        />
        </Suspense>
      )}
    </>
  )
}
