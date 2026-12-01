// Bodyweight (Edwin, 1 Dec 2026). Pure helpers here; network below. weight_logs: date, kg,
// optional time ('' when unknown), source. One row per date + time (supabase/sessions-and-weight-2026-12-01.sql).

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

