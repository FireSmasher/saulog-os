import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newWeighIn, parseWeight, sendWeight, weightTrend } from './weight.ts'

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

test('the weight form takes the day and time of the tap, not of when the app opened', () => {
  newWeighIn(new Date('2026-12-14T07:00:00'))
  assert.deepEqual(newWeighIn(new Date('2026-12-15T20:15:00')), { date: '2026-12-15', time: '20:15' })
})

test('two weigh-ins on one day: one that cannot be stored is not called saved', async () => {
  // The table before the 1 Dec SQL: no time column, one row per day.
  const table = new Map<string, number>()
  const upsert = async (row: Record<string, unknown>, onConflict: string) => {
    if (onConflict.includes('time')) return new Error('no column time')
    table.set(String(row.date), Number(row.kg))
    return null
  }
  let saved = 0
  for (const w of [{ time: '07:00', kg: 93.2 }, { time: '21:00', kg: 94.1 }]) {
    await sendWeight(upsert, 'me', { date: '2026-12-14', source: 'app', ...w }).then(() => saved++, () => {})
  }
  assert.equal(saved, table.size)
})

test('a weigh-in is sent whole, one row per day and time', async () => {
  const sent: unknown[] = []
  await sendWeight(async (row, on) => (sent.push(row, on), null), 'me', { date: '2026-12-14', time: '07:00', kg: 93.2, source: null })
  assert.deepEqual(sent, [{ user_id: 'me', date: '2026-12-14', time: '07:00', kg: 93.2, source: 'app' }, 'user_id,date,time'])
})
