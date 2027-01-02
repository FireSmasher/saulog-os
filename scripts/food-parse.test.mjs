// node --test scripts/food-parse.test.mjs   Function and Mac key together, with stand-in storage, sign-in and model.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { generateKeyPairSync, sign } from 'node:crypto'
import { tmpdir } from 'node:os'
import { stripTypeScriptTypes } from 'node:module'
import { picturesOf } from '../next/src/lib/photo-time.ts'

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
    select: () => q, gte: () => q, lte: () => q, order: () => q, limit: () => q,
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
  list: async (d, o) => ({ error: null, data: [...files].filter(([p]) => p.startsWith(d + '/')).map(([p, f]) => ({ name: p.slice(d.length + 1), created_at: f.t })).filter((f) => f.name.includes(o?.search ?? '')) }),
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
  assert.equal((await post(me, { image: 'abc', images: ['abc', 'close', 7, ''], transcript: 'It is nasi lemak.', log: id })).status, 202)
  const both = await (await mac({ next: true })).json()
  assert.deepEqual([both.id, both.images, both.transcript], [id, ['abc', 'close'], 'It is nasi lemak.'])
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
  const photo = (n, min, image) => ({ id: `${n}1111111-2222-4333-8444-555555555555`, ms: 1e12 + min * 60_000, date: '2026-12-29', time: new Date(13 * 3600_000 + min * 60_000).toISOString().slice(11, 16), image })
  const state = { seen: {} }
  const sent = [], together = []
  // The close-up is photo 1 here, the whole table photo 2.
  const read = async ({ image, images }) => {
    if (images) together.push(images.length)
    return { items: images || image.startsWith(btoa('foo')) ? items : [], main: images ? 1 : 0 }
  }
  const send = async (m) => (sent.push(m), (await mac(m)).json())
  const same = async (items) => items
  const at = (min) => 1e12 + min * 60_000
  const close = photo(2, 1, btoa('foo1')), table = photo(3, 5, btoa('foo2')), later = photo(4, 60, btoa('foo3'))

  // Too early: he may still take a close-up. Only the selfie is done with.
  await look([photo(1, 0, btoa('selfie')), close], state, read, same, send, at(6))
  assert.deepEqual([sent.length, Object.keys(state.seen).length], [0, 1])

  // Whole table and close-up: read together, one question, with the picture of the whole table.
  await look([table, later, close], state, read, same, send, at(65))
  assert.deepEqual(together, [2])
  assert.deepEqual(sent.map((m) => [m.meal.id[0], m.meal.image, m.meal.more]), [['2', table.image, [close.image]]])
  // Both pictures are kept, and the row names both.
  const { path } = t.food_photos[0]
  assert.match(path, /-x2\.jpg$/)
  assert.deepEqual(picturesOf(path).map((p) => files.has(p)), [true, true])
  await look([later], state, read, same, send, at(90))
  assert.deepEqual(sent.map((m) => m.meal.id[0]), ['2', '4'])

  // The same rice an hour later is a question, never a silent second plate.
  const note = (id) => JSON.parse(files.get(`me/drafts/${id}.json`).d)[0].notes
  assert.match(note(later.id), /\| double 0 59 13:01 \S+ Rice$/)

  // A late close-up is compared with what the Mac saw before: sure, so the app leaves it out and says so.
  const { foods, photos } = await (await mac({ before: { id: photo(6, 8).id, date: '2026-12-29', time: '13:08' } })).json()
  assert.deepEqual([foods.map((f) => [f.name, f.time, f.apart, f.photo]), photos.map((p) => p.time)], [[['Rice', '13:01', 7, true]], ['13:01', '14:00']])
  await look([close, later, photo(6, 8, btoa('foo4'))], state, read, async (l) => l.map((f) => ({ ...f, same: { id: foods[0].id, answer: 'same' } })), send, at(120))
  assert.equal(sent.length, 3)
  assert.deepEqual(t.food_photos.map((r) => [r.user_id, r.time, r.log_ids.length]), [['me', '13:01', 0], ['me', '14:00', 0], ['me', '13:08', 0]])
  assert.match(note(photo(6, 8).id), /\| double 1 7 13:01 /)
  assert.equal(files.size, 7)
  assert.equal(t.food_logs.length, 0)

  // The model fails on one photo: it comes again next hour, and the others still go through.
  const bad = photo(5, 200, btoa('slow'))
  await look([bad, photo(7, 300, btoa('foo5'))], state, async (m) => { if (m.image === bad.image) throw new Error('slow'); return read(m) }, same, send, at(400))
  assert.equal(state.seen[bad.id], undefined)

  // One photo of a meal fails: the whole meal waits for it, but not for ever. Each meal sent is saved at once.
  const half = { seen: {} }, pair = [photo(8, 0, btoa('foo8')), photo(9, 3, btoa('foo9'))]
  const went = []
  let broken = true, saves = 0
  const flaky = async (m) => { if (broken && m.image === pair[1].image) throw new Error('fetch failed'); return read(m) }
  const run = () => look(pair, half, flaky, same, async (m) => went.push(m.meal.id[0]), at(60), () => saves++)
  await run()
  assert.deepEqual([went, half.seen], [[], {}])
  broken = false
  await run()
  assert.deepEqual([went, Object.keys(half.seen).length, saves, half.tries], [['8'], 2, 1, {}])
  broken = true
  half.seen = {}
  for (let i = 0; i < 5; i++) await run()
  assert.deepEqual([went, Object.keys(half.seen).length], [['8', '8'], 1])
  assert.deepEqual(sent.map((m) => m.meal.id[0]), ['2', '4', '6', '7'])
  assert.equal((await mac({ meal: { ...bad, date: '../x', items } })).status, 400)

  // More photos than fit in one meal: none is left out. And the server knows his answers.
  sent.length = together.length = 0
  await look(Array.from({ length: 10 }, (_, i) => photo((10 + i).toString(16), 600 + i, btoa('foo' + i))), state, read, same, send, at(900))
  assert.deepEqual([together, sent.length], [[8, 2], 2])
  files.set('me/doubles/1-a.json', { d: JSON.stringify([{ name: 'Rice', as: 'Rice', apart: 9, same: true, at: 1 }]), t: '' })
  const told = await (await mac({ before: { id: bad.id, date: '2026-12-29', time: '16:20' } })).json()
  assert.deepEqual(told.lessons.map((l) => l.name), ['Rice'])
})

