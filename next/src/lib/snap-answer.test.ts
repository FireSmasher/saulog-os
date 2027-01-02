import { test } from 'node:test'
import assert from 'node:assert/strict'
import { no, yes, type SnapDb } from './snap-answer.ts'
import type { FoodLog } from './day.ts'
import type { DraftRow } from './plate.ts'

const row = (id: string, grams: number) => ({ id, name: 'Rice', grams }) as unknown as DraftRow & FoodLog
function server(photo: string[] | null, foods: (DraftRow & FoodLog)[] = []) {
  const s = { photo, foods: new Map(foods.map((f) => [f.id, f])) }
  const db: SnapDb = {
    logs: async () => s.photo,
    rows: async (ids) => ids.flatMap((id) => s.foods.get(id) ?? []),
    put: async (rows) => rows.map((r) => (s.foods.set(r.id, r as DraftRow & FoodLog), r as DraftRow & FoodLog)),
    mark: async (_id, logs) => void (s.photo = logs),
    drop: async () => (s.photo?.length === 0 ? ((s.photo = null), true) : false),
  }
  return { s, db }
}

test('a photo that waits is logged once', async () => {
  const { s, db } = server([])
  assert.equal((await yes(db, 'p', [row('a', 200)], false)).by, 'here')
  assert.deepEqual(s.photo, ['a'])
  assert.equal((await yes(db, 'p', [row('a', 200)], false)).by, 'elsewhere')
  assert.equal(s.foods.size, 1)
})

test('a weight he corrected on another phone stays, the old draft does not write over it', async () => {
  const { s, db } = server(['a'], [row('a', 150)])
  const r = await yes(db, 'p', [row('a', 300)], true)
  assert.deepEqual([r.by, r.rows[0].grams, s.foods.get('a')!.grams], ['elsewhere', 150, 150])
})

test('a meal he removed on another phone does not come back', async () => {
  const { s, db } = server(null)
  assert.deepEqual(await yes(db, 'p', [row('a', 300)], false), { rows: [], by: 'gone' })
  assert.equal(s.foods.size, 0)
})

test('a try that was cut off after saving the foods ends well and keeps his correction', async () => {
  const { s, db } = server([], [row('a', 150)])
  const r = await yes(db, 'p', [row('a', 300), row('b', 50)], false)
  assert.deepEqual([r.by, s.foods.get('a')!.grams, s.foods.get('b')!.grams, s.photo], ['here', 150, 50, ['a', 'b']])
})

test('No on a photo whose meal is logged keeps the photo and says so', async () => {
  const logged = server(['a'], [row('a', 150)])
  assert.equal(await no(logged.db, 'p'), false)
  assert.deepEqual(logged.s.photo, ['a'])
  assert.equal(await no(server([]).db, 'p'), true)
  assert.equal(await no(server(null).db, 'p'), true)
})
