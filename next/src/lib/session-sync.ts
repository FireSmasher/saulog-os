// The workout clock across midnight and across devices, and the row it sends to
// workout_sessions. Pure: storage and network are passed in, so `npm test` covers it.
import { clockActive, clockPaused, PUSHUPS, SPLITS, type Clock, type SplitName, type WorkoutRow } from './buhat.ts'
import { addDays, localDate } from './day.ts'

// One row per day. A field this device does not know is left out, never sent empty.
export type SessionRow = {
  date: string
  split?: string | null
  started_at?: string | null
  finished_at?: string | null // null: running
  active_seconds?: number | null
  paused_seconds?: number | null
  added_exercises?: string[]
}
export type SessionTimes = Record<string, { active: number; paused: number; start?: number; end?: number; split?: string }>

// The day the workout counts for: its start day until Finish, or until 04:00 when forgotten.
export function workoutDay(c: Pick<Clock, 'date' | 'end'> | null, now = new Date()): string {
  const today = localDate(now)
  return c && (c.end ?? null) === null && now.getHours() < 4 && c.date === addDays(today, -1) ? c.date : today
}

export const finishClock = (c: Clock, now: number): Clock => ({ ...c, paused: clockPaused(c, now), pauseAt: null, end: now })
// The time since Finish counts as paused.
export const resumeClock = (c: Clock, now: number): Clock => ({ ...c, paused: clockPaused(c, now) + (now - (c.end ?? now)), pauseAt: null, end: null })

const splitOf = (rows: WorkoutRow[] | null, date: string) => rows?.filter((r) => r.date === date && SPLITS.includes(r.split as SplitName)).at(-1)?.split

// A clock nobody finished: its workout ran until the last set of that day. No `end`, he never
// pressed Finish. Null when that day has no sets.
export function closeClock(c: Clock, rows: WorkoutRow[]): SessionTimes[string] | null {
  const sets = rows.filter((r) => r.date === c.date && r.split !== PUSHUPS).flatMap((r) => r.sets.map((s) => Date.parse(s.at ?? `${r.date}T${r.time}`)))
  if (!sets.length) return null
  const end = Math.max(c.start, ...sets)
  const stopped = { ...c, end, pauseAt: c.pauseAt !== null && c.pauseAt < end ? c.pauseAt : null }
  return { start: c.start, active: clockActive(stopped, end), paused: clockPaused(stopped, end), split: splitOf(rows, c.date) }
}

// What this device knows about a day, or null when that is nothing.
export function sessionFields(
  date: string,
  s: { clock: Clock | null; times: SessionTimes; added: Record<string, string[]>; rows: WorkoutRow[] | null; split: string | null },
  now: number,
): SessionRow | null {
  const live = s.clock?.date === date ? s.clock : null
  const t = live ? { start: live.start, end: live.end, active: clockActive(live, now), paused: clockPaused(live, now) } : s.times[date]
  const added = s.added[date]
  if (!t && !added?.length) return null
  const split = s.times[date]?.split ?? (live ? s.split : null) ?? splitOf(s.rows, date)
  const iso = (ms: number) => new Date(ms).toISOString()
  return {
    date,
    ...(split ? { split } : {}),
    ...(t?.start ? { started_at: iso(t.start) } : {}),
    ...(t?.end ? { finished_at: iso(t.end) } : live ? { finished_at: null } : {}),
    ...(t ? { active_seconds: Math.round(t.active / 1000), paused_seconds: Math.round(t.paused / 1000) } : {}),
    ...(added?.length ? { added_exercises: added } : {}),
  }
}

// Two devices, one row: the first start, the last finish, the longer active time with its own
// pause, every added exercise. Only the clock that set the start may take a finish back (Resume).
export function mergeSession(mine: SessionRow, server: SessionRow | null): SessionRow {
  if (!server) return mine
  const ms = (x?: string | null) => (x ? Date.parse(x) : NaN)
  const out = { ...server, ...mine }
  if (ms(server.started_at) < ms(mine.started_at)) out.started_at = server.started_at
  const sameClock = ms(server.started_at) === ms(mine.started_at)
  if (!(mine.finished_at === null && sameClock) && server.finished_at && !(ms(mine.finished_at) > ms(server.finished_at))) out.finished_at = server.finished_at
  const [a, b] = [mine.active_seconds ?? -1, server.active_seconds ?? -1]
  if (!sameClock && (b > a || (b === a && (server.paused_seconds ?? 0) > (mine.paused_seconds ?? 0)))) {
    out.active_seconds = server.active_seconds
    out.paused_seconds = server.paused_seconds
  }
  out.added_exercises = [...new Set([...(server.added_exercises ?? []), ...(mine.added_exercises ?? [])])]
  return out
}

// Days whose row still has to reach Supabase. A day that changes while it is on its way stays
// on the list and goes again.
export function createSessionQueue(store: Pick<Storage, 'getItem' | 'setItem'>, key: string, save: (date: string) => Promise<void>) {
  let memory: string[] | null = null // only when the phone refuses to store
  const list = (): string[] => {
    try {
      return memory ?? (JSON.parse(store.getItem(key) || '[]') as string[])
    } catch {
      return []
    }
  }
  function keep(days: string[]) {
    try {
      store.setItem(key, JSON.stringify(days))
      memory = null
    } catch {
      memory = days
    }
  }
  const changes = new Map<string, number>()
  async function drain() {
    const stuck = new Set<string>()
    for (;;) {
      const d = list().find((x) => !stuck.has(x))
      if (!d) return
      const before = changes.get(d)
      try {
        await save(d)
        if (changes.get(d) === before) keep(list().filter((x) => x !== d))
      } catch {
        stuck.add(d)
      }
    }
  }
  let running: Promise<void> | null = null
  const flush = (): Promise<void> => (running ??= drain().finally(() => (running = null)))
  return {
    flush,
    mark: (days: string[]): Promise<void> => {
      days.forEach((d) => changes.set(d, (changes.get(d) ?? 0) + 1))
      keep([...new Set([...list(), ...days])])
      return flush()
    },
  }
}
