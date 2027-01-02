// Supabase Edge Function: food-parse. Passes a meal photo and/or what he said to his Mac,
// where scripts/food-worker.mjs reads it with a local model (free), and returns the draft.
// With `log` (a food_photos id) nobody waits: when the Mac answers, a draft is saved in the
// owner's own folder and the app asks "Did you eat this?". Only his Yes writes to food_logs.
// Deploy: npm run bundle, then paste bundled.ts into Supabase > Edge Functions > food-parse > Code.
// Keep JWT check ON.
// Secret: FOOD_PARSE_USERS (user ids that may call it, comma separated).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'
import { foodsFromHistory, rowsFromSnap } from '../../../next/src/lib/plate.ts'
import { COLUMNS, toLog } from '../../../next/src/lib/log-row.ts'
import { pathOfMeal, picturesOf } from '../../../next/src/lib/photo-time.ts'
import { doubleOf, lessonsOf, NEAR_MIN, type Lesson, type Near } from '../../../next/src/lib/doubles.ts'

// Public half of the key on his Mac. Not a secret: it can only check, not sign.
const WORKER_KEY = 'MCowBQYDK2VwAyEAbHFiwNGfaPu/9T9OEFStYS6UJbNc3BQivrrxwG5syrE='
const MAX_IMAGE_B64 = 2_500_000
const MAX_IMAGES = 8
const STALE_MS = 120_000
const MEAL_STALE_MS = 30 * 24 * 3600_000 // a photo waits this long for the Mac
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const CORS = {
  'Access-Control-Allow-Origin': 'https://firesmasher.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const VERSION = '__VERSION__' // filled in by npm run bundle; scripts/check.sh compares it with the live one

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', 'x-version': VERSION } })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

// In parts: a whole photo at once is too many arguments.
const base64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768))
  return btoa(s)
}

