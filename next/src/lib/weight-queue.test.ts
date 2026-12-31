import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readList, sendWaitingWeights, waitingWeights, writeList } from './weight-queue.ts'
import { userKey } from './user-store.ts'

function phone() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}
const w = (time: string, kg: number) => ({ date: '2027-01-02', time, kg, source: 'app' })
const WAIT = userKey('weight-pending', 'u')

test('weights wait without internet, go up in order and stay on the card', async () => {
  const p = phone()
  writeList(WAIT, [w('08:00', 92), w('09:00', 91.8)], p)
  await sendWaitingWeights('u', async () => { throw new Error('offline') }, p)
  assert.equal(waitingWeights('u', p), 2)
  const sent: number[] = []
  await sendWaitingWeights('u', async (x) => void sent.push(x.kg), p)
  assert.deepEqual(sent, [92, 91.8])
  assert.equal(waitingWeights('u', p), 0)
  assert.equal(readList(userKey('weights', 'u'), p).length, 2)
})

test('a weight corrected while the old one is on its way still goes up', async () => {
  const p = phone()
  writeList(WAIT, [w('08:00', 92)], p)
  await sendWaitingWeights('u', async () => writeList(WAIT, [w('08:00', 91)], p), p)
  assert.deepEqual(readList(WAIT, p).map((x) => x.kg), [91])
})
