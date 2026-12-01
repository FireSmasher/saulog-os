import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fullDate } from './dates.ts'

test('dates written out in full', () => {
  assert.equal(fullDate('2026-12-01'), 'Tuesday, 1 December 2026')
  assert.equal(fullDate('2026-09-10'), 'Thursday, 10 September 2026')
  assert.equal(fullDate('nonsense'), 'nonsense')
})
