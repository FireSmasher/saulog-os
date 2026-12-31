import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shared } from './shared.ts'
import { loadStill } from './fresh.ts'
import { storedSession } from './user-store.ts'

test('a page opened later sees the change too, a closed one hears nothing', () => {
  const s = shared(1)
  let first = 0
  let second = 0
  const close = s.subscribe(() => first++)
  s.subscribe(() => second++)
  close()
  s.set(2)
  assert.deepEqual([s.get(), first, second], [2, 0, 1])
})

test('a food saved during a load makes it load again', async () => {
  let changes = 0
  let loads = 0
  const got = await loadStill(async () => {
    if (++loads === 1) changes++
    return loads
  }, () => changes)
  assert.equal(got, 2)
})

test('the kept sign-in: his, or nothing', () => {
  const at = (v: string | null) => storedSession({ getItem: () => v })
  assert.equal(at('{"user":{"id":"me"}}')?.user.id, 'me')
  for (const v of [null, '{}', 'broken', '{"user":{}}']) assert.equal(at(v), null)
})
