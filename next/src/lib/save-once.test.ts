import { test } from 'node:test'
import assert from 'node:assert/strict'
import { saveAllOnce, saveOnce } from './save-once.ts'
import { toRow, type PlateItem } from './plate.ts'

// A food_logs table: the same id twice is one row.
function table() {
  const rows = new Set<string>()
  let lose = false
  return {
    rows,
    loseReply: () => (lose = true),
    save: async (id: string) => {
      rows.add(id)
      if (lose) {
        lose = false
        throw new Error('no reply')
      }
      return id
    },
  }
}
const never = () => false

test('a food tapped, the reply lost, tapped again: one row', async () => {
  const t = table()
  t.loseReply()
  await assert.rejects(saveOnce('rice', never, t.save))
  await saveOnce('rice', never, t.save)
  assert.equal(t.rows.size, 1)
})

test('two servings of the same food are two rows, also when tapped quickly', async () => {
  const t = table()
  await Promise.all([saveOnce('egg', never, t.save), saveOnce('egg', never, t.save)])
  assert.equal(t.rows.size, 2)
})

test('after a lost reply the row shows up by itself: the next tap is a second serving', async () => {
  const t = table()
  t.loseReply()
  await assert.rejects(saveOnce('milk', never, t.save))
  await saveOnce('milk', (id) => t.rows.has(id), t.save)
  assert.equal(t.rows.size, 2)
})

test('a plate logged twice after a lost reply keeps the same row ids', () => {
  const item = { key: crypto.randomUUID(), name: 'Rice', grams: 100, per100: { kcal: 130, protein: 2.7, carb: 28, fat: 0.3 }, source: 'said' } as unknown as PlateItem
  const first = toRow(item, '2026-12-14', '12:00') as { id?: string }
  assert.ok(first.id)
  assert.equal((toRow(item, '2026-12-14', '12:01') as { id?: string }).id, first.id)
})

test('a meal copied, the reply lost, copied again: the same rows; then a second copy is new', async () => {
  const rows = new Set<string>()
  let lose = true
  const save = async (ids: string[]) => {
    ids.forEach((id) => rows.add(id))
    if (lose) throw new Error('no reply')
  }
  await assert.rejects(saveAllOnce(['copy eggs', 'copy rice'], never, save))
  assert.equal(rows.size, 2)
  lose = false
  await saveAllOnce(['copy eggs', 'copy rice'], never, save)
  assert.equal(rows.size, 2)
  await saveAllOnce(['copy eggs', 'copy rice'], never, save)
  assert.equal(rows.size, 4)
})
