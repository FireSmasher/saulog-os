// Dev only (npm run dev, then add ?demo to the address): made-up rows so the screen can be
// checked without signing in. App.tsx imports this behind import.meta.env.DEV, so it never
// ships in the built app.
import { addDays, localDate, localTime, type FoodLog } from './day'
import type { KainApi } from '../components/Kain'
import type { KainData } from './food'
import { itemFromRow, toRow } from './plate'
import type { KeptPhoto } from './capture'
import { noteOf } from './doubles'
import { summarise } from './rewards'
import { createPhotoQueue, memoryDisk } from './photo-queue'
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
  'Potato wedges': [200, 290, 5, 48, 9],
  Avocado: [80, 128, 2, 7, 12],
  Cucumber: [100, 15, 1, 3, 0],
  Mayonnaise: [30, 204, 0, 0, 22],
}

let n = 0
const demoKept: KeptPhoto[] = []
let demoToday: string[] = [] // today's breakfast rows, which have a photo
const CLOSE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30"><rect width="40" height="30" fill="#fff"/><circle cx="20" cy="15" r="13" fill="#c73"/></svg>')
const LABEL = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30"><rect width="40" height="30" fill="#476"/><path d="M8 9h24M8 15h24M8 21h14" stroke="#fff" stroke-width="2"/></svg>')
const PLATE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 30"><rect width="40" height="30" fill="#a98"/><circle cx="20" cy="15" r="12" fill="#fff"/><circle cx="20" cy="15" r="7" fill="#c73"/></svg>')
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
  history.push({ ...row(today, '08:20', 'Oats, rolled'), id: 'demo-oats' }, { ...row(today, '08:20', 'Skyr'), id: 'demo-skyr' })
  const lunch = ['Potato wedges', 'Chicken breast', 'Avocado', 'Cucumber'].map((f) => row(today, '13:05', f))
  if (new URLSearchParams(location.search).get('day') !== 'new') history.push(...lunch)
  demoToday = lunch.map((l) => l.id)
  void loggedDates
  return { today, history, days: summarise(history), restDays: [], workoutDays: [], workoutBests: 0, activity: demoActivity(today), steps: { [today]: 6420 }, targets: { kcal: 2000, protein: 160 }, savedAt: Date.now() }
}

export const demoApi: KainApi = {
  load: async (today) => build(today || localDate()),
  logAgain: async (t, today, _id, time = localTime()) => ({ ...t, id: `demo-${n++}`, date: today, time }),
  deleteLogs: async () => {},
  markRestDay: async () => {},
  saveGoal: async () => {},
  saveMeal: async (items, date, time) => items.map((i) => toRow(i, date, time)),
  readCache: () => null,
  writeCache: () => {},
  waiting: { get: () => 0, refused: () => '', subscribe: () => () => {} },
  photos: createPhotoQueue(memoryDisk(), () => new Promise((r) => setTimeout(r, 1500))),
  unsend: async () => {},
  snaps: {
    // ?demo&day=new: what is waiting. Without it his dinner has just logged itself.
    open: async () => {
      const today = localDate()
      const draft = (id: string, own: boolean, time: string, foods: string[], date = today) => ({
        id, own, date, time, since: Date.now(), path: '',
        photo: PLATE,
        more: foods.length > 2 || !foods.length ? [CLOSE, LABEL] : [],
        rows: foods.map((f) => ({ ...toRow({ ...itemFromRow(row(date, time, f)), gramsGuess: true, source: 'photo' as const }, date, time), id: crypto.randomUUID() })),
      })
      const dinner = draft('own', true, '19:10', ['Chicken breast', 'Rice, cooked', 'Cucumber', 'Mayonnaise'])
      if (new URLSearchParams(location.search).get('day') !== 'new') return [dinner]
      return [
        { ...dinner, rows: null },
        { ...draft('none', true, '16:20', []), rows: [] },
        draft('a', false, '19:40', ['Chicken breast', 'Rice, cooked', 'Cucumber', 'Mayonnaise'], addDays(today, -1)),
        draft('b', false, '13:05', ['Potato wedges', 'Chicken breast', 'Avocado', 'Cucumber']),
        draft('c', false, '16:20', ['Skyr']),
        // One picture of his with a food it is not sure about and one it knows from before.
        ((s) => ({ ...s, rows: s.rows.map((r, i) => (i > 1 ? r : { ...r, notes: r.notes + noteOf({ ...[{ id: 'demo-oats', name: 'Oats, rolled' }, { id: 'demo-skyr', name: 'Skyr' }][i], time: '08:20', apart: 45, sure: i > 0 }) })) }))(draft('d', true, '09:05', ['Oats, rolled', 'Skyr', 'Avocado'])),
      ]
    },
    yes: async (s) => {
      demoKept.unshift({ id: s.id, path: s.path, photo: s.photo, more: s.more, logs: (s.rows ?? []).map((r) => r.id) })
      return { rows: s.rows ?? [], by: 'here' }
    },
    no: async () => true,
    join: async () => {},
    learn: async () => {},
    kept: async () => [...demoKept, { id: 'k', path: '', photo: PLATE, logs: demoToday }, { id: 'm', path: '', photo: PLATE, logs: ['demo-oats', 'demo-skyr'] }],
  },
  logsBetween: async () => [],
}

// Buhat demo: Full Body two days ago, Upper yesterday, so today is Lower with history.
import type { BuhatApi } from '../components/Buhat'
import type { WorkoutRow } from './buhat'
import { createSetQueue, toRow as toSetRow, type RawRow } from './set-queue'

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
let demoRows: RawRow[] | null = null
const demoStore = new Map<string, string>()
export const demoBuhat: BuhatApi = {
  uid: 'demo',
  sets: createSetQueue(
    'demo',
    {
      load: async () => (demoRows ??= buhatRows()).flatMap((r) => toSetRow(r) ?? []),
      day: async (date) => demoRows!.filter((r) => r.date === date),
      insert: async (r) => void demoRows!.push(r),
      update: async (id, sets) => {
        demoRows = demoRows!.map((r) => (r.id === id ? { ...r, sets } : r))
        return 1
      },
      remove: async (id) => {
        demoRows = demoRows!.filter((r) => r.id !== id)
        return 1
      },
    },
    { getItem: (k) => demoStore.get(k) ?? null, setItem: (k, v) => void demoStore.set(k, v) },
  ),
  saveSession: async (s) => {
    ;(window as unknown as { demoSessions: unknown[] }).demoSessions = [...((window as unknown as { demoSessions?: unknown[] }).demoSessions ?? []), s]
  },
  readKain: () => null,
  writeKain: () => {},
  loadKain: async (today) => build(today),
}

// Move demo: add and delete only touch memory.
export const demoMove = {
  add: async (a: { date: string; time: string; kind: ActivityLog['kind']; minutes: number; distance_km?: number | null }): Promise<ActivityLog> => ({
    id: `demo-act-${n++}`, user_id: 'demo', date: a.date, time: a.time, kind: a.kind, minutes: a.minutes,
    distance_km: a.distance_km ?? null, steps: null, source: 'manual', created_at: new Date().toISOString(),
  }),
  remove: async (_id: string): Promise<void> => {},
}
