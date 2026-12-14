import { workoutDay } from './session-sync.ts'
import { storedUser, userKey } from './user-store.ts'

// A workout is running: the Buhat clock of this workout day started and not finished
// (saulog-next-clock:<account>). After midnight the day is still the one it started on, until 04:00.
export function workoutRunning(now = new Date(), raw: string | null = readClock()): boolean {
  try {
    const c = JSON.parse(raw || 'null') as { date: string; end: number | null } | null
    return !!c && (c.end ?? null) === null && c.date === workoutDay(c, now)
  } catch {
    return false
  }
}

function readClock(): string | null {
  try {
    // The second key: the first open after the update, before App has moved it.
    return localStorage.getItem(userKey('clock', storedUser(localStorage))) ?? localStorage.getItem('saulog-next-clock')
  } catch {
    return null
  }
}
