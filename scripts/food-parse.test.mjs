// node --test scripts/food-parse.test.mjs   Function and Mac key together, with stand-in storage, sign-in and model.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { generateKeyPairSync, sign } from 'node:crypto'
import { tmpdir } from 'node:os'
import { stripTypeScriptTypes } from 'node:module'

const files = (globalThis.files = new Map())
const dir = mkdtempSync(tmpdir() + '/food-parse-')
writeFileSync(dir + '/storage.mjs', `const files = globalThis.files
const tables = (globalThis.tables = { food_photos: [], food_logs: [] })
const from = (t) => {
  const tests = []
  const run = () => {
    const hit = tables[t].filter((r) => tests.every(([k, v]) => r[k] === v))
    return { data: hit, error: null }
  }
  const q = {
    select: () => q, gte: () => q, order: () => q, limit: () => q,
    eq: (k, v) => (tests.push([k, v]), q),
    upsert: async (r) => (tables[t].some((x) => x.id === r.id) || tables[t].push({ log_ids: [], ...r }), { error: null }),
    maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
    then: (ok) => ok(run()),
  }
  return q
}
export const createClient = () => ({ from, storage: { from: () => ({
  upload: async (p, d) => globalThis.boxDown ? { error: { message: 'down' } } : (files.set(p, { d, t: new Date().toISOString() }), { error: null }),
  download: async (p) => ({ data: files.has(p) ? new Blob([files.get(p).d]) : null }),
  remove: async (a) => (a.forEach((p) => files.delete(p)), {}),
  list: async (_, o) => ({ error: null, data: [...files].map(([p, f]) => ({ name: p.slice(5), created_at: f.t })).filter((f) => f.name.includes(o?.search ?? '')) }),
}) } })`)
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const src = readFileSync(new URL('../supabase/functions/food-parse/bundled.ts', import.meta.url), 'utf8')
  .replace(/npm:@supabase[^'"]+/, './storage.mjs')
  .replace(/WORKER_KEY = (['"])[^'"]+\1/, `WORKER_KEY = '${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}'`)
writeFileSync(dir + '/f.mjs', stripTypeScriptTypes(src))
let handler
const env = { SUPABASE_URL: 'http://x', SUPABASE_SERVICE_ROLE_KEY: 'k', FOOD_PARSE_USERS: 'me' }
globalThis.Deno = { env: { get: (k) => env[k] }, serve: (f) => (handler = f) }
globalThis.fetch = async (_, o) =>
  o.headers.Authorization === 'Bearer me' ? Response.json({ id: 'me' }) : new Response('', { status: 401 })
await import(dir + '/f.mjs')

const post = (headers, body) => handler(new Request('http://f', { method: 'POST', headers, body: JSON.stringify(body) }))
const mac = (body, ts = Date.now(), said = body) =>
  post({ 'x-worker-ts': String(ts), 'x-worker-sig': sign(null, Buffer.from(ts + '.' + JSON.stringify(said)), privateKey).toString('base64') }, body)

test('strangers, old and altered signatures are refused', async () => {
  assert.equal((await post({ Authorization: 'Bearer x' }, { transcript: 'rice' })).status, 401)
  assert.equal((await mac({ next: true }, Date.now() - 120_000)).status, 401)
  assert.equal((await mac({ next: true }, Date.now(), { next: false })).status, 401)
  assert.equal((await mac({ done: '../x', items: [] })).status, 400)
})

test('a photo goes to the Mac and the plate comes back, nothing is left behind', async () => {
  files.set('jobs/old.job', { d: '{}', t: new Date(Date.now() - 200_000).toISOString() })
  const app = post({ Authorization: 'Bearer me' }, { image: 'abc' })
  const job = await (await mac({ next: true })).json()
  assert.equal(job.image, 'abc')
  await mac({ done: job.id, items: [{ name: 'Rice' }], model: 'm' })
  assert.equal((await (await app).json()).items[0].name, 'Rice')
  assert.equal(files.size, 0)
})

test('camera meal: a draft for his Yes, nothing logged, kept when saving fails', async () => {
  const id = '11111111-2222-4333-8444-555555555555'
  const other = '99999999-2222-4333-8444-555555555555'
  const t = globalThis.tables
  t.food_photos.push({ id, user_id: 'me', date: '2026-12-29', time: '13:00', log_ids: [] }, { id: other, user_id: 'you' })
  const me = { Authorization: 'Bearer me' }
  assert.equal((await post(me, { image: 'abc', log: other })).status, 403)
  assert.equal((await post(me, { image: 'abc', log: '../x' })).status, 400)
  assert.equal((await post(me, { image: 'abc', log: id })).status, 202)
  const job = await (await mac({ next: true })).json()
  assert.deepEqual([job.id, job.log, job.image], [id, true, 'abc'])
  const items = [{ name: 'Rice', grams: 200, grams_said: false, kcal_100g: 130, protein_100g: 3, carb_100g: 28, fat_100g: 0.3 }]
  globalThis.boxDown = true
  assert.equal((await mac({ done: id, log: true, items })).status, 502)
  assert.ok(files.has(`jobs/${id}.meal`))
  globalThis.boxDown = false
  assert.equal((await (await mac({ next: true })).json()).id, id)
  await mac({ done: id, log: true, items })
  assert.deepEqual([...files.keys()], [`me/drafts/${id}.json`])
  assert.deepEqual(JSON.parse(files.get(`me/drafts/${id}.json`).d).map((r) => [r.date, r.time, r.kcal]), [['2026-12-29', '13:00', 260]])
  assert.equal(t.food_logs.length, 0)
})

test('camera photos: food is sent once as an open question, the rest never leaves the Mac', async () => {
  const { look } = await import('./food-photos.mjs')
  files.clear()
  const t = globalThis.tables
  t.food_photos.length = t.food_logs.length = 0
  const items = [{ name: 'Rice', grams: 200, grams_said: false, kcal_100g: 130, protein_100g: 3, carb_100g: 28, fat_100g: 0.3 }]
  const photo = (n, min, image) => ({ id: `${n}1111111-2222-4333-8444-555555555555`, ms: 1e12 + min * 60_000, date: '2026-12-29', time: '13:00', image })
  const state = { seen: {}, lastFood: 0 }
  const sent = []
  const read = async ({ image }) => (image === btoa('food') ? items : [])
  const send = async (m) => (sent.push(m), (await mac(m)).json())
  for (const p of [photo(1, 0, btoa('selfie')), photo(2, 1, btoa('food')), photo(2, 1, btoa('food')), photo(3, 5, btoa('food')), photo(4, 60, btoa('food'))])
    await look(p, state, read, send)
  assert.deepEqual(sent.map((m) => m.meal.id[0]), ['2', '4'])
  assert.deepEqual(t.food_photos.map((r) => [r.user_id, r.time, r.log_ids.length]), [['me', '13:00', 0], ['me', '13:00', 0]])
  assert.equal(files.size, 4)
  assert.equal(t.food_logs.length, 0)
  const bad = photo(5, 200, btoa('food'))
  await assert.rejects(look(bad, state, async () => { throw new Error('slow') }, send))
  assert.equal(state.seen[bad.id], undefined)
  assert.equal((await mac({ meal: { ...bad, date: '../x', items } })).status, 400)
})
