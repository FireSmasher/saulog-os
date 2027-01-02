import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSetQueue, openCard, toRow, type SetDb } from './set-queue.ts'
import type { WorkoutRow, WSet } from './buhat.ts'

// A pretend Supabase. `offline`: nothing arrives. `loseReply`: the write lands, the answer does not.
type Raw = { id: string; date: string; time: string; split: string; exercise: string; sets: unknown }
function server(rows: Raw[] = []) {
  const s = { rows: structuredClone(rows), offline: false, loseReply: false, deaf: false, hold: null as Promise<void> | null }
  const net = () => {
    if (s.offline) throw new Error('offline')
  }
  const reply = <T>(v: T): T => {
    if (s.loseReply) {
      s.loseReply = false
      throw new Error('reply lost')
    }
    return v
  }
  const db: SetDb = {
    load: async () => {
      net()
      const snap = structuredClone(s.rows)
      if (s.hold) await s.hold
      return snap.flatMap((r) => toRow(r) ?? [])
    },
    day: async (date) => {
      net()
      return structuredClone(s.rows.filter((r) => r.date === date))
    },
    insert: async (r) => {
      net()
      assert.ok(!s.rows.some((x) => x.id === r.id), 'primary key')
      s.rows.push(structuredClone({ id: r.id, date: r.date, time: r.time, split: r.split, exercise: r.exercise, sets: r.sets }))
      reply(null)
    },
    update: async (id, sets, was) => {
      net()
      if (s.deaf) return 0
      const r = s.rows.find((x) => x.id === id && JSON.stringify(x.sets) === JSON.stringify(was))
      if (r) r.sets = structuredClone(sets)
      return reply(r ? 1 : 0)
    },
    remove: async (id, was) => {
      net()
      if (s.deaf) return 0
      const n = s.rows.length
      s.rows = s.rows.filter((x) => x.id !== id || JSON.stringify(x.sets) !== JSON.stringify(was))
      return reply(n - s.rows.length)
    },
  }
  const reps = (exercise: string) => s.rows.filter((r) => r.exercise === exercise).flatMap((r) => (r.sets as WSet[]).map((x) => x.reps))
  return { s, db, reps }
}
function phone() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), keys: () => [...m.keys()] }
}
const D = '2026-12-14'
const at = (hms: string) => `${D}T${hms}+01:00`
const set = (reps: number, hms: string): WSet => ({ weight: 40, reps, at: at(hms) })
const row = (id: string, exercise: string, sets: WSet[], time = '18:00'): Raw => ({ id, date: D, time, split: 'Upper', exercise, sets })
const tap = (q: ReturnType<typeof createSetQueue>, exercise: string, s: WSet) =>
  q.log({ row: q.rows()?.find((r) => r.date === D && r.exercise === exercise) ?? null, date: D, time: '18:00', split: 'Upper', exercise, set: s })
const shown = (q: ReturnType<typeof createSetQueue>, exercise: string) =>
  (q.rows() ?? []).filter((r: WorkoutRow) => r.exercise === exercise).flatMap((r) => r.sets.map((x) => x.reps))

test('two devices: a set logged on an old list never removes the other device its set', async () => {
  const { db, reps } = server([row('r1', 'Row', [set(8, '18:00:00')])])
  const a = createSetQueue('u', db, phone())
  const b = createSetQueue('u', db, phone())
  await a.load()
  await b.load()
  await tap(a, 'Row', set(9, '18:02:00'))
  await tap(b, 'Row', set(10, '18:04:00'))
  assert.deepEqual(reps('Row'), [8, 9, 10])
  assert.deepEqual(shown(b, 'Row'), [8, 9, 10])
})

