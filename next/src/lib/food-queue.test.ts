import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFoodQueue, type FoodDb, type FoodRow } from './food-queue.ts'

const food = (id: string, kcal = 100): FoodRow => ({ id, date: '2027-01-02', time: '08:00', name: id, grams: 100, kcal, protein: 1, carb: 1, fat: 1, is_restaurant: false, item_type: 'food', item_id: id })

function phone(old?: Map<string, string>) {
  const kept = old ?? new Map<string, string>()
  const s = { offline: false, loseReply: false, refuse: '', full: false, rows: new Map<string, FoodRow>(), pics: [] as string[] }
  const net = () => {
    if (s.offline) throw new TypeError('offline')
  }
  const db: FoodDb = {
    put: async (rows) => {
      net()
      if (rows.some((r) => r.id === s.refuse)) throw Object.assign(new Error('refused'), { code: '23502' })
      rows.forEach((r) => s.rows.set(r.id, r))
      if (s.loseReply) {
        s.loseReply = false
        throw new TypeError('reply lost')
      }
    },
    del: async (ids) => (net(), ids.forEach((id) => s.rows.delete(id))),
    pic: async (p) => (net(), void s.pics.push(p.id)),
    unsend: async (p) => (net(), void s.pics.push(p.id)),
  }
  const store = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (s.full) throw new Error('full')
      kept.set(k, v)
    },
  }
  return { s, kept, db, store, q: createFoodQueue('me', db, store) }
}
const ids = (l: { id: string }[]) => l.map((r) => r.id).sort()

test('without internet food waits, is still there after the app closes, and goes up once', async () => {
  const p = phone()
  p.s.offline = true
  assert.deepEqual(ids(await p.q.put([food('a')])), ['a'])
  await p.q.send()
  assert.equal(p.q.waiting(), 1)
  const again = createFoodQueue('me', p.db, p.store)
  assert.equal(again.waiting(), 1)
  assert.deepEqual(ids(again.over([])), ['a'])
  p.s.offline = false
  await again.send()
  assert.equal(again.waiting(), 0)
  assert.deepEqual([...p.s.rows.keys()], ['a'])
})

test('log, change and delete without internet: only the last word reaches the server', async () => {
  const p = phone()
  p.s.offline = true
  await p.q.put([food('a'), food('b')])
  await p.q.put([food('a', 250)])
  await p.q.del(['b'], [{ id: 'photo', path: 'x' }])
  assert.deepEqual(p.q.over([]).map((r) => [r.id, r.kcal]), [['a', 250]])
  p.s.offline = false
  await p.q.send()
  await p.q.send()
  assert.deepEqual([...p.s.rows.values()].map((r) => [r.id, r.kcal]), [['a', 250]])
  assert.deepEqual(p.s.pics, ['photo'])
})

test('a lost reply writes the same row again, no double', async () => {
  const p = phone()
  p.s.loseReply = true
  await p.q.put([food('a')])
  await p.q.send()
  await p.q.send()
  assert.equal(p.s.rows.size, 1)
  assert.equal(p.q.waiting(), 0)
})

test('a food the server refuses does not hold back the others', async () => {
  const p = phone()
  p.s.refuse = 'bad'
  await p.q.put([food('bad')])
  await p.q.put([food('good')])
  await p.q.send()
  await p.q.send()
  assert.deepEqual([...p.s.rows.keys()], ['good'])
  assert.equal(p.q.waiting(), 1)
})

test('food sent while a load was under way is not missing from its answer', async () => {
  const p = phone()
  let go = () => {}
  const loading = p.q.load(async () => {
    const seen = [...p.s.rows.values()] as never[]
    await new Promise<void>((r) => (go = r))
    return seen
  }, (got, over) => over(got) as never[])
  await p.q.put([food('a')])
  await p.q.send()
  assert.equal(p.s.rows.size, 1)
  go()
  assert.deepEqual(ids(await loading), ['a'])
})

test('phone full: it goes straight to the server, and says so when that fails too', async () => {
  const p = phone()
  p.s.full = true
  await p.q.put([food('a')])
  assert.equal(p.s.rows.size, 1)
  p.s.offline = true
  await assert.rejects(p.q.put([food('b')]))
})

test('another account on this phone does not see or send it', async () => {
  const p = phone()
  p.s.offline = true
  await p.q.put([food('a')])
  assert.deepEqual(createFoodQueue('other', p.db, p.store).over([]), [])
})

test('a food the server refuses can still be corrected and deleted', async () => {
  const p = phone()
  p.s.refuse = 'bad'
  await p.q.put([food('bad'), food('b')])
  await p.q.send()
  assert.deepEqual([p.q.waiting(), p.q.refused()], [1, '2027-01-02 08:00']) // he is told which meal
  p.s.refuse = ''
  await p.q.put([food('bad', 50)])
  await p.q.send()
  assert.deepEqual([p.q.waiting(), p.q.refused(), p.s.rows.get('bad')?.kcal, p.s.rows.has('b')], [0, '', 50, true])
  p.s.refuse = 'worse'
  await p.q.put([food('worse')])
  await p.q.send()
  await p.q.del(['worse'])
  await p.q.send()
  assert.deepEqual([p.q.waiting(), p.s.rows.has('worse')], [0, false])
})

test('phone full: a delete does not come back through the older save', async () => {
  const p = phone()
  p.s.offline = true
  await p.q.put([food('a')])
  await p.q.send()
  p.s.offline = false
  p.s.full = true
  await p.q.del(['a'])
  await p.q.send()
  assert.equal(p.s.rows.size, 0)
})
