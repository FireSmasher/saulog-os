import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseWeight, weightTrend } from './weight.ts'

test('weight: one decimal, comma ok, silly values refused', () => {
  assert.equal(parseWeight('93,26'), 93.3)
  assert.equal(parseWeight('92.4'), 92.4)
  assert.equal(parseWeight('9'), null)
  assert.equal(parseWeight(''), null)
})

test('weight trend: last 7 days against the 7 before', () => {
  const r = (date: string, kg: number) => ({ date, time: '', kg, source: null })
  const t = weightTrend([r('2026-11-20', 94), r('2026-11-22', 93.6), r('2026-11-28', 93), r('2026-12-01', 92.6)], '2026-12-01')
  assert.equal(t.avg, 92.8)
  assert.equal(t.change, -1)
  assert.equal(t.last?.kg, 92.6)
})
