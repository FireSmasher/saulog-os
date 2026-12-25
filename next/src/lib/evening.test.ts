import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EVENING_TIMES, eveningPush } from './evening.ts'
import { candidates, instantOf, type NudgeState, type SentPush } from './nudge.ts'

const TZ = 'Australia/Sydney'
const DAY = '2026-12-26'

// One whole day, a run every 15 minutes, as the timer does it.
function run(day: (time: string) => { moved: boolean; reel: boolean; free: number | null }) {
  const sends: SentPush[] = []
  const out: string[] = []
  for (let m = 0; m < 24 * 60; m += 15) {
    const time = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    const now = new Date(instantOf(DAY, time, TZ))
    const p = eveningPush(day(time), sends, now, TZ)
    if (!p) continue
    sends.push({ sent_at: now.toISOString(), goal: 'streak_saver', template_id: p.id, friend_id: null })
    out.push(`${time} ${p.title}: ${p.body}`)
  }
  return out
}

test('five alerts at his five times while something is missing, all different', () => {
  const out = run(() => ({ moved: false, reel: false, free: 4 }))
  if (process.env.SHOW) console.log(out.join('\n'))
  assert.deepEqual(out.map((l) => l.slice(0, 5)), EVENING_TIMES)
  assert.equal(new Set(out).size, 5)
})

test('none when both are done, and it stops the moment they are', () => {
  assert.deepEqual(run(() => ({ moved: true, reel: true, free: 4 })), [])
  assert.equal(run((t) => ({ moved: t >= '20:00', reel: t >= '20:00', free: 4 })).length, 2)
})

test('it names only what is missing', () => {
  for (const l of run(() => ({ moved: true, reel: false, free: 0 }))) assert.ok(/reel/.test(l) && !/pushups/.test(l), l)
  for (const l of run(() => ({ moved: false, reel: true, free: 0 }))) assert.ok(/pushups/.test(l) && !/post/.test(l), l)
})

test('the texts fit a phone alert', () => {
  for (const free of [null, 0, 4])
    for (const [moved, reel] of [[false, false], [true, false], [false, true]])
      for (const l of run(() => ({ moved, reel, free }))) {
        assert.ok(l.slice(6).split(': ')[0].length <= 40 && l.length <= 190, l)
        assert.ok(!l.includes('\u2014'), l)
      }
})

test('with the evening rule on the old streak saver is silent, and evening alerts never pause the others', () => {
  const now = new Date(instantOf(DAY, '21:00', TZ))
  const logs = [{ goal: 'dinner', date: '2026-12-25', time: '19:00' }] as NudgeState['logs']
  const base: NudgeState = { tz: TZ, savage: false, logs, workouts: [], streak: 5, sends: [] }
  assert.ok(candidates(base, now).some((c) => c.goal === 'streak_saver'))
  assert.ok(!candidates({ ...base, evening: true }, now).some((c) => c.goal === 'streak_saver'))
  const old = Array.from({ length: 10 }, (_, i) => ({
    sent_at: new Date(now.getTime() - (i + 1) * 86_400_000).toISOString(), goal: 'streak_saver' as const, template_id: 'evening.3.both', friend_id: null,
  }))
  const noon = new Date(instantOf(DAY, '13:00', TZ))
  const late = { ...base, evening: true, sends: [
    { sent_at: new Date(now.getTime() - 26 * 3_600_000).toISOString(), goal: 'lunch' as const, template_id: 'lunch.1', friend_id: null }] }
  const plus = { ...late, sends: [...late.sends, { ...old[0], sent_at: new Date(now.getTime() - 9_000_000).toISOString(), template_id: 'evening.1.both' }] }
  assert.deepEqual(candidates(plus, now).map((c) => c.goal), candidates(late, now).map((c) => c.goal)) // "Both kinds"
  const quiet = { ...base, logs: [{ ...logs[0], date: '2026-12-15' }] as NudgeState['logs'], evening: true }
  assert.ok(candidates({ ...quiet, sends: old }, noon).some((c) => c.goal === 'lunch'))
})
