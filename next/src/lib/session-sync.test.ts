import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clockActive, clockPaused, type Clock, type WorkoutRow } from './buhat.ts'
import { closeClock, createSessionQueue, finishClock, mergeSession, resumeClock, sessionFields, workoutDay, type SessionRow } from './session-sync.ts'
import { workoutRunning } from './workout-running.ts'

const at = (s: string) => Date.parse(s)
const D = '2026-12-14'
const clock = (over: Partial<Clock> = {}): Clock => ({ date: D, start: at(`${D}T18:00:00`), paused: 0, pauseAt: null, end: null, ...over })
const row = (sets: WorkoutRow['sets'], split = 'Upper'): WorkoutRow => ({ id: 'r', date: D, time: '18:00', split, exercise: 'Fly', sets })
const server = (over: Partial<SessionRow> = {}): SessionRow => ({ date: D, split: 'Upper', started_at: `${D}T17:00:00+00:00`, finished_at: null, active_seconds: 1800, paused_seconds: 0, added_exercises: [], ...over })

// ---- B1: after midnight ----
test('a workout over midnight stays on its own day until Finish or 04:00', () => {
  const c = clock({ start: at(`${D}T23:30:00`) })
  assert.equal(workoutDay(c, new Date('2026-12-15T00:20:00')), D)
  assert.equal(workoutDay(c, new Date('2026-12-15T04:00:00')), '2026-12-15')
  assert.equal(workoutDay({ ...c, end: at('2026-12-15T00:30:00') }, new Date('2026-12-15T00:31:00')), '2026-12-15')
  assert.equal(workoutDay({ ...c, date: '2026-12-12' }, new Date('2026-12-15T00:20:00')), '2026-12-15') // two days old: forgotten
  assert.equal(workoutDay(null, new Date('2026-12-15T00:20:00')), '2026-12-15')
})

test('after midnight the app still opens on the running workout', () => {
  const raw = JSON.stringify(clock({ start: at(`${D}T23:30:00`) }))
  assert.equal(workoutRunning(new Date('2026-12-15T00:20:00'), raw), true)
  assert.equal(workoutRunning(new Date('2026-12-15T07:00:00'), raw), false)
})

// ---- R8: Finish while paused ----
test('Finish while paused, then Resume: the pause is counted once', () => {
  let c = clock({ pauseAt: at(`${D}T18:20:00`) })
  c = finishClock(c, at(`${D}T18:30:00`))
  assert.equal(clockActive(c, at(`${D}T19:00:00`)), 20 * 60_000)
  c = resumeClock(c, at(`${D}T18:40:00`))
  assert.equal(clockActive(c, at(`${D}T19:00:00`)), 40 * 60_000)
  assert.equal(clockPaused(c, at(`${D}T19:00:00`)), 20 * 60_000)
})

test('a clock finished while paused by the app of before also resumes right', () => {
  const c = resumeClock(clock({ pauseAt: at(`${D}T18:20:00`), end: at(`${D}T18:30:00`) }), at(`${D}T18:40:00`))
  assert.equal(clockActive(c, at(`${D}T19:00:00`)), 40 * 60_000)
})

// ---- R4: a clock nobody finished ----
test('a forgotten clock is kept for its own day, up to the last set', () => {
  const rows = [row([{ weight: 20, reps: 10, at: `${D}T18:05:00+01:00` }, { weight: 20, reps: 9, at: `${D}T19:00:00+01:00` }])]
  const start = at(`${D}T18:00:00+01:00`)
  const t = closeClock(clock({ start, paused: 5 * 60_000 }), rows)!
  assert.deepEqual(t, { start, active: 55 * 60_000, paused: 5 * 60_000, split: 'Upper' })
  // paused after the last set and never resumed: that pause is after the workout
  assert.equal(closeClock(clock({ start, pauseAt: at(`${D}T19:10:00+01:00`) }), rows)!.active, 60 * 60_000)
  assert.equal(closeClock(clock({ start }), []), null) // no sets left: nothing to keep
})