test('two devices in the same instant: both read, then both write, and no set is lost', async () => {
  const { db, reps } = server([row('r1', 'Row', [set(8, '18:00:00')])])
  let both = () => {}
  const read = new Promise<void>((r) => (both = r))
  let n = 0
  const slow: SetDb = { ...db, day: async (d) => {
    const rows = await db.day(d)
    if (++n === 2) both()
    await read
    return rows
  } }
  const [a, b] = [createSetQueue('u', slow, phone()), createSetQueue('u', slow, phone())]
  await Promise.all([a.load(), b.load()])
  await Promise.all([tap(a, 'Row', set(9, '18:02:00')), tap(b, 'Row', set(10, '18:03:00'))])
  assert.deepEqual([reps('Row'), a.waiting(), b.waiting()], [[8, 9, 10], 0, 0])
})

test('two devices: both start the same exercise, one row holds both sets', async () => {
  const { s, db, reps } = server()
  const a = createSetQueue('u', db, phone())
  const b = createSetQueue('u', db, phone())
  await a.load()
  await b.load()
  await tap(a, 'Row', set(8, '18:00:00'))
  await tap(b, 'Row', set(9, '18:02:00'))
  assert.equal(s.rows.length, 1)
  assert.deepEqual(reps('Row'), [8, 9])
  await tap(b, 'Row', set(10, '18:04:00'))
  assert.deepEqual(reps('Row'), [8, 9, 10])
})

test('a refresh that started before a save does not put the old list back, nor lose the set', async () => {
  const { s, db, reps } = server([row('r1', 'Row', [set(8, '18:00:00')])])
  const q = createSetQueue('u', db, phone())
  await q.load()
  let go = () => {}
  s.hold = new Promise((r) => (go = r))
  const slow = q.load() // the unlock refresh has read the old list, its answer is still on the way
  await tap(q, 'Row', set(9, '18:02:00'))
  go()
  await slow
  assert.deepEqual(shown(q, 'Row'), [8, 9])
  await tap(q, 'Row', set(10, '18:04:00'))
  assert.deepEqual(reps('Row'), [8, 9, 10])
})

test('an older refresh that answers last does not replace a newer one', async () => {
  const { s, db } = server([row('r1', 'Row', [set(8, '18:00:00')])])
  const q = createSetQueue('u', db, phone())
  let go = () => {}
  s.hold = new Promise((r) => (go = r))
  const old = q.load()
  s.hold = null
  ;(s.rows[0].sets as WSet[]).push(set(9, '18:02:00')) // logged on the other device
  await q.load()
  go()
  await old
  assert.deepEqual(shown(q, 'Row'), [8, 9])
})

test('lost reply on the first set, then retry: one row, one set', async () => {
  const { s, db, reps } = server()
  const q = createSetQueue('u', db, phone())
  await q.load()
  s.loseReply = true
  await tap(q, 'Row', set(8, '18:00:00')).catch(() => {})
  await q.send()
  assert.equal(s.rows.length, 1)
  assert.deepEqual(reps('Row'), [8])
  assert.equal(q.waiting(), 0)
})

test('lost reply on a later set, then retry: no double', async () => {
  const { s, db, reps } = server([row('r1', 'Row', [set(8, '18:00:00')])])
  const q = createSetQueue('u', db, phone())
  await q.load()
  s.loseReply = true
  await tap(q, 'Row', set(9, '18:02:00')).catch(() => {})
  await q.send()
  await q.send()
  assert.deepEqual(reps('Row'), [8, 9])
})

test('offline, app closed and opened again, then online: the sets show, then go up once', async () => {
  const { s, db, reps } = server()
  const store = phone()
  const q = createSetQueue('u', db, store)
  await q.load()
  s.offline = true
  await tap(q, 'Row', set(8, '18:00:00')).catch(() => {})
  await tap(q, 'Row', set(9, '18:02:00')).catch(() => {})
  const again = createSetQueue('u', db, store)
  await again.load().catch(() => {})
  assert.deepEqual(shown(again, 'Row'), [8, 9])
  assert.equal(again.waiting(), 2)
  s.offline = false
  await Promise.all([again.send(), again.send()])
  await again.load()
  assert.equal(s.rows.length, 1)
  assert.deepEqual(reps('Row'), [8, 9])
  assert.equal(again.waiting(), 0)
})

