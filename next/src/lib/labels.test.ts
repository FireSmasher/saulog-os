import { test } from 'node:test'
import assert from 'node:assert/strict'
import { place } from './labels.ts'

test('labels follow the food, stay inside and never cover each other', () => {
  assert.deepEqual(place([[50, 50]], [400, 400], [400, 400]), [[50, 50]])
  // a tall photo in a square box: the middle stays, the rest moves out from it
  assert.deepEqual(place([[50, 60]], [400, 800], [400, 400]), [[50, 70]])
  const many = place([[50, 50], [52, 50], [48, 51], undefined, [99, 1]], [400, 300], [375, 400])
  assert.equal(many.length, 5)
  for (const [i, a] of many.entries())
    for (const b of many.slice(i + 1)) assert.ok(Math.abs(a[0] - b[0]) >= 33 || Math.abs(a[1] - b[1]) >= 12.4, `${a} covers ${b}`)
  assert.ok(many.every(([x, y]) => x > 16 && x < 84 && y >= 12 && y <= 88))
})
