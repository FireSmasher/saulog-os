// A workout is running: today's Buhat clock started and not finished (saulog-next-clock).
export function workoutRunning(now = new Date(), raw: string | null = readClock()): boolean {
  try {
    const c = JSON.parse(raw || 'null') as { date?: string; end?: number | null } | null
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    return !!c && c.date === today && (c.end === null || c.end === undefined)
  } catch {
    return false
  }
}

function readClock(): string | null {
  try {
    return localStorage.getItem('saulog-next-clock')
  } catch {
    return null
  }
}