test('waiting sets belong to one user', async () => {
  const { s, db } = server()
  const store = phone()
  const q = createSetQueue('u1', db, store)
  await q.load()
  s.offline = true
  await tap(q, 'Row', set(8, '18:00:00')).catch(() => {})
  assert.ok(store.keys().length > 0)
  assert.ok(store.keys().every((k) => k.includes('u1')))
  assert.equal(createSetQueue('u1', db, store).waiting(), 1)
  assert.equal(createSetQueue('u2', db, store).waiting(), 0)
})

test('a write that changes 0 rows is not called saved', async () => {
  const { s, db, reps } = server([row('r1', 'Row', [set(8, '18:00:00')])])
  const q = createSetQueue('u', db, phone())
  await q.load()
  s.deaf = true
  await tap(q, 'Row', set(9, '18:02:00')).catch(() => {})
  assert.equal(q.waiting(), 1)
  s.deaf = false
  await q.send()
  assert.equal(q.waiting(), 0)
  assert.deepEqual(reps('Row'), [8, 9])
})

test('undo on Fly, Raise, Fly takes the second Fly set', async () => {
  const { db, reps } = server([row('f', 'Fly', [set(12, '18:00:00')], '18:00'), row('r', 'Raise', [set(15, '18:02:00')], '18:02')])
  const q = createSetQueue('u', db, phone())
  await q.load()
  await tap(q, 'Fly', set(13, '18:04:00'))
  assert.equal(q.newest(D)?.set.reps, 13)
  await q.undo(D)
  assert.deepEqual([reps('Fly'), reps('Raise')], [[12], [15]])
})

test('undo a set that is still waiting: it goes from the screen and never comes up', async () => {
  const { s, db } = server([row('f', 'Fly', [set(12, '18:00:00')])])
  const q = createSetQueue('u', db, phone())
  await q.load()
  s.offline = true
  await tap(q, 'Raise', set(15, '18:02:00')).catch(() => {})
  await q.undo(D).catch(() => {})
  assert.deepEqual([shown(q, 'Fly'), shown(q, 'Raise')], [[12], []])
  s.offline = false
  await q.send()
  await q.load()
  assert.deepEqual([shown(q, 'Fly'), shown(q, 'Raise')], [[12], []])
  assert.equal(s.rows.length, 1)
})

test('old sets without an id: undo with a lost reply removes one, not two', async () => {
  const plain = { weight: 40, reps: 8 }
  const { s, db, reps } = server([row('r1', 'Row', [plain, plain, plain])])
  const q = createSetQueue('u', db, phone())
  await q.load()
  s.loseReply = true
  await q.undo(D).catch(() => {})
  await q.send()
  assert.deepEqual(reps('Row'), [8, 8])
})

test('a set logged while the by-hand card is open stays when the card is saved', async () => {
  const { db, reps } = server([row('r1', 'Row', [set(8, '18:00:00'), { weight: 40, reps: 9 }])])
  const q = createSetQueue('u', db, phone())
  await q.load()
  const opened = q.rows()![0]
  await tap(q, 'Row', set(10, '18:04:00'))
  // On the card: the first set corrected to 7, the second left alone.
  await q.saveCard({
    row: opened, opened: opened.sets, date: D, time: '18:05', split: 'Upper', exercise: 'Row',
    next: [{ weight: 40, reps: 7, at: at('18:00:00'), from: 0 }, { weight: 40, reps: 9, from: 1 }],
  })
  assert.deepEqual(reps('Row'), [7, 9, 10])
})

