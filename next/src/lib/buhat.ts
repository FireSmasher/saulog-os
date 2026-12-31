// Buhat (phase 5): pure logic. The guide, which session is next, the pre-filled next set,
// true bests, and which muscles worked. Tested by `npm test`.
import { addDays } from './day.ts'

// `at`: when the set was logged, ISO with his UTC offset (Edwin, 1 Dec 2026: "workout times
// should always be noted every tap i put in as a set"). Older sets have none; none is invented.
export type WSet = { weight: number; reps: number; at?: string; id?: string } // id: made on the phone, old sets have none

// Now as ISO with the local offset, e.g. 2026-12-01T18:02:11+01:00.
export function isoLocal(d = new Date()): string {
  const p = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0')
  const off = -d.getTimezoneOffset()
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${off >= 0 ? '+' : '-'}${p(off / 60)}:${p(off % 60)}`
}

// HH:MM from a set's own stamp (the time he typed it in, in his zone then), '' when none.
export const setClock = (s: WSet) => (s.at && /T(\d{2}:\d{2})/.test(s.at) ? s.at.match(/T(\d{2}:\d{2})/)![1] : '')

// Seconds between consecutive stamped sets (rest gaps); null where either side has no time.
export function restGaps(sets: WSet[]): (number | null)[] {
  return sets.slice(1).map((s, i) => {
    const a = sets[i].at ? Date.parse(sets[i].at!) : NaN
    const b = s.at ? Date.parse(s.at) : NaN
    return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 1000) : null
  })
}
export type WorkoutRow = { id: string; date: string; time: string; split: string; exercise: string; sets: WSet[] }

export type SplitName = 'Full Body' | 'Upper' | 'Lower' | 'Push' | 'Pull' | 'Legs'
export type GuideItem = { ex: string; alt?: string[]; sets: string; cue: string; rest?: number } // rest in seconds; 0 = go straight to the next exercise and back

// Assisted machines: weight is typed as minus kg (the help), e.g. -20 kg. Less help = stronger.
export const isAssisted = (name: string) => /assist/i.test(name)
// Held for time: `reps` are seconds. Bodyweight: starts at 0 kg.
export const isTimed = (name: string) => /plank|hold/i.test(name)
export const isBodyweight = (name: string) => isTimed(name) || /^pull[- ]?up/i.test(name)

// Full Body, Upper, Lower: the January 2027 workouts (Edwin, 26 Dec 2026), from Nippard's
// LIFTS.json. Names stay the ones in his history, so his last weights and bests carry on.
// buhat.test.ts fails when sets, rest or cues differ from lifts.json.
export const PLAN_START = '2027-01-05'
// Lifts and easy runs of January (Nippard's JANUARY 2027 PLAN, section 2). Every other day up to
// the last one is a rest day of the plan and counts for the streak by itself.
const PLAN_DAYS = [5, 8, 9, 10, 11, 15, 17, 19, 22, 23, 24, 26, 31].map((d) => `2027-01-${String(d).padStart(2, '0')}`)
// The plan is one person's, so its rest days count for that account only. The repo is public:
// a fingerprint of the account id, not the id.
const PLAN_OWNER = 1361713682
export const fingerprint = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
export const hasPlan = (uid: string) => fingerprint(uid) === PLAN_OWNER
// A fresh start (Edwin, 1 Jan 2027): his streak, points, past workouts, food calendar and weight
// chart begin here. Nothing is deleted, and his old sets still say what to lift.
export const FRESH_START = '2027-01-01'
export const startsOn = (uid: string) => (hasPlan(uid) ? FRESH_START : '')
export const plannedRest = (date: string) => date > PLAN_START && date < PLAN_DAYS.at(-1)! && !PLAN_DAYS.includes(date)
export const GUIDE: Record<SplitName, GuideItem[]> = {
  'Full Body': [
    { ex: 'Pull-Up', sets: '2 x 1', rest: 90, cue: '8 Jan 2 x 1, 15 Jan 3 x 1, then 3 x 2. First, when fresh. Not clean? Stop' },
    { ex: 'Assisted Pull-Up', alt: ['Assisted Pull Up', 'Assisted Pullup'], sets: '2 x 6-8', rest: 120, cue: 'Help: 32 kg, then 27, 27, 23 on 31 Jan' },
    { ex: 'Low-Incline DB Press', alt: ['DB Bench Press'], sets: '3 x 8-10', rest: 120, cue: '30 degrees. Week 1: 15 kg each hand, then 17.5, then 20' },
    { ex: 'Leg Press', sets: '2 x 10', rest: 120, cue: 'Week 1: 100 kg, then 115, then 130' },
    { ex: 'Seated Leg Curl', sets: '2 x 12', rest: 90, cue: 'Week 1: 32 kg, then 39, then 45' },
    { ex: 'Cable Fly', sets: '2 x 12', rest: 0, cue: 'Week 1: 7 kg, then 9, then 11' },
    { ex: 'Single-Arm Cable Lateral Raise', sets: '2 x 12 /side', rest: 60, cue: 'Week 1: 3.5 kg, then 4.5' },
  ],
  Upper: [
    { ex: 'Barbell Bench Press', sets: '3 x 8', rest: 150, cue: 'Safety bars on. Any back pain: stop. Week 1: 40 kg, then 45, then 50' },
    { ex: 'Seated Cable Row', alt: ['Seated Pulley'], sets: '3 x 10', rest: 120, cue: 'Week 1: 39 kg, then 45' },
    { ex: 'Single-Arm Cable Lateral Raise', sets: '2 x 12 /side', rest: 60, cue: 'Week 1: 3.5 kg, then 4.5' },
    { ex: 'Overhead Cable Tricep Extension', alt: ['Tricep Extension'], sets: '2 x 10-12', rest: 0, cue: 'Week 1: 13.5 kg, then 16, then 18' },
    { ex: 'Cable Curl', alt: ['Cable curls'], sets: '2 x 10-12', rest: 60, cue: 'Week 1: 5 kg, then 6.8' },
  ],
  Lower: [
    { ex: 'Leg Press', sets: '3 x 10', rest: 120, cue: 'Week 1: 100 kg, then 115, then 130. No knee pain' },
    { ex: 'Leg Extension', sets: '3 x 12', rest: 0, cue: 'Lean the seat back. Week 1: 25 kg, then 32' },
    { ex: 'Seated Leg Curl', sets: '3 x 12', rest: 90, cue: 'Week 1: 32 kg, then 39, then 45' },
    { ex: 'Standing Calf Raise', sets: '3 x 15', rest: 0, cue: 'Week 1: 60 kg, then 75, then 90' },
    { ex: 'Plank', sets: '2 x 30-45 sec', rest: 60, cue: 'Straight line, keep breathing' },
  ],
  // Push and Pull (Edwin, 1 Dec 2026): picked by hand, outside the Full Body / Upper / Lower
  // rotation. Exercises from his own PPL logs (CURRENT BLOCK.md, 10 Oct table), sized to the
  // 45-minute cap. Never barbell bench, pec deck or hack squat here.
  Push: [
    { ex: 'Low-Incline DB Press', alt: ['DB Bench Press'], sets: '3 x 8-10', cue: 'Bench at 30 degrees' },
    { ex: 'Seated DB Overhead Press', sets: '2 x 8-10', cue: '' },
    { ex: 'Cable Fly', sets: '2 x 12-15', cue: 'Pair A: fly, then the lateral raise, rest 60-90 s' },
    { ex: 'Single-Arm Cable Lateral Raise', sets: '2 x 12-15 /side', cue: 'Pair B with the fly, stay strict' },
    { ex: 'Overhead Cable Tricep Extension', alt: ['Tricep Extension'], sets: '2 x 10-12', cue: '' },
  ],
  Pull: [
    { ex: 'Assisted Pull-Up', alt: ['Assisted Pull Up', 'Assisted Pullup'], sets: '3 x 6-10', cue: 'Type the help as minus kg, e.g. -20' },
    { ex: 'One-Arm Lat Pulldown', alt: ['One-Arm Lat Pulldown Machine'], sets: '2 x 10-12 /side', cue: '' },
    { ex: 'Seated Cable Row', alt: ['Seated Pulley'], sets: '3 x 10-12', cue: '' },
    { ex: 'Face Pulls', alt: ['Face Pull'], sets: '2 x 15', cue: '' },
    { ex: 'Cable Curl', alt: ['Cable curls'], sets: '2 x 10-12', cue: '' },
  ],
  // Legs (Edwin, 1 Jan 2027), from Nippard's LIFTS.json.
  Legs: [
    { ex: 'Leg Press', sets: '3 x 8-10', rest: 120, cue: 'Stop at any knee pain. No hack squat' },
    { ex: 'DB Romanian Deadlift', sets: '2 x 10-12', rest: 120, cue: 'Start 12 kg each hand. Flat back' },
    { ex: 'Leg Extension', sets: '2 x 12-15', rest: 0, cue: 'Lean the seat back' },
    { ex: 'Seated Leg Curl', sets: '2 x 12-15', rest: 90, cue: 'Slow on the way back' },
    { ex: 'Standing Calf Raise', sets: '3 x 15-20', rest: 60, cue: 'Pause at the bottom' },
  ],
}
// Every template item once, for exercises he adds to a day by name.
export const GUIDE_ALL: GuideItem[] = Object.values(GUIDE).flat().filter((it, i, all) => all.findIndex((x) => x.ex === it.ex) === i)
// The rotation he runs in order. Push, Pull and Legs sit outside it.
export const ORDER: SplitName[] = ['Full Body', 'Upper', 'Lower']
export const SPLITS: SplitName[] = ['Full Body', 'Upper', 'Lower', 'Push', 'Pull', 'Legs']

// Machine taken: what does the same job. The first ones need the least setting up.
const SIMILAR: Record<string, string[]> = {
  'Assisted Pull-Up': ['Lat Pulldown', 'One-Arm Lat Pulldown'],
  'Barbell Bench Press': ['Machine Chest Press', 'Push-Up'],
  'Cable Curl': ['DB Curl', 'Machine Preacher Curl'],
  'Cable Fly': ['Pec Deck', 'DB Fly'],
  'DB Romanian Deadlift': ['Lying Leg Curl', 'Seated Leg Curl'],
  'Face Pulls': ['Reverse Pec Deck', 'DB Rear Delt Fly'],
  'Leg Extension': ['Goblet Squat', 'DB Split Squat'],
  'Leg Press': ['Hack Squat', 'Goblet Squat'],
  'Low-Incline DB Press': ['Incline Chest Press Machine', 'Smith Incline Bench Press'],
  'One-Arm Lat Pulldown': ['Lat Pulldown', 'Assisted Pull-Up'],
  'Overhead Cable Tricep Extension': ['DB Overhead Tricep Extension', 'Cable Pushdown'],
  Plank: ['Side Plank'],
  'Pull-Up': ['Lat Pulldown', 'Assisted Pull-Up'],
  'Seated Cable Row': ['Machine Row', 'One-Arm DB Row'],
  'Seated DB Overhead Press': ['Machine Shoulder Press', 'Smith Overhead Press'],
  'Single-Arm Cable Lateral Raise': ['DB Lateral Raise', 'Machine Lateral Raise'],
  'Standing Calf Raise': ['Seated Calf Raise', 'Leg Press Calf Raise'],
  'Seated Leg Curl': ['Lying Leg Curl', 'DB Romanian Deadlift'],
}

// The next stand-in for an exercise; after the last one the original comes back.
export function similarTo(original: string, now: string, inPlan: string[]): string | null {
  const list = [original, ...(SIMILAR[original] ?? [])].filter((n) => n === now || n === original || !inPlan.includes(n))
  return list.length > 1 ? list[(list.indexOf(now) + 1) % list.length] : null
}

// A workout he just writes: one exercise a line, "Bench press 3x10 60kg". No kilos means none.
export function readWorkout(text: string): { done: { exercise: string; sets: WSet[] }[]; missed: string[] } {
  const done: { exercise: string; sets: WSet[] }[] = []
  const missed: string[] = []
  for (const line of text.split(/\n|;/).map((l) => l.trim()).filter(Boolean)) {
    const plan = line.match(/(\d{1,2})\s*(?:x|×|sets? of)\s*(\d{1,3})/i)
    const rest = plan ? line.replace(plan[0], ' ') : line
    const kg = rest.match(/(-?\d+(?:[.,]\d+)?)\s*(?:kg|kilos?)/i) ?? rest.match(/(?:@|at)?\s*(-?\d+(?:[.,]\d+)?)\s*$/i)
    const exercise = (kg ? rest.replace(kg[0], ' ') : rest).replace(/\breps?\b|\b(at|with)\s*$|[@,:]/gi, ' ').replace(/\s+/g, ' ').replace(/\s(at|with)$/i, '').trim()
    const n = Number(plan?.[1])
    const reps = Number(plan?.[2])
    if (!plan || !exercise || !n || !reps || n > 20) missed.push(line)
    else done.push({ exercise: exercise[0].toUpperCase() + exercise.slice(1), sets: Array.from({ length: n }, () => ({ weight: kg ? Number(kg[1].replace(',', '.')) : 0, reps })) })
  }
  return { done, missed }
}

// How strong he was on this exercise, one number a day, oldest first.
export function climb(rows: WorkoutRow[], item: GuideItem): number[] {
  const best = new Map<string, number>()
  for (const r of rows) if (r.sets.length && sameExercise(item, r.exercise)) best.set(r.date, Math.max(best.get(r.date) ?? -Infinity, ...r.sets.map(e1rm)))
  return [...best].sort(([a], [b]) => a.localeCompare(b)).slice(-12).map(([, v]) => v)
}

export type Target = { sets: number; lo: number; hi: number; perSide: boolean }

export function parseTarget(s: string): Target {
  const m = s.match(/(\d+)\s*x\s*(\d+)(?:\s*-\s*(\d+))?/)
  const sets = m ? Number(m[1]) : 3
  const lo = m ? Number(m[2]) : 8
  const hi = m && m[3] ? Number(m[3]) : lo
  return { sets, lo, hi, perSide: /side/.test(s) }
}

// Push-ups he does any time of the day. Their own split, so ten of them are never taken for a
// gym workout: the Full Body, Upper, Lower order goes on as if they were not there.
export const PUSHUPS = 'Push-ups'
export const isPushUp = (name: string) => /^push[- ]?ups?$/.test(key(name))
export function pushUps(rows: WorkoutRow[], today: string): { row: WorkoutRow | null; done: { row: WorkoutRow; index: number; set: WSet }[]; week: number; last: number } {
  const mine = rows.filter((r) => isPushUp(r.exercise)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const todays = mine.filter((r) => r.date === today)
  // Ones done inside a workout count too, but the card saves only to its own row.
  const row = todays.filter((r) => r.split === PUSHUPS).at(-1) ?? null
  const done = todays.flatMap((r) => r.sets.map((set, index) => ({ row: r, index, set }))).sort((a, b) => (Date.parse(a.set.at ?? '') || 0) - (Date.parse(b.set.at ?? '') || 0))
  const from = addDays(today, -6)
  const week = mine.filter((r) => r.date >= from && r.date <= today).reduce((t, r) => t + r.sets.reduce((n, s) => n + s.reps, 0), 0)
  return { row, done, week, last: mine.at(-1)?.sets.at(-1)?.reps ?? 10 }
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function sameExercise(item: GuideItem, name: string): boolean {
  const k = key(name)
  return [item.ex, ...(item.alt ?? [])].some((n) => key(n) === k)
}

// Run the sessions in order and resume where he left off; never pick by preference.
// Today already started: stay on that session. Otherwise the one after the last done.
export function todaySplit(rows: WorkoutRow[], today: string): SplitName {
  const todays = rows.filter((r) => r.date === today && SPLITS.includes(r.split as SplitName))
  if (todays.length) return todays[todays.length - 1].split as SplitName
  return rotationNext(rows, today)
}

// The next session in the Full Body, Upper, Lower rotation after the last one done before today.
export function rotationNext(rows: WorkoutRow[], today: string, includeToday = false): SplitName {
  const past = rows
    .filter((r) => (includeToday ? r.date <= today : r.date < today) && ORDER.includes(r.split as SplitName))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const last = past[past.length - 1]
  if (!last) return 'Full Body'
  return ORDER[(ORDER.indexOf(last.split as SplitName) + 1) % ORDER.length]
}

// Estimated strength. Assisted sets (minus kg) score so that less help and more reps both
// count as stronger: -20 kg x 10 beats -20 kg x 8, and -15 kg beats -20 kg.
export const e1rm = (s: WSet) => (s.weight >= 0 ? s.weight * (1 + s.reps / 30) : s.weight / (1 + s.reps / 30))

const load = (s: WSet) => (s.weight ? `${fmtKg(s.weight)} × ` : '')
const unit = (s: WSet, name: string) => (isTimed(name) ? ' sec' : s.weight ? '' : s.reps === 1 ? ' rep' : ' reps')
export const setLabel = (s: WSet, name: string) => `${load(s)}${s.reps}${unit(s, name)}`

export function setsLabel(sets: WSet[], name = ''): string {
  if (!sets.length) return ''
  const last = sets[sets.length - 1]
  const w = sets.every((s) => s.weight === last.weight)
  const txt = w ? `${load(last)}${sets.map((s) => s.reps).join(', ')}${unit(last, name)}` : sets.map((s) => setLabel(s, name)).join(', ')
  return sets.some((s) => s.weight < 0) ? `${txt} (assisted)` : txt
}

export const fmtKg = (w: number) => `${Number.isInteger(w) ? w : Math.round(w * 10) / 10} kg`

// One workout day for the history list: the session name(s) and every exercise in log order.
export type DayLog = { date: string; splits: string[]; rows: WorkoutRow[]; sets: number }
export function workoutDays(rows: WorkoutRow[]): DayLog[] {
  const by = new Map<string, WorkoutRow[]>()
  for (const r of rows) if (r.sets.length) by.set(r.date, [...(by.get(r.date) ?? []), r])
  return [...by.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, rs]) => {
      const sorted = [...rs].sort((a, b) => a.time.localeCompare(b.time))
      return { date, splits: [...new Set(sorted.map((r) => r.split).filter((x) => x && x !== 'null'))], rows: sorted, sets: sorted.reduce((t, r) => t + r.sets.length, 0) }
    })
}

// Workout clock: active time excludes paused time. All times in ms since epoch.
export type Clock = { date: string; start: number; paused: number; pauseAt: number | null; end: number | null }
export function clockActive(c: Clock, now: number): number {
  const stop = c.end ?? now
  const pausing = c.pauseAt !== null ? stop - c.pauseAt : 0
  return Math.max(0, stop - c.start - c.paused - pausing)
}
export function clockPaused(c: Clock, now: number): number {
  return c.paused + (c.pauseAt !== null ? (c.end ?? now) - c.pauseAt : 0)
}

export type ExerciseState = {
  item: GuideItem
  target: Target
  row: WorkoutRow | null // today's row for this exercise
  done: WSet[]
  last: WSet[] // the last session's sets before today
  complete: boolean
  next: WSet | null // pre-filled next set (null when complete)
  nudge: string // why the pre-fill is what it is, in plain words
}

// Double progression: when every set last time reached the top of the range, add
// weight and go back to the bottom of the range. Otherwise repeat last time's set.
export function exerciseState(item: GuideItem, rows: WorkoutRow[], today: string, split?: string): ExerciseState {
  const target = parseTarget(item.sets)
  const mine = rows.filter((r) => sameExercise(item, r.exercise))
  const row = mine.filter((r) => r.date === today).sort((a, b) => a.time.localeCompare(b.time)).at(-1) ?? null
  const done = row?.sets ?? []
  // Same session type first (Leg Press is 8-10 on Full Body days, 10-12 on Lower days).
  const past = mine.filter((r) => r.date < today && r.sets.length).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const lastRow = (split ? past.filter((r) => r.split === split).at(-1) : undefined) ?? past.at(-1)
  const last = lastRow?.sets ?? []
  const complete = done.length >= target.sets
  const cueKg = Number(item.cue.match(/(\d+(?:\.\d+)?)\s*kg/)?.[1] ?? 0)
  // After the winter break the plan starts lighter than his last sets of December.
  const restart = cueKg > 0 && today >= PLAN_START && !!lastRow && lastRow.date < PLAN_START
  let next: WSet | null = null
  let nudge = ''
  if (!complete) {
    const i = done.length
    if (done.length) {
      next = { ...done[done.length - 1] }
      nudge = 'Same as your last set'
    } else if (last.length && !restart) {
      const allTop = last.length >= target.sets && last.slice(0, target.sets).every((s) => s.reps >= target.hi)
      if (allTop && last[0].weight !== 0) {
        const step = Math.abs(last[0].weight) >= 40 ? 5 : 2.5
        // Assisted: less help, never past zero.
        next = { weight: last[0].weight < 0 ? Math.min(0, last[0].weight + step) : last[0].weight + step, reps: target.lo }
        nudge = last[0].weight < 0 ? `${step} kg less help: you hit ${target.hi} on every set last time` : `Up ${step} kg: you hit ${target.hi} on every set last time`
      } else {
        next = { ...(last[i] ?? last[last.length - 1]) }
        nudge = 'Same as last time. Beat it by one rep if you can'
      }
    } else {
      const assisted = isAssisted(item.ex)
      next = { weight: assisted ? -(cueKg || 20) : cueKg || (isBodyweight(item.ex) ? 0 : 20), reps: target.lo }
      nudge = cueKg ? 'Weight from the plan' : assisted ? 'First time: set the help as minus kg' : next.weight ? 'First time: pick a weight you can do cleanly' : 'No weight needed'
    }
  }
  return { item, target, row, done, last, complete, next, nudge }
}

// A true best: more estimated strength than every earlier set of this exercise ever.
// The first time doing an exercise is not a best (nothing to beat).
export function isBest(rows: WorkoutRow[], item: GuideItem, set: WSet, excludeRowSets: WSet[] = []): boolean {
  const earlier = rows.filter((r) => sameExercise(item, r.exercise)).flatMap((r) => r.sets)
  const pool = [...earlier, ...excludeRowSets]
  if (!pool.length) return false
  return e1rm(set) > Math.max(...pool.map(e1rm)) + 1e-9
}

// Count of best sets in his whole history, for XP (+25 each). A set counts when it beats
// every earlier set of the same exercise.
export function bestCount(rows: WorkoutRow[], from = ''): number {
  const sorted = [...rows].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const top = new Map<string, number>()
  let n = 0
  for (const r of sorted) {
    const k = key(r.exercise)
    for (const s of r.sets) {
      if (!(s.weight !== 0 && s.reps > 0)) continue
      const v = e1rm(s)
      const prev = top.get(k)
      if (prev !== undefined && v > prev + 1e-9 && r.date >= from) n++
      if (prev === undefined || v > prev) top.set(k, v)
    }
  }
  return n
}

export function restSeconds(t: Target, item?: GuideItem): number {
  return item?.rest ?? (t.lo >= 12 ? 90 : 135)
}

// ---------- Muscles ----------

export type Muscle =
  | 'chest' | 'deltoids' | 'triceps' | 'biceps' | 'forearm' | 'upper-back' | 'trapezius' | 'lower-back'
  | 'abs' | 'obliques' | 'quadriceps' | 'hamstring' | 'gluteal' | 'adductors' | 'calves' | 'tibialis'

type Work = { main: Muscle[]; helper: Muscle[] }

// Hand-made for his block (checked against standard exercise anatomy). Anything else falls
// back to keywords in the name.
const MAP: Record<string, Work> = {
  'leg press': { main: ['quadriceps', 'gluteal'], helper: ['adductors', 'hamstring'] },
  'low incline db press': { main: ['chest'], helper: ['deltoids', 'triceps'] },
  'db bench press': { main: ['chest'], helper: ['deltoids', 'triceps'] },
  'one arm lat pulldown': { main: ['upper-back'], helper: ['biceps', 'forearm'] },
  'one arm lat pulldown machine': { main: ['upper-back'], helper: ['biceps', 'forearm'] },
  'cable fly': { main: ['chest'], helper: ['deltoids'] },
  'seated leg curl': { main: ['hamstring'], helper: ['calves'] },
  'single arm cable lateral raise': { main: ['deltoids'], helper: ['trapezius'] },
  'barbell bench press': { main: ['chest'], helper: ['triceps', 'deltoids'] },
  'seated db overhead press': { main: ['deltoids'], helper: ['triceps', 'trapezius'] },
  'seated cable row': { main: ['upper-back'], helper: ['biceps', 'trapezius', 'forearm'] },
  'seated pulley': { main: ['upper-back'], helper: ['biceps', 'trapezius', 'forearm'] },
  'assisted pull up': { main: ['upper-back'], helper: ['biceps', 'forearm'] },
  'assisted pullup': { main: ['upper-back'], helper: ['biceps', 'forearm'] },
  'face pulls': { main: ['deltoids', 'upper-back'], helper: ['trapezius'] },
  'face pull': { main: ['deltoids', 'upper-back'], helper: ['trapezius'] },
  'cross body hammer curl': { main: ['biceps'], helper: ['forearm'] },
  't bar row': { main: ['upper-back', 'trapezius'], helper: ['biceps', 'lower-back'] },
  'lever row': { main: ['upper-back', 'trapezius'], helper: ['biceps', 'lower-back'] },
  'overhead cable tricep extension': { main: ['triceps'], helper: [] },
  'tricep extension': { main: ['triceps'], helper: [] },
  'cable curl': { main: ['biceps'], helper: ['forearm'] },
  'cable curls': { main: ['biceps'], helper: ['forearm'] },
  'leg extension': { main: ['quadriceps'], helper: [] },
  'standing calf raise': { main: ['calves'], helper: [] },
  'hip abduction': { main: ['gluteal'], helper: [] },
  abduction: { main: ['gluteal'], helper: [] },
}

const WORDS: [RegExp, Work][] = [
  [/calf/, { main: ['calves'], helper: [] }],
  [/leg curl/, { main: ['hamstring'], helper: ['calves'] }],
  [/rear delt|reverse pec/, { main: ['deltoids'], helper: ['upper-back'] }],
  [/bench|chest|fly|pec|push ?up|dip/, { main: ['chest'], helper: ['triceps', 'deltoids'] }],
  [/overhead press|shoulder press|lateral|raise|delt/, { main: ['deltoids'], helper: ['triceps'] }],
  [/row|pulldown|pull ?up|\bchin/, { main: ['upper-back'], helper: ['biceps'] }],
  [/curl/, { main: ['biceps'], helper: ['forearm'] }],
  [/tricep|pushdown|skull/, { main: ['triceps'], helper: [] }],
  [/squat|leg press|lunge/, { main: ['quadriceps', 'gluteal'], helper: ['hamstring'] }],
  [/deadlift|rdl|hip thrust/, { main: ['hamstring', 'gluteal'], helper: ['lower-back'] }],
  [/crunch|plank|ab/, { main: ['abs'], helper: ['obliques'] }],
]

export function musclesFor(exercise: string): Work {
  const k = key(exercise)
  if (MAP[k]) return MAP[k]
  return WORDS.find(([re]) => re.test(k))?.[1] ?? { main: [], helper: [] }
}

// Today's map: main beats helper when an exercise trains a muscle and another only helps.
export function workedToday(exercises: string[]): { main: Set<Muscle>; helper: Set<Muscle> } {
  const main = new Set<Muscle>()
  const helper = new Set<Muscle>()
  for (const e of exercises) {
    const w = musclesFor(e)
    w.main.forEach((m) => main.add(m))
    w.helper.forEach((m) => helper.add(m))
  }
  main.forEach((m) => helper.delete(m))
  return { main, helper }
}

export function groupWords(main: Set<Muscle>): string {
  const g: [string, Muscle[]][] = [
    ['Chest', ['chest']],
    ['Shoulders', ['deltoids']],
    ['Back', ['upper-back', 'trapezius', 'lower-back']],
    ['Arms', ['biceps', 'triceps', 'forearm']],
    ['Core', ['abs', 'obliques']],
    ['Legs', ['quadriceps', 'hamstring', 'gluteal', 'adductors', 'calves', 'tibialis']],
  ]
  return g.filter(([, ms]) => ms.some((m) => main.has(m))).map(([w]) => w).join(' · ')
}
