// Network side of Buhat: every strength row he has (old app and new), and the calls
// the set queue saves with. One row per exercise per day, `sets` = [{weight, reps}], same
// shape the old app writes (plus `at` and `id`, which the old app ignores).
import { myId, supabase } from './supabase'
import { musclesFor, type WorkoutRow } from './buhat'
import { mergeSession, type SessionRow } from './session-sync'
import { toRow, type SetDb } from './set-queue'

const PAGE = 1000

export async function loadWorkouts(): Promise<WorkoutRow[]> {
  const out: WorkoutRow[] = []
  const me = await myId()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('workout_logs')
      .select('id, date, time, split, exercise, sets')
      .eq('user_id', me)
      .order('date', { ascending: true })
      .order('time', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    for (const r of data ?? []) {
      const w = toRow(r)
      if (w) out.push(w)
    }
    if (!data || data.length < PAGE) return out
  }
}

const MUSCLE_WORD: Record<string, string> = {
  chest: 'Chest', deltoids: 'Shoulders', triceps: 'Triceps', biceps: 'Biceps', 'upper-back': 'Back',
  trapezius: 'Back', quadriceps: 'Quads', hamstring: 'Hamstrings', gluteal: 'Glutes', calves: 'Calves',
}

// What the set queue (set-queue.ts) needs from Supabase. A request that hangs gives up after
// 15 s, so one bad signal never holds back the sets behind it.
const soon = () => AbortSignal.timeout(15_000)
export const setDb = (userId: string): SetDb => ({
  load: loadWorkouts,
  day: async (date) => {
    const { data, error } = await supabase
      .from('workout_logs')
      .select('id, date, time, split, exercise, sets')
      .eq('user_id', userId)
      .eq('date', date)
      .order('time', { ascending: true })
      .abortSignal(soon())
    if (error) throw error
    return data
  },
  insert: async (r) => {
    const main = musclesFor(r.exercise).main[0]
    const { error } = await supabase
      .from('workout_logs')
      .insert({ ...r, user_id: userId, muscle: main ? MUSCLE_WORD[main] ?? null : null })
      .abortSignal(soon())
    if (error) throw error
  },
  update: async (id, sets, was) => {
    const { data, error } = await supabase.from('workout_logs').update({ sets }).eq('id', id).eq('user_id', userId).eq('sets', JSON.stringify(was)).select('id').abortSignal(soon())
    if (error) throw error
    return data.length
  },
  remove: async (id, was) => {
    const { data, error } = await supabase.from('workout_logs').delete().eq('id', id).eq('user_id', userId).eq('sets', JSON.stringify(was)).select('id').abortSignal(soon())
    if (error) throw error
    return data.length
  },
})

// One row per day in workout_sessions (supabase/sessions-and-weight-2026-12-01.sql): day type,
// start, finish, active and paused seconds, exercises added that day. Reads the row first, so
// another device's times stay.
export async function saveSession(me: string, s: SessionRow): Promise<void> {
  const server = await supabase
    .from('workout_sessions')
    .select('date, split, started_at, finished_at, active_seconds, paused_seconds, added_exercises')
    .eq('user_id', me)
    .eq('date', s.date)
    .maybeSingle()
  if (server.error) throw server.error
  const { error } = await supabase
    .from('workout_sessions')
    .upsert({ ...mergeSession(s, server.data), user_id: me, source: 'saulog-next', updated_at: new Date().toISOString() }, { onConflict: 'user_id,date' })
  if (error) throw error
}
