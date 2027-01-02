import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import { guardFetch, notSetUp } from './guard-fetch.ts'

const REST = 'https://x.supabase.co/rest/v1/food_logs'
const as = (t: string) => ({ headers: { Authorization: `Bearer ${t}` } })

test('without his own sign-in nothing is asked or deleted', async () => {
  const calls: string[] = []
  const go = guardFetch('key', (async (u: string) => (calls.push(u), new Response('[]'))) as typeof fetch)
  await assert.rejects(go(REST, as('key')))
  await assert.rejects(go(REST, { method: 'DELETE' }))
  assert.deepEqual(calls, [])
  await go(REST, as('his'))
  await go('https://x.supabase.co/auth/v1/token', as('key')) // signing in is allowed
  assert.equal(calls.length, 2)
})

test('a call that hangs gives up, photos later than the rest', async () => {
  const signals: (AbortSignal | null | undefined)[] = []
  const hang = ((_: string, i?: RequestInit) => {
    signals.push(i?.signal)
    return new Promise((_, no) => i?.signal?.addEventListener('abort', () => no(i.signal!.reason)))
  }) as typeof fetch
  const alive = setTimeout(() => {}, 1000)
  await assert.rejects(guardFetch('key', hang, 5)(REST, as('his')))
  const photo = guardFetch('key', hang, 5)('https://x.supabase.co/functions/v1/food-parse', as('his'))
  await new Promise((r) => setTimeout(r, 15))
  assert.equal(signals[1]?.aborted, false)
  await assert.rejects(photo)
  clearTimeout(alive)
})

test('a read that hangs is asked once, not four times', async () => {
  let calls = 0
  const hang = ((_: string, i?: RequestInit) => {
    calls++
    return new Promise((_, no) => i?.signal?.addEventListener('abort', () => no(i.signal!.reason)))
  }) as typeof fetch
  const db = createClient('https://x.supabase.co', 'key', { accessToken: async () => 'his', global: { fetch: guardFetch('key', hang, 5) } })
  const alive = setTimeout(() => {}, 5000)
  const { error } = await db.from('food_logs').select('id')
  clearTimeout(alive)
  assert.ok(error)
  assert.equal(calls, 1)
})

test('only a table that is not set up counts as empty', () => {
  assert.ok(notSetUp({ code: '42P01' }) && notSetUp({ code: 'PGRST205' }))
  for (const e of [{ code: '57014' }, { code: '53300' }, { code: 'PGRST002' }, { code: 'PGRST303' }, { code: '' }, { code: 20 }, new TypeError('Failed to fetch'), new Error('Signed out'), null]) assert.equal(notSetUp(e), false)
})
