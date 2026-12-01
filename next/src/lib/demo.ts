// Dev only (npm run dev, then add ?demo to the address): made-up rows so the screen can be
// checked without signing in. App.tsx imports this behind import.meta.env.DEV, so it never
// ships in the built app.
import { addDays, localDate, localTime, type FoodLog } from './day'
import type { KainApi } from '../components/Kain'
import type { KainData } from './food'
import { toRow } from './plate'
import { summarise } from './rewards'
import type { ActivityLog } from './types-social'

const FOODS: Record<string, [number, number, number, number, number]> = {
  // name: grams, kcal, protein, carb, fat
  'Oats, rolled': [60, 228, 8, 39, 4],
  Skyr: [250, 158, 28, 10, 0.5],
  'Chicken breast': [200, 330, 62, 0, 7],
  'Rice, cooked': [250, 325, 6, 70, 1],
  Broccoli: [150, 51, 4, 7, 0.6],
  'Eggs, whole': [120, 172, 15, 1, 12],
  'Whey shake': [35, 135, 27, 3, 2],
}

let n = 0
function row(date: string, time: string, name: string): FoodLog {
  const [grams, kcal, protein, carb, fat] = FOODS[name]
  return {
    id: `demo-${n++}`, date, time, name, grams, kcal, protein, carb, fat,
    is_restaurant: false, item_type: 'food', item_id: name,
  }
}

function demoActivity(today: string): ActivityLog[] {
  const mk = (i: number, time: string, kind: ActivityLog['kind'], minutes: number, km: number | null): ActivityLog => ({
    id: `demo-act-${i}`, user_id: 'demo', date: today, time, kind, minutes, distance_km: km, steps: null, source: 'manual', created_at: new Date().toISOString(),
  })
  return [mk(1, '07:30', 'walk', 25, 2.1), mk(2, '12:40', 'bike', 40, 11.5)]
}

function build(today: string): KainData {
  const history: FoodLog[] = []
  const loggedDates: string[] = []
  for (let i = 42; i >= 1; i--) {
    if (i === 13) continue // one missed day, so the streak is 12
    const d = addDays(today, -i)
    loggedDates.push(d)
    history.push(row(d, '08:10', 'Oats, rolled'), row(d, '08:12', 'Skyr'))
    history.push(row(d, i % 3 ? '13:05' : '12:50', 'Chicken breast'), row(d, '13:06', 'Rice, cooked'))
    if (i % 2) history.push(row(d, '13:07', 'Broccoli'))
    history.push(row(d, '19:40', 'Eggs, whole'), row(d, '21:00', 'Whey shake'))
  }
  history.push(row(today, '08:05', 'Oats, rolled'), row(today, '08:06', 'Skyr'))
  void loggedDates
  return { today, history, days: summarise(history), restDays: [], workoutDays: [], workoutBests: 0, activity: demoActivity(today), steps: { [today]: 6420 }, targets: { kcal: 2000, protein: 160 }, savedAt: Date.now() }
}

export const demoApi: KainApi = {
  load: async (today) => build(today || localDate()),
  logAgain: async (t, today) => ({ ...t, id: `demo-${n++}`, date: today, time: localTime() }),
  deleteLog: async () => {},
  deleteLogs: async () => {},
  markRestDay: async () => {},
  saveMeal: async (items, date, time) =>
    items.map((i) => ({
      ...toRow(i, date, time), id: `demo-${n++}`, item_type: 'food', item_id: i.name,
    })),
  readCache: () => null,
  writeCache: () => {},
}

// Buhat demo: Full Body two days ago, Upper yesterday, so today is Lower with history.
import type { BuhatApi } from '../components/Buhat'
import type { WorkoutRow } from './buhat'

let w = 0
const wrow = (date: string, split: string, exercise: string, sets: [number, number][]): WorkoutRow => ({
  id: `w${w++}`, date, time: '18:00', split, exercise, sets: sets.map(([weight, reps]) => ({ weight, reps })),
})
function buhatRows(): WorkoutRow[] {
  const t = localDate()
  return [
    wrow(addDays(t, -5), 'Lower', 'Leg Press', [[90, 12], [90, 12], [90, 12]]),
    wrow(addDays(t, -5), 'Lower', 'Leg Extension', [[45, 15], [45, 14], [45, 13]]),
    wrow(addDays(t, -4), 'Pull', 'Assisted Pull-Up', [[-20, 8], [-20, 8], [-20, 7]]),
    { ...wrow(addDays(t, -4), 'Pull', 'Seated Cable Row', []), sets: [{ weight: 45, reps: 10, at: `${addDays(t, -4)}T18:20:05+01:00` }, { weight: 45, reps: 10, at: `${addDays(t, -4)}T18:22:31+01:00` }, { weight: 45, reps: 9 }] },
    wrow(addDays(t, -2), 'Full Body', 'Leg Press', [[80, 10], [80, 10], [80, 9]]),
    wrow(addDays(t, -1), 'Upper', 'Barbell Bench Press', [[40, 8], [40, 8], [40, 8]]),
    wrow(t, 'Lower', 'Leg Press', [[95, 10]]),
  ]
}
let demoRows: WorkoutRow[] | null = null
export const demoBuhat: BuhatApi = {
  load: async () => (demoRows ??= buhatRows()),
  saveSet: async (row, split, exercise, set, date) => {
    const r = row ? { ...row, sets: [...row.sets, set] } : { ...wrow(date, split, exercise, []), sets: [set] }
    demoRows = row ? demoRows!.map((x) => (x.id === r.id ? r : x)) : [...demoRows!, r]
    return r
  },
  saveSets: async (row, split, exercise, sets, date) => {
    if (row && !sets.length) {
      demoRows = demoRows!.filter((x) => x.id !== row.id)
      return null
    }
    const r = row ? { ...row, sets } : { ...wrow(date, split, exercise, []), sets }
    demoRows = row ? demoRows!.map((x) => (x.id === r.id ? r : x)) : [...demoRows!, r]
    return r
  },
  saveSession: async (s) => {
    ;(window as unknown as { demoSessions: unknown[] }).demoSessions = [...((window as unknown as { demoSessions?: unknown[] }).demoSessions ?? []), s]
  },
  removeLastSet: async (row) => (row.sets.length > 1 ? { ...row, sets: row.sets.slice(0, -1) } : null),
  readCache: () => null,
  writeCache: () => {},
  readKain: () => null,
  writeKain: () => {},
}

// Move demo: add and delete only touch memory.
export const demoMove = {
  add: async (a: { date: string; time: string; kind: ActivityLog['kind']; minutes: number; distance_km?: number | null }): Promise<ActivityLog> => ({
    id: `demo-act-${n++}`, user_id: 'demo', date: a.date, time: a.time, kind: a.kind, minutes: a.minutes,
    distance_km: a.distance_km ?? null, steps: null, source: 'manual', created_at: new Date().toISOString(),
  }),
  remove: async (_id: string): Promise<void> => {},
}
