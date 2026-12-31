// Bodyweight (Edwin, 1 Dec 2026). Pure helpers here; network below. weight_logs: date, kg,
// optional time ('' when unknown), source. One row per date + time (supabase/sessions-and-weight-2026-12-01.sql).

import { localDate, localTime } from './day.ts'

export type WeightRow = { date: string; time: string; kg: number; source: string | null }

// One decimal, comma or point, a sane human range.
export function parseWeight(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'))
  if (!text.trim() || !Number.isFinite(n) || n < 30 || n > 300) return null
  return Math.round(n * 10) / 10
}

const byTime = (a: WeightRow, b: WeightRow) => (a.date + a.time).localeCompare(b.date + b.time)

// Trend: average of the last 7 days with a weigh-in against the 7 days before that.
export function weightTrend(rows: WeightRow[], today: string): { avg: number | null; change: number | null; last: WeightRow | null } {
  const sorted = [...rows].sort(byTime)
  const last = sorted.at(-1) ?? null
  const day = (d: string, n: number) => {
    const x = new Date(d + 'T12:00:00Z')
    x.setUTCDate(x.getUTCDate() + n)
    return x.toISOString().slice(0, 10)
  }
  const mean = (xs: WeightRow[]) => (xs.length ? Math.round((xs.reduce((t, r) => t + r.kg, 0) / xs.length) * 10) / 10 : null)
  const a = mean(sorted.filter((r) => r.date > day(today, -7) && r.date <= today))
  const b = mean(sorted.filter((r) => r.date > day(today, -14) && r.date <= day(today, -7)))
  return { avg: a, change: a !== null && b !== null ? Math.round((a - b) * 10) / 10 : null, last }
}

// The line on the page: for every weigh-in day the average of the seven days up to it.
export function weekLine(rows: WeightRow[]): WeightRow[] {
  return [...new Set(rows.map((r) => r.date))].sort().flatMap((date) => {
    const avg = weightTrend(rows.filter((r) => r.date <= date), date).avg
    return avg === null ? [] : [{ date, time: '', kg: avg, source: null }]
  })
}

// The form starts at the moment he opens it, not when the app was opened.
export const newWeighIn = (now = new Date()) => ({ date: localDate(now), time: localTime(now).slice(0, 5) })

// Save stamps the moment he presses it, unless he picked a day or time himself.
export const stampWeighIn = (picked: boolean, form: { date: string; time: string }, now = new Date()) => (picked ? form : newWeighIn(now))

// Sends one weigh-in, or throws so it stays in the waiting list.
export async function sendWeight(upsert: (row: Record<string, unknown>, onConflict: string) => Promise<unknown>, me: string, w: WeightRow): Promise<void> {
  const error = await upsert({ user_id: me, date: w.date, time: w.time, kg: w.kg, source: w.source ?? 'app' }, 'user_id,date,time')
  if (error) throw error
}

// Every weigh-in, oldest first. Supabase returns at most 1,000 rows per request.
const PAGE = 1000
export async function allWeights(page: (from: number, to: number) => Promise<Record<string, unknown>[]>): Promise<WeightRow[]> {
  const out: WeightRow[] = []
  for (let from = 0; ; from += PAGE) {
    const rows = await page(from, from + PAGE - 1)
    for (const r of rows)
      out.push({ date: String(r.date), time: r.time ? String(r.time).slice(0, 5) : '', kg: Number(r.kg), source: r.source ? String(r.source) : null })
    if (rows.length < PAGE) return out
  }
}
