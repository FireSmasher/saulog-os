import { supabase, loadTargets, myId, type Targets } from './supabase'
import { addDays, localTime, type FoodLog } from './day'
import { summarise, type DaySummary } from './rewards'
import { loadWorkouts } from './workouts'
import { loadActivity, loadSteps, type ActivityLog } from './activity'
import { bestCount, startsOn, type WorkoutRow } from './buhat'
import { storedUser, userKey } from './user-store'
import { COLUMNS, toLog } from './log-row'
import { notSetUp } from './guard-fetch'
import { dropPhoto, unsendSnap } from './capture'
import type { FoodDb, FoodRow } from './food-queue'

export { COLUMNS, toLog }

const PAGE = 1000 // Supabase returns at most 1,000 rows per request
export const HISTORY_DAYS = 42 // six weeks for usual foods and usual meal times

// Six weeks of rows, today included.
async function loadHistory(today: string): Promise<FoodLog[]> {
  const out: FoodLog[] = []
  const me = await myId()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('food_logs')
      .select(COLUMNS)
      .eq('user_id', me)
      .gte('date', addDays(today, -HISTORY_DAYS))
      .lte('date', today)
      .order('date', { ascending: true })
      .order('time', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...(data ?? []).map(toLog))
    if (!data || data.length < PAGE) return out
  }
}

async function loadAhead(today: string): Promise<FoodLog[]> {
  const { data, error } = await supabase.from('food_logs').select(COLUMNS).eq('user_id', await myId()).gt('date', today).limit(50)
  if (error) throw error
  return (data ?? []).map(toLog)
}

// Every day he ever logged, as a small summary (meals, foods, protein) for the streak
// and XP. Only three short columns, paged 1,000 rows at a time.
async function loadAllDays(today: string): Promise<DaySummary[]> {
  const rows: { date: string; time: string; protein: number }[] = []
  const me = await myId()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('food_logs')
      .select('date, time, protein')
      .eq('user_id', me)
      .lte('date', today)
      .order('date', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    for (const r of data ?? []) rows.push({ date: String(r.date), time: String(r.time).slice(0, 5), protein: Number(r.protein) })
    if (!data || data.length < PAGE) break
  }
  return summarise(rows)
}

// Rest or sick days he marked. Table day_marks comes from supabase/next-setup.sql; until it
// exists the marks live on this phone only.
const restKey = () => userKey('rest-days', storedUser(localStorage))
const localRest = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(restKey()) || '[]') as string[]
  } catch {
    return []
  }
}

async function loadRestDays(): Promise<string[]> {
  const me = await myId()
  const { data, error } = await supabase.from('day_marks').select('date').eq('kind', 'rest').eq('user_id', me)
  if (error && !notSetUp(error)) throw error
  if (error) return localRest()
  const server = new Set((data ?? []).map((r) => String(r.date)))
  // Marks saved with no signal are sent now. The .then() is what starts the request (a query
  // nobody awaits never runs); ignoreDuplicates keeps a day that already has a mark on the server.
  const unsent = localRest().filter((d) => !server.has(d))
  if (unsent.length)
    void supabase
      .from('day_marks')
      .upsert(unsent.map((date) => ({ date, kind: 'rest' })), { onConflict: 'user_id,date', ignoreDuplicates: true })
      .then(() => {})
  return [...new Set([...localRest(), ...server])]
}

export async function markRestDay(date: string): Promise<void> {
  localStorage.setItem(restKey(), JSON.stringify([...new Set([...localRest(), date])]))
  const { error } = await supabase.from('day_marks').upsert({ date, kind: 'rest' }, { onConflict: 'user_id,date' })
  if (error) throw error
}

export type KainData = {
  today: string
  history: FoodLog[]
  days: DaySummary[] // all time, for streak and XP
  restDays: string[]
  workoutDays: string[]
  workoutBests: number // best sets ever, +25 XP each
  ahead?: FoodLog[] // he flew west: rows of a day that has not started here yet
  activity: ActivityLog[] // Move rows, last 42 days
  steps: Record<string, number> // steps per day from Apple Health, last 42 days
  targets: Targets | null
  savedAt: number
}

// Only a table that is not there may count as empty. No internet stops the load, so the last good
// day stays on screen, not one with a broken streak.
const ifThere = <T>(empty: T) => (e: unknown): T => {
  if (notSetUp(e)) return empty
  throw e
}

export async function loadKain(today: string): Promise<KainData> {
  const [history, days, restDays, targets, workouts, activity, steps, ahead] = await Promise.all([
    loadHistory(today),
    loadAllDays(today),
    loadRestDays(),
    loadTargets(),
    loadWorkoutSummary(),
    loadActivity(today).catch(ifThere<ActivityLog[]>([])), // table not pasted yet: Move stays empty
    loadSteps(today).catch(ifThere<Record<string, number>>({})),
    loadAhead(today).catch(() => []), // only a note on the page
  ])
  return { today, history, days, restDays, workoutDays: workouts.days, workoutBests: workouts.bests, activity, steps, targets, ahead, savedAt: Date.now() }
}

// One tap on a usual food: a copy of that exact past row, logged now.
export function usualRow({ notes: _, ...template }: FoodLog, today: string, id: string, time = localTime()): FoodRow {
  return { ...template, id, date: today, time }
}

// What the food queue (food-queue.ts) sends with. Every call checks who is signed in: what one
// account left on this phone never lands in the next one's food.
export function foodDb(uid: string): FoodDb {
  const mine = async () => {
    if ((await myId()) !== uid) throw new Error('Another account')
  }
  return {
    put: async (rows) => {
      await mine()
      const { error } = await supabase.from('food_logs').upsert(rows.map((r) => ({ ...r, user_id: uid })), { onConflict: 'id' })
      if (error) throw error
    },
    del: async (ids) => {
      await mine()
      const { error } = await supabase.from('food_logs').delete().in('id', ids).eq('user_id', uid)
      if (error) throw error
    },
    pic: async (p) => (await mine(), dropPhoto(p)),
    unsend: async (s) => (await mine(), unsendSnap(s.id, s.date, s.time)),
  }
}

// The rows that belong in a load of `today`: what waits on the phone can be older.
export const inHistory = (rows: FoodLog[], today: string) => rows.filter((r) => r.date >= addDays(today, -HISTORY_DAYS))

// Workout days and best sets, from every strength row (old app and Buhat).
async function loadWorkoutSummary(): Promise<{ days: string[]; bests: number }> {
  const rows = await loadWorkouts().catch(ifThere<WorkoutRow[]>([]))
  return { days: [...new Set(rows.filter((r) => r.sets.length).map((r) => r.date))], bests: bestCount(rows, startsOn(storedUser(localStorage))) }
}

// The last good load, shown at once on the next open while fresh data comes in.
const cacheKey = (userId: string) => `saulog-next-kain:${userId}`

export function readCache(userId: string): KainData | null {
  try {
    const d = JSON.parse(localStorage.getItem(cacheKey(userId)) || 'null') as KainData | null
    return d && Array.isArray(d.days) && Array.isArray(d.workoutDays) && typeof d.workoutBests === 'number' && Array.isArray(d.activity) ? d : null // older cache shape: reload
  } catch {
    return null
  }
}

export function writeCache(userId: string, data: KainData): void {
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify(data))
  } catch {
    // Storage full or blocked: the app still works, it just loads from the network.
  }
}

export function clearCache(userId: string): void {
  localStorage.removeItem(cacheKey(userId))
}
