import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orReload } from './fresh.ts'

test('a missing screen reloads the app once, after the unsent photo is gone', async () => {
  const kept = new Map<string, string>()
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) } })
  const gone = () => Promise.reject(new Error('404'))
  let sending = true
  let reloads = 0
  void orReload(gone, () => sending, () => reloads++, 1)
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(reloads, 0)
  sending = false
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(reloads, 1)
  await assert.rejects(orReload(gone, () => false, () => reloads++, 1)) // no loop
  assert.equal(reloads, 1)
  assert.equal(await orReload(async () => 'ok', () => true), 'ok')
})