async function fromWorker(sig: string, ts: string, raw: string) {
  if (!(Math.abs(Date.now() - Number(ts)) < 60_000)) return false
  try {
    const key = await crypto.subtle.importKey('spki', bytes(WORKER_KEY), 'Ed25519', false, ['verify'])
    return await crypto.subtle.verify('Ed25519', key, bytes(sig), new TextEncoder().encode(ts + '.' + raw))
  } catch {
    return false
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  // Jobs live in the private bucket under jobs/, a folder no user policy can open.
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const box = db.storage.from('meal-photos')
  // upsert: a photo sent again under the same id replaces its job.
  const put = (name: string, data: unknown) =>
    box.upload('jobs/' + name, JSON.stringify(data), { contentType: 'application/json', cacheControl: '0', upsert: true })
  const take = async (name: string) => {
    const { data } = await box.download('jobs/' + name)
    await box.remove(['jobs/' + name])
    return data ? JSON.parse(await data.text()) : null
  }

  // Throws when a write fails: the job then stays and the Mac tries again.
  const draftMeal = async (id: string, items: unknown) => {
    const photo = await db.from('food_photos').select('user_id, date, time').eq('id', id).maybeSingle()
    if (photo.error) throw photo.error
    if (!photo.data) return // he removed it
    const { user_id, date, time } = photo.data
    await saveDraft(id, user_id, date, String(time).slice(0, 5), items)
  }
  // What he logged in the hours around this meal, and photos that still wait for his answer.
  const around = async (user_id: string, id: string, date: string, time: string) => {
    const at = (d: string, t: string) => Date.parse(`${d}T${String(t).slice(0, 5)}:00Z`) / 60_000
    const now = at(date, time)
    const day = (n: number) => new Date(now * 60_000 + n * 86400_000).toISOString().slice(0, 10)
    const near = (r: { date: string; time: string }) => Math.abs(at(r.date, r.time) - now) <= NEAR_MIN
    const [logs, pics, told] = await Promise.all([
      db.from('food_logs').select('id, date, time, name').eq('user_id', user_id).gte('date', day(-1)).lte('date', day(1)),
      db.from('food_photos').select('id, date, time, path, log_ids').eq('user_id', user_id).gte('date', day(-1)).lte('date', day(1)),
      lessonsOf(box, user_id).catch((): Lesson[] => []), // without them it asks once more, the meal still counts
    ])
    if (logs.error || pics.error) throw logs.error ?? pics.error
    const photos = pics.data.filter((p) => p.id !== id && near(p))
    const open = await Promise.all(
      photos.filter((p) => !p.log_ids?.length).map(async (p) => {
        const { data } = await box.download(`${user_id}/drafts/${p.id}.json`)
        const rows = data ? (JSON.parse(await data.text()) as { id: string; name: string; notes: string }[]) : []
        // What is a double itself is already in the list.
        return rows.filter((r) => !doubleOf(r)?.id).map((r) => ({ ...r, date: p.date, time: p.time, photo: true }))
      }),
    )
    const seen = new Set(photos.flatMap((p) => p.log_ids ?? []))
    const foods: Near[] = [...logs.data.filter((l) => near(l) && l.id.slice(0, -2) !== id.slice(0, -2)).map((l) => ({ ...l, photo: seen.has(l.id) })), ...open.flat()]
      // Never 0: that means twice on the pictures of one meal.
      .map((f) => ({ id: f.id, name: f.name, time: String(f.time).slice(0, 5), apart: Math.max(1, Math.abs(at(f.date, f.time) - now)), photo: f.photo }))
    return { foods, photos, lessons: told }
  }
  const saveDraft = async (id: string, user_id: string, date: string, time: string, items: unknown) => {
    const since = new Date(Date.now() - 42 * 24 * 3600_000).toISOString().slice(0, 10)
    const past = await db.from('food_logs').select(COLUMNS).eq('user_id', user_id).gte('date', since).order('date', { ascending: false }).limit(1000)
    if (past.error) throw past.error
    const { foods, lessons } = await around(user_id, id, date, time)
    const rows = rowsFromSnap(id, date, time, foodsFromHistory(past.data.map(toLog)), items, foods, lessons)
    const saved = await box.upload(`${user_id}/drafts/${id}.json`, JSON.stringify(rows), { contentType: 'application/json', cacheControl: '0', upsert: true })
    if (saved.error) throw saved.error
    return rows.length > 0 // with only doubles too: the app says what it left out
  }
  const owner = () => {
    const user_id = (Deno.env.get('FOOD_PARSE_USERS') ?? '').split(',')[0].trim()
    if (!user_id) throw new Error('no user')
    return user_id
  }
  // A food photo his Mac found among his camera photos. The row comes last: it is what the app shows.
  const cameraMeal = async (m: { id: string; date: string; time: string; image: string; more?: string[]; items: unknown }) => {
    const user_id = owner()
    if (!(await saveDraft(m.id, user_id, m.date, m.time, m.items))) {
      await box.remove([`${user_id}/drafts/${m.id}.json`])
      return false
    }
    const images = [m.image, ...(m.more ?? [])]
    const path = pathOfMeal(`${user_id}/${m.date}/${m.time.replace(':', '')}-${m.id.slice(0, 8)}`, images.length)
    for (const [i, to] of picturesOf(path).entries()) {
      const up = await box.upload(to, bytes(images[i]), { contentType: 'image/jpeg', upsert: true })
      if (up.error) throw up.error
    }
    const row = await db.from('food_photos').upsert({ id: m.id, user_id, date: m.date, time: m.time, path }, { onConflict: 'id', ignoreDuplicates: true })
    if (row.error) throw row.error
    return true
  }

  const raw = await req.text()
  const sig = req.headers.get('x-worker-sig')
  if (sig) {
    if (!(await fromWorker(sig, req.headers.get('x-worker-ts') ?? '', raw))) return json({ error: 'not_allowed' }, 401)
    const msg = JSON.parse(raw)
    // What the Mac compares a new meal with. A photo of his app is known by its id alone.
    if (msg.before) {
      const b = msg.before
      if (!UUID.test(b.id) || (b.date !== undefined && (!/^\d{4}-\d\d-\d\d$/.test(b.date) || !/^\d\d:\d\d$/.test(b.time)))) return json({ error: 'bad_meal' }, 400)
      try {
        const own = b.date ? { data: { user_id: owner(), date: b.date, time: b.time }, error: null } : await db.from('food_photos').select('user_id, date, time').eq('id', b.id).maybeSingle()
        if (own.error) throw own.error
        if (!own.data) return json({ foods: [], photos: [], lessons: [] }) // he removed it
        const { foods, photos, lessons } = await around(own.data.user_id, b.id, own.data.date, own.data.time)
        const images = await Promise.all(
          photos.sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time)).slice(-3).map(async (p) => {
            const { data } = await box.download(p.path)
            return data ? [{ time: String(p.time).slice(0, 5), image: base64(new Uint8Array(await data.arrayBuffer())) }] : []
          }),
        )
        return json({ time: String(own.data.time).slice(0, 5), foods, photos: images.flat(), lessons })
      } catch (e) {
        return json({ error: String((e as Error).message ?? e) }, 502)
      }
    }
    if (msg.meal) {
      const m = msg.meal
      if (!UUID.test(m.id) || !/^\d{4}-\d\d-\d\d$/.test(m.date) || !/^\d\d:\d\d$/.test(m.time) || !m.image || (m.more ?? []).length >= MAX_IMAGES || [m.image, ...(m.more ?? [])].some((x) => typeof x !== 'string' || x.length > MAX_IMAGE_B64)) return json({ error: 'bad_meal' }, 400)
      try {
        return json({ sent: await cameraMeal(m) })
      } catch (e) {
        return json({ error: String((e as Error).message ?? e) }, 502)
      }
    }
    if (msg.done) {
      if (!UUID.test(msg.done)) return json({ error: 'bad_id' }, 400)
      if (msg.log) {
        try {
          await draftMeal(msg.done, msg.items)
        } catch (e) {
          return json({ error: String((e as Error).message ?? e) }, 502)
        }
        await box.remove([`jobs/${msg.done}.meal`])
        return json({ ok: true })
      }
      const { error } = await put(msg.done + '.done', { items: msg.items, error: msg.error, model: msg.model })
      return error ? json({ error: error.message }, 502) : json({ ok: true })
    }
    // Hold the line open so the Mac asks about once a minute, not every second.
    for (const end = Date.now() + 50_000; Date.now() < end; await sleep(2000)) {
      const { data, error } = await box.list('jobs')
      if (error) return json({ error: error.message }, 502)
      const old = data.filter((f) => Date.now() - Date.parse(f.created_at) > (f.name.endsWith('.meal') ? MEAL_STALE_MS : STALE_MS))
      if (old.length) await box.remove(old.map((f) => 'jobs/' + f.name))
      const next = data.find((f) => !old.includes(f) && f.name.endsWith('.job'))
      const job = next && (await take(next.name))
      if (job) return json({ id: next.name.slice(0, -4), ...job })
      // A meal stays in the box until it is logged, so nothing is lost if the Mac stops halfway.
      const meal = data.find((f) => !old.includes(f) && f.name.endsWith('.meal'))
      const { data: kept } = meal ? await box.download('jobs/' + meal.name) : { data: null }
      if (kept) return json({ id: meal!.name.slice(0, -5), log: true, ...JSON.parse(await kept.text()) })
    }
    return json({})
  }

  // The JWT switch lets the public app key through, so the caller is checked here.
  const who = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, {
    headers: { Authorization: req.headers.get('Authorization') ?? '', apikey: req.headers.get('apikey') ?? '' },
  })
  const userId = who.ok ? (await who.json()).id : ''
  const allowed = (Deno.env.get('FOOD_PARSE_USERS') ?? '').split(',').map((x) => x.trim())
  if (!userId || !allowed.includes(userId)) return json({ error: 'not_allowed' }, 401)

  let body: { log?: unknown; image?: unknown; images?: unknown; transcript?: unknown; onPlate?: unknown }
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  const image = typeof body.image === 'string' ? body.image : ''
  // Every picture of the meal, the first one again included. An old app sends only `image`.
  const images = Array.isArray(body.images) ? body.images.filter((x): x is string => typeof x === 'string' && !!x).slice(0, MAX_IMAGES) : []
  const transcript = typeof body.transcript === 'string' ? body.transcript.slice(0, 2000) : ''
  const onPlate = Array.isArray(body.onPlate) ? body.onPlate.filter((x) => typeof x === 'string').slice(0, 30) : []
  if (!image && !transcript) return json({ error: 'empty' }, 400)
  if ([image, ...images].some((x) => x.length > MAX_IMAGE_B64)) return json({ error: 'image_too_big' }, 413)

  if (body.log !== undefined) {
    if (typeof body.log !== 'string' || !UUID.test(body.log) || !image) return json({ error: 'bad_id' }, 400)
    const own = await db.from('food_photos').select('id').eq('id', body.log).eq('user_id', userId).maybeSingle()
    if (own.error) return json({ error: 'queue' }, 502)
    if (!own.data) return json({ error: 'not_allowed' }, 403)
    const { error } = await put(body.log + '.meal', { image, images, transcript, onPlate })
    return error ? json({ error: 'queue' }, 502) : json({ queued: true }, 202)
  }

  const id = crypto.randomUUID()
  const { error } = await put(id + '.job', { image, transcript, onPlate })
  if (error) return json({ error: 'queue' }, 502)
  // 50 s: Safari on the iPhone gives up on a silent request at about 60 s.
  for (const end = Date.now() + 50_000; Date.now() < end; await sleep(1000)) {
    const { data } = await box.list('jobs', { search: id + '.done' })
    if (!data?.length) continue
    const res = await take(id + '.done')
    return res?.items ? json(res) : json({ error: res?.error ?? 'no_plate' }, 502)
  }
  await box.remove([`jobs/${id}.job`])
  return json({ error: 'mac_off' }, 504)
})
