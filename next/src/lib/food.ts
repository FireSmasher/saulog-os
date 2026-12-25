import { supabase, loadTargets, myId, type Targets } from './supabase'
import { addDays, localTime, type FoodLog } from './day'
import { summarise, type DaySummary } from './rewards'
import { loadWorkouts } from './workouts'
import { loadActivity, loadSteps, type ActivityLog } from './activity'
import { bestCount } from './buhat'
import { storedUser, userKey } from './user-store'

export const COLUMNS = 'id, date, time, name, grams, kcal, protein, carb, fat, is_restaurant, item_type, item_id'
const PAGE = 1000 // Supabase returns at most 1,000 rows per request
export const HISTORY_DAYS = 42 // six weeks for usual foods and usual meal times

export function toLog(r: Record<string, unknown>): FoodLog {
  return {
    id: String(r.id),
    date: String(r.date),
    time: String(r.time).slice(0, 5),
    name: String(r.name ?? ''),
    grams: Number(r.grams),
    kcal: Number(r.kcal),
    protein: Number(r.protein),
    carb: Number(r.carb),
    fat: Number(r.fat),
    is_restaurant: Boolean(r.is_restaurant),
    item_type: r.item_type == null ? null : String(r.item_type),
    item_id: r.item_id == null ? null : String(r.item_id),
  }
}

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
      .range(from, from + PAGE - 1)
    if (error) throw error
    out.push(...(data ?? []).map(toLog))
    if (!data || data.length < PAGE) return out
  }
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
  const me = await myId().catch(() => '')
  if (!me) return localRest()
  const { data, error } = await supabase.from('day_marks').select('date').eq('kind', 'rest').eq('user_id', me)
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
  activity: ActivityLog[] // Move rows, last 42 days
  steps: Record<string, number> // steps per day from Apple Health, last 42 days
  targets: Targets | null
  oneStreak?: number | null // from his dashboard, null when there is none
  savedAt: number
}

// The newest line his Mac wrote, today's or yesterday's. No table or no line: null.
async function loadOneStreak(today: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('streak_days')
    .select('days')
    .gte('date', addDays(today, -1))
    .lte('date', today)
    .order('date', { ascending: false })
    .limit(1)
  return error || !data?.length ? null : Number(data[0].days)
}

export async function loadKain(today: string): Promise<KainData> {
  const [history, days, restDays, targets, workouts, activity, steps, oneStreak] = await Promise.all([
    loadHistory(today),
    loadAllDays(today),
    loadRestDays(),
    loadTargets(),
    loadWorkoutSummary(),
    loadActivity(today).catch(() => [] as ActivityLog[]), // table not pasted yet: Move stays empty
    loadSteps(today).catch(() => ({}) as Record<string, number>),
    loadOneStreak(today),
  ])
  return { today, history, days, restDays, workoutDays: workouts.days, workoutBests: workouts.bests, activity, steps, targets, oneStreak, savedAt: Date.now() }
}

// One tap on a usual food: a copy of that exact past row, logged now. The id comes from the
// phone (saveOnce), so sending it again writes the same row.
export async function logAgain(template: FoodLog, today: string, id: string, time = localTime()): Promise<FoodLog> {
  const { data, error } = await supabase
    .from('food_logs')
    .upsert({
      id,
      date: today,
      time,
      name: template.name,
      grams: template.grams,
      kcal: template.kcal,
      protein: template.protein,
      carb: template.carb,
      fat: template.fat,
      is_restaurant: template.is_restaurant,
      item_type: template.item_type,
      item_id: template.item_id,
    }, { onConflict: 'id' })
    .select(COLUMNS)
    .single()
  if (error) throw error
  return toLog(data)
}

// Workout days and best sets, from every strength row (old app and Buhat).
async function loadWorkoutSummary(): Promise<{ days: string[]; bests: number }> {
  try {
    const rows = await loadWorkouts()
    return { days: [...new Set(rows.filter((r) => r.sets.length).map((r) => r.date))], bests: bestCount(rows) }
  } catch {
    return { days: [], bests: 0 }
  }
}

export async function deleteLogs(ids: string[]): Promise<void> {
  const { error } = await supabase.from('food_logs').delete().in('id', ids)
  if (error) throw error
}

export async function deleteLog(id: string): Promise<void> {
  const { error } = await supabase.from('food_logs').delete().eq('id', id)
  if (error) throw error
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