test('a day the phone knows nothing about sends no empty values', () => {
  assert.equal(sessionFields(D, { clock: null, times: {}, added: {}, rows: null, split: null }, at(`${D}T20:00:00`)), null)
})

// ---- R9: two devices ----
test('a device with only added exercises does not wipe the clock of the other one', () => {
  const mine = sessionFields(D, { clock: null, times: {}, added: { [D]: ['Curl'] }, rows: null, split: 'Full Body' }, at(`${D}T20:00:00`))!
  const now = mergeSession(mine, server({ added_exercises: ['Dip'] }))
  assert.equal(now.started_at, `${D}T17:00:00+00:00`)
  assert.equal(now.active_seconds, 1800)
  assert.equal(now.split, 'Upper')
  assert.deepEqual(now.added_exercises, ['Dip', 'Curl'])
})

test('a second clock on the same day: first start, last finish, the longer active time', () => {
  const s = server({ finished_at: `${D}T18:30:00+00:00`, active_seconds: 5000, paused_seconds: 60 })
  const mine = sessionFields(D, { clock: clock({ start: at(`${D}T18:10:00Z`) }), times: {}, added: {}, rows: null, split: 'Upper' }, at(`${D}T18:40:00Z`))!
  const now = mergeSession(mine, s)
  assert.equal(now.started_at, `${D}T17:00:00+00:00`)
  assert.equal(now.finished_at, `${D}T18:30:00+00:00`)
  assert.deepEqual([now.active_seconds, now.paused_seconds], [5000, 60])
})

test('the same clock: Resume takes the finish back, the next Finish sets it again', () => {
  const start = at(`${D}T17:00:00Z`)
  const s = server({ finished_at: `${D}T18:00:00+00:00`, active_seconds: 3600 })
  const send = (c: Clock, now: number) => mergeSession(sessionFields(D, { clock: c, times: {}, added: {}, rows: null, split: 'Upper' }, now)!, s)
  const resumed = resumeClock(clock({ start, end: at(`${D}T18:00:00Z`) }), at(`${D}T18:10:00Z`))
  assert.equal(send(resumed, at(`${D}T18:20:00Z`)).finished_at, null)
  const done = send(finishClock(resumed, at(`${D}T18:30:00Z`)), at(`${D}T18:30:00Z`))
  assert.equal(done.finished_at, `${D}T18:30:00.000Z`)
  assert.deepEqual([done.active_seconds, done.paused_seconds], [80 * 60, 10 * 60])
})

test('the same clock: a too long time sent while it was left running is corrected', () => {
  const now = mergeSession({ date: D, started_at: `${D}T17:00:00.000Z`, active_seconds: 3600, paused_seconds: 0 }, server({ active_seconds: 40_000 }))
  assert.equal(now.active_seconds, 3600)
})

// ---- R5: something changes while the row is on its way ----
test('a change during a send is sent too', async () => {
  const mem = new Map<string, string>()
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
  let value = 1
  const sent: number[] = []
  let go = () => {}
  const q = createSessionQueue(store, 'dirty', async () => {
    sent.push(value)
    if (sent.length === 1) await new Promise<void>((r) => (go = r))
  })
  const a = q.mark([D])
  value = 2
  const b = q.mark([D, '2026-12-13'])
  go()
  await Promise.all([a, b])
  assert.deepEqual(sent, [1, 2, 2])
  assert.equal(mem.get('dirty'), '[]')
})

test('offline the day stays on the list and goes up later', async () => {
  const mem = new Map<string, string>()
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
  let online = false
  const q = createSessionQueue(store, 'dirty', async () => {
    if (!online) throw new Error('offline')
  })
  await q.mark([D])
  assert.equal(mem.get('dirty'), `["${D}"]`)
  online = true
  await q.flush()
  assert.equal(mem.get('dirty'), '[]')
})