test('the by-hand card opened on an empty exercise adds to a set logged meanwhile', async () => {
  const { s, db, reps } = server()
  const q = createSetQueue('u', db, phone())
  await q.load()
  await tap(q, 'Row', set(8, '18:00:00'))
  await q.saveCard({ row: null, opened: [], date: D, time: '18:05', split: 'Upper', exercise: 'Row', next: [{ weight: 40, reps: 9, at: at('18:05:00') }] })
  assert.equal(s.rows.length, 1)
  assert.deepEqual(reps('Row'), [8, 9])
})

test('the by-hand card: all sets removed takes the row away, fields it does not know stay', async () => {
  const { s, db } = server([row('r1', 'Row', [{ weight: 40, reps: 8, rpe: 9 } as WSet]), row('r2', 'Fly', [{ weight: 10, reps: 12 }])])
  const q = createSetQueue('u', db, phone())
  await q.load()
  const [r1, r2] = q.rows()!
  await q.saveCard({ row: r1, opened: r1.sets, date: D, time: '18:05', split: 'Upper', exercise: 'Row', next: [{ weight: 40, reps: 9, from: 0 }] })
  await q.saveCard({ row: r2, opened: r2.sets, date: D, time: '18:05', split: 'Upper', exercise: 'Fly', next: [] })
  assert.deepEqual(s.rows.map((r) => r.exercise), ['Row'])
  const [x] = s.rows[0].sets as Record<string, unknown>[]
  assert.deepEqual([x.weight, x.reps, x.rpe], [40, 9, 9])
})

test('a cardio row of the same name is never written over', async () => {
  const cardio = { ...row('c', 'Row', []), sets: { minutes: 20 } }
  const { s, db } = server([cardio])
  const q = createSetQueue('u', db, phone())
  await q.load()
  await tap(q, 'Row', set(8, '18:00:00'))
  assert.deepEqual(s.rows[0], cardio)
  assert.equal(s.rows.length, 2)
})

test('the id of a set is kept when a row is read, old sets read without one', () => {
  const r = toRow({ id: 'r1', date: D, time: '18:00', split: 'Upper', exercise: 'Row', sets: [{ weight: '40', reps: 8, id: 's1', at: at('18:00:00') }, { weight: 40, reps: 8 }] })
  assert.deepEqual(r!.sets, [{ weight: 40, reps: 8, at: at('18:00:00'), id: 's1' }, { weight: 40, reps: 8 }])
})

test('the by-hand card opened a second time keeps the assisted sign', () => {
  const row: WorkoutRow = { id: 'r1', date: D, time: '18:00', split: 'Pull', exercise: 'Pull-Up', sets: [{ weight: -20, reps: 8 }] }
  openCard(row, 'Pull-Up')
  const again = openCard(row, 'Pull-Up') // kg on the card and the switch come together every time
  const saved = again.sets.map((d) => (again.assisted ? -Math.abs(Number(d.w)) : Number(d.w)))
  assert.deepEqual(saved, [-20])
})

test('the by-hand card on a new exercise: the name decides the switch', () => {
  assert.equal(openCard(null, 'Assisted Dip').assisted, true)
  assert.equal(openCard(null, 'Dip').assisted, false)
  assert.deepEqual(openCard(null, 'Dip').sets, [{ w: '', r: '' }])
})

test('the workout days know of sets that wait, and of a day he took back', async () => {
  const { s, db } = server()
  const q = createSetQueue('u', db, phone())
  await q.load()
  s.offline = true
  const place = { date: D, time: '10:00', split: 'Push-ups', exercise: 'Push-Ups' }
  await q.log({ ...place, row: null, set: { weight: 0, reps: 20 } })
  assert.deepEqual(q.days(['2026-12-13']), ['2026-12-13', D])
  // Sent while a load was on its way: that load does not have the day.
  s.offline = false
  await q.send()
  assert.equal(q.waiting(), 0)
  assert.deepEqual(q.days([]), [D])
  s.offline = true
  const row = q.rows()![0]
  await q.saveCard({ ...place, row, opened: row.sets, next: [] })
  assert.deepEqual(q.days(['2026-12-13', D]), ['2026-12-13'])
})
