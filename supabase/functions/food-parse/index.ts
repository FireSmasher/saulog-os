// Supabase Edge Function: food-parse. Passes a meal photo and/or what he said to his Mac,
// where scripts/food-worker.mjs reads it with a local model (free), and returns the draft.
// Never logs anything itself: the app shows the draft and he taps Log.
// Deploy: Supabase dashboard > Edge Functions > food-parse > Code. Keep JWT check ON.
// Secret: FOOD_PARSE_USERS (user ids that may call it, comma separated).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0'

// Public half of the key on his Mac. Not a secret: it can only check, not sign.
const WORKER_KEY = 'MCowBQYDK2VwAyEAbHFiwNGfaPu/9T9OEFStYS6UJbNc3BQivrrxwG5syrE='
const MAX_IMAGE_B64 = 2_500_000
const STALE_MS = 120_000

const CORS = {
  'Access-Control-Allow-Origin': 'https://firesmasher.github.io',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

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
  const put = (name: string, data: unknown) =>
    box.upload('jobs/' + name, JSON.stringify(data), { contentType: 'application/json', cacheControl: '0' })
  const take = async (name: string) => {
    const { data } = await box.download('jobs/' + name)
    await box.remove(['jobs/' + name])
    return data ? JSON.parse(await data.text()) : null
  }

  const raw = await req.text()
  const sig = req.headers.get('x-worker-sig')
  if (sig) {
    if (!(await fromWorker(sig, req.headers.get('x-worker-ts') ?? '', raw))) return json({ error: 'not_allowed' }, 401)
    const msg = JSON.parse(raw)
    if (msg.done) {
      if (!/^[0-9a-f-]{36}$/.test(msg.done)) return json({ error: 'bad_id' }, 400)
      const { error } = await put(msg.done + '.done', { items: msg.items, error: msg.error, model: msg.model })
      return error ? json({ error: error.message }, 502) : json({ ok: true })
    }
    // Hold the line open so the Mac asks about once a minute, not every second.
    for (const end = Date.now() + 50_000; Date.now() < end; await sleep(2000)) {
      const { data, error } = await box.list('jobs')
      if (error) return json({ error: error.message }, 502)
      const old = data.filter((f) => Date.now() - Date.parse(f.created_at) > STALE_MS)
      if (old.length) await box.remove(old.map((f) => 'jobs/' + f.name))
      const next = data.find((f) => !old.includes(f) && f.name.endsWith('.job'))
      const job = next && (await take(next.name))
      if (job) return json({ id: next.name.slice(0, -4), ...job })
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

  let body: { image?: unknown; transcript?: unknown; onPlate?: unknown }
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  const image = typeof body.image === 'string' ? body.image : ''
  const transcript = typeof body.transcript === 'string' ? body.transcript.slice(0, 2000) : ''
  const onPlate = Array.isArray(body.onPlate) ? body.onPlate.filter((x) => typeof x === 'string').slice(0, 30) : []
  if (!image && !transcript) return json({ error: 'empty' }, 400)
  if (image.length > MAX_IMAGE_B64) return json({ error: 'image_too_big' }, 413)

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