test('no connection: the Mac asks again, a refusal it does not repeat', async () => {
  const home = process.env.HOME, real = globalThis.fetch
  const own = dir + '/Library/Application Support/saulog-food'
  mkdirSync(own, { recursive: true })
  writeFileSync(own + '/worker.pem', privateKey.export({ type: 'pkcs8', format: 'pem' }))
  process.env.HOME = dir
  let tries = 0
  const line = (gaps, status = 200) => ((tries = 0), (globalThis.fetch = async () => {
    if (tries++ < gaps) throw new TypeError('fetch failed')
    return Response.json({ ok: true }, { status })
  }))
  try {
    const { call } = await import('./food-worker.mjs?retry')
    line(2)
    assert.deepEqual([await call({ next: true }, 1), tries], [{ ok: true }, 3])
    line(9)
    await assert.rejects(call({ next: true }, 1), /fetch failed/)
    assert.equal(tries, 3)
    line(0, 502)
    await assert.rejects(call({ next: true }, 1), /supabase 502/)
    assert.equal(tries, 1)
  } finally {
    process.env.HOME = home
    globalThis.fetch = real
  }
})

test('a model that is not running is no try, a bad answer is: then he is told', async () => {
  const { handle } = await import('./food-worker.mjs')
  const job = { id: 'a', log: true, image: 'x' }, failed = {}, sent = []
  const send = async (m) => sent.push(m)
  const off = async () => { throw new TypeError('fetch failed') }
  for (let i = 0; i < 9; i++) await assert.rejects(handle(job, failed, off, null, send))
  const bad = async () => { throw new SyntaxError('no JSON') }
  await assert.rejects(handle(job, failed, bad, null, send))
  await assert.rejects(handle(job, failed, bad, null, send))
  assert.deepEqual([sent, failed], [[], { a: 2 }])
  await handle(job, failed, bad, null, send)
  assert.match(sent[0].error, /no JSON/)
  await handle({ id: 'b', image: 'x' }, failed, off, null, send) // he is looking at the app: told at once
  assert.equal(sent[1].done, 'b')
})

test('the Mac was off for more than a day: the days nobody looked at are kept for a week', async () => {
  const { gapOf } = await import('./food-photos.mjs')
  const H = 3600_000, now = 1000 * H
  assert.equal(gapOf({ seen: {} }, now), undefined)
  assert.equal(gapOf({ ran: now - 20 * H }, now), undefined)
  const gap = gapOf({ ran: now - 40 * H }, now)
  assert.deepEqual(gap, { from: now - 40 * H, to: now - 24 * H })
  assert.deepEqual(gapOf({ ran: now, gap }, now + H), gap)
  assert.equal(gapOf({ ran: now + 200 * H, gap }, now + 200 * H), undefined)
})
