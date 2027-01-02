// Row types for activity_logs (supabase/social-setup.sql) and the date words they share.
// Dates are 'YYYY-MM-DD' strings, times 'HH:MM', timestamps ISO strings, ids uuid strings.
// Keep in step with the SQL: a column added there gets added here.

export type Uuid = string
export type IsoDate = string // 'YYYY-MM-DD'
export type IsoTime = string // 'HH:MM'
export type Timestamp = string // ISO 8601

export const ACTIVITY_KINDS = ['walk', 'run', 'bike', 'row', 'stairs', 'other'] as const
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]
export type ActivitySource = 'manual' | 'health'

export type ActivityLog = {
  id: Uuid
  user_id: Uuid
  date: IsoDate
  time: IsoTime
  kind: ActivityKind
  minutes: number | null
  distance_km: number | null
  steps: number | null
  source: ActivitySource
  created_at: Timestamp
}
