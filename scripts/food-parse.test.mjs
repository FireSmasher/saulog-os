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
export const createClient = () => ({ storage: { from: () => ({
  upload: async (p, d) => (files.set(p, { d, t: new Date().toISOString() }), { error: null }),
  download: async (p) => ({ data: files.has(p) ? new Blob([files.get(p).d]) : null }),
  remove: async (a) => (a.forEach((p) => files.delete(p)), {}),
  list: async (_, o) => ({ error: null, data: [...files].map(([p, f]) => ({ name: p.slice(5), created_at: f.t })).filter((f) => f.name.includes(o?.search ?? '')) }),
}) } })`)
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const src = readFileSync(new URL('../supabase/functions/food-parse/index.ts', import.meta.url), 'utf8')
  .replace(/npm:@supabase[^']+/, './storage.mjs')
  .replace(/WORKER_KEY = '[^']+'/, `WORKER_KEY = '${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}'`)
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
