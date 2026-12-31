// Supabase Edge Function: widget (Saulog OS / Apoy). Feeds the Scriptable streak widget.
// GET ?t=<token>&z=<time zone of the phone, optional>. The token is hashed (sha256 hex) and looked up in widget_tokens with the
// service role. Only that person's rows are read. The reply holds his numbers of today and this
// week and a link to his last meal photo that dies after an hour. A wrong or missing token gets
// an empty 404.
//
// Deploy with JWT verification OFF: dashboard > Edge Functions > Deploy a new function >
// Via Editor, name "widget", paste this file and supabase/functions/_shared/rewards.ts
// (the CLI bundles the import; in the editor paste the shared code in place of the import).
// Then on its Details page turn "Enforce JWT verification" OFF. The widget has no login,
// the token is the proof. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by
// Supabase itself and are never written in this file.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { addDays, hasPlan, widgetData } from '../_shared/rewards.ts'

const DEFAULT_TZ = 'Europe/Berlin'
const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' }

function localNow(tz: string): { date: string } {
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date())
  } catch {
    return localNow(DEFAULT_TZ)
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return { date: `${get('year')}-${get('month')}-${get('day')}` }
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function validTz(tz: string | null): string | undefined {
  try {
    return tz ? new Intl.DateTimeFormat('en-GB', { timeZone: tz }).resolvedOptions().timeZone : undefined
  } catch {
    return undefined
  }
}

const notFound = () => new Response(null, { status: 404 })

Deno.serve(async (req) => {
  if (req.method !== 'GET') return notFound()
  const asked = new URL(req.url).searchParams
  const token = asked.get('t') ?? ''
  if (!/^[0-9a-f]{64}$/.test(token)) return notFound()

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

  const { data: row } = await db.from('widget_tokens').select('user_id').eq('token_hash', await sha256Hex(token)).maybeSingle()
  if (!row) return notFound()
  const userId = row.user_id as string

  const { data: settings } = await db.from('user_settings').select('timezone').eq('user_id', userId).maybeSingle()
  // First what the phone itself says. No setting: the time zone of his newest phone, the same as the alerts (nudge).
  const { data: phone } = await db.from('push_subscriptions').select('tz').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle()
  const now = localNow(validTz(asked.get('z')) || (settings?.timezone as string | undefined) || (phone?.tz as string | undefined) || DEFAULT_TZ)

  // Dates only, newest 800 days, paged because the API returns at most 1000 rows a call.
  async function dates(table: string, kind?: string): Promise<Set<string>> {
    const out = new Set<string>()
    const since = addDays(now.date, -800)
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await db
        .from(table)
        .select('date')
        .eq('user_id', userId)
        .match(kind ? { kind } : {})
        .gte('date', since)
        .order('date', { ascending: false })
        .range(from, from + 999)
      if (error || !data) break
      for (const r of data) out.add(r.date as string)
      if (data.length < 1000) break
    }
    return out
  }

  const since = addDays(now.date, -35)
  const own = (table: string, columns: string) => db.from(table).select(columns).eq('user_id', userId)
  const [food, workouts, activity, rest, foodRows, workoutRows, targets, photo, open] = await Promise.all([
    dates('food_logs'), dates('workout_logs'), dates('activity_logs'), dates('day_marks', 'rest'),
    own('food_logs', 'date,time,kcal,protein').gte('date', addDays(now.date, -7)),
    own('workout_logs', 'id,date,time,split,exercise,sets').gte('date', since).order('date', { ascending: false }),
    own('targets', 'kcal,protein').maybeSingle(),
    own('food_photos', 'path').neq('log_ids', '{}').eq('date', now.date).order('time', { ascending: false }).limit(1).maybeSingle(),
    own('food_photos', 'id').eq('date', now.date).eq('log_ids', '{}').limit(1).maybeSingle(),
  ])
  const path = (photo.data as { path?: string } | null)?.path
  const link = path ? await db.storage.from('meal-photos').createSignedUrl(path, 3600) : null
  const target = targets.data as { kcal?: number; protein?: number } | null
  // deno-lint-ignore no-explicit-any
  const rows = (r: { data: unknown }) => ((r.data ?? []) as any[]).map((x) => ({ ...x, time: String(x.time ?? '').slice(0, 5) }))

  const body = {
    ...widgetData({
      plan: hasPlan(userId),
      today: now.date,
      food,
      workouts,
      activity,
      rest,
      foodRows: rows(foodRows).map((r) => ({ ...r, kcal: Number(r.kcal) || 0, protein: Number(r.protein) || 0 })),
      workoutRows: rows(workoutRows).map((r) => ({ ...r, sets: r.sets ?? [] })),
      kcalTarget: Number(target?.kcal) || 0,
      proteinTarget: Number(target?.protein) || 0,
    }),
    photo: link?.data?.signedUrl ?? null,
    photoIn: !!open.data, // a photo of today that is not logged yet
    updatedAt: new Date().toISOString(),
  }
  return new Response(JSON.stringify(body), { status: 200, headers: HEADERS })
})
