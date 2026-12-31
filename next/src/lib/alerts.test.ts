import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dailyAlert, friendNewsOk, type Day } from './alerts.ts'
import { ALERTS } from './alert-messages.ts'
import { addDays } from './day.ts'
import { instantOf, type LogRow } from './nudge.ts'

const TZ = 'Australia/Sydney'
const WED = '2026-12-30'
const eats = (until: string): LogRow[] => Array.from({ length: 14 }, (_, i) => addDays(until, -i - 1)).flatMap((date) => [
  { goal: 'lunch', date, time: '13:00' }, { goal: 'dinner', date, time: '19:00' }, { goal: 'workout', date, time: '17:00' },
] as LogRow[])
const ate = (date: string): LogRow[] => [...eats(date), { goal: 'lunch', date, time: '12:00' }]
const lifts = (until: string) => Array.from({ length: 28 }, (_, i) => ({ id: String(i), date: addDays(until, -i - 1), time: '17:00', split: 'Upper', exercise: '', sets: [] }))
const day = (d: Partial<Day> = {}, date = WED): Day => ({ tz: TZ, logs: eats(date), workouts: [], sends: [], counts: false, streak: 14, frozeYesterday: false, bigDay: null, ...d })

// A whole day the way the timer does it: a run every 15 minutes, sends remembered.
function run(d: Day, date = WED) {
  const sends = [...d.sends]
  const out: string[] = []
  for (let m = 0; m < 1440; m += 15) {
    const time = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    const now = new Date(instantOf(date, time, TZ))
    const a = dailyAlert({ ...d, sends }, now)
    if (!a) continue
    sends.push({ sent_at: now.toISOString(), goal: a.goal, template_id: a.id })
    out.push(`${time} ${a.id.split('.').slice(1, 3).join(' ')}`)
  }
  return { out, sends }
}

test('an empty day: half an hour before he eats, then the last chance pair, begging to dry', () => {
  // trained yesterday, no plan learned: no gym alert
  const workouts = lifts(WED).slice(0, 1)
  assert.deepEqual(run(day({ workouts })).out, ['12:30 meal 0', '18:30 meal 1', '22:00 last1 2', '23:45 last2 2'])
})

test('a day that counts is silent, only the gym alert still comes on a training day', () => {
  assert.deepEqual(run(day({ counts: true, workouts: lifts(WED), logs: ate(WED) })).out, ['16:30 gym 0'])
  const trained = [...ate(WED), { goal: 'workout', date: WED, time: '08:00' } as LogRow]
  assert.deepEqual(run(day({ counts: true, workouts: lifts(WED), logs: trained })).out, [])
})

test('never more than two before 22:00, and no last chance without a streak', () => {
  const { out } = run(day({ workouts: lifts(WED), frozeYesterday: true, bigDay: 30, streak: 0 }))
  assert.deepEqual(out, ['09:00 freeze 0', '12:30 meal 1', '23:00 nofood 0'])
})

test('Sunday opens the week, the eve of a big day is told', () => {
  const sunday = '2026-12-27'
  assert.deepEqual(run(day({ counts: true, logs: ate(sunday) }, sunday), sunday).out.filter((l) => /week/.test(l)), ['18:00 week 1'])
  assert.deepEqual(run(day({ counts: true, bigDay: 30, workouts: lifts(WED).slice(0, 1), logs: ate(WED) })).out, ['17:00 big 0'])
})

test('ignored for days: one goodbye on day five, then nothing until he logs', () => {
  let d = day({ logs: eats('2026-12-26'), streak: 0 })
  const kinds: string[] = []
  for (let i = 0; i < 8; i++) {
    const r = run(d, addDays('2026-12-26', i))
    kinds.push(r.out.some((l) => /giveup/.test(l)) ? 'bye' : r.out.length ? 'some' : 'none')
    d = { ...d, sends: r.sends }
  }
  assert.deepEqual(kinds, ['some', 'some', 'some', 'some', 'bye', 'none', 'none', 'none'])
  const at = (date: string, time: string) => new Date(instantOf(date, time, TZ))
  assert.equal(friendNewsOk(d, at('2027-01-02', '15:00')), false)
  assert.equal(friendNewsOk(day(), at(WED, '15:00')), true)
  assert.equal(friendNewsOk(day(), at(WED, '03:00')), false)
})

test('another joke every day, and every line fits a phone', () => {
  const now = (date: string) => new Date(instantOf(date, '12:30', TZ))
  const titles = Array.from({ length: 14 }, (_, i) => addDays(WED, i)).map((d) => dailyAlert(day({ logs: eats(d), streak: 0 }, d), now(d))?.title)
  assert.equal(new Set(titles).size, 14)
  for (const [kind, tones] of Object.entries(ALERTS))
    for (const [title, body] of tones.flat()) {
      const full = (s: string) => s.replace(/\{meal\}/gi, 'breakfast').replace('{streak}', '1000 days').replace('{big}', '1000')
      assert.ok(full(title).length <= 40, `${kind}: ${title}`)
      assert.ok(full(body).length <= 110 && !/\{|\u2014/.test(full(title + body)), `${kind}: ${body}`)
    }
})

test('a rest day has no gym alert', () => {
  assert.deepEqual(run(day({ counts: true, resting: true, workouts: lifts(WED), logs: ate(WED) })).out, [])
})

test('push-ups answer the alerts, so they never lead to a goodbye', () => {
  let d = day({ logs: eats('2026-12-26'), pushUps: Array.from({ length: 8 }, (_, i) => ({ goal: 'workout' as const, date: addDays('2026-12-26', i), time: '23:50' })) })
  for (let i = 0; i < 8; i++) {
    const r = run(d, addDays('2026-12-26', i))
    assert.ok(r.out.some((l) => /last1/.test(l)) && !r.out.some((l) => /giveup/.test(l)), `day ${i}: ${r.out}`)
    d = { ...d, sends: r.sends }
  }
})

test('close to midnight without food: one alert, also on a gym day, and none when a photo is there', () => {
  const trained = [...eats(WED), { goal: 'workout', date: WED, time: '17:00' } as LogRow]
  assert.deepEqual(run(day({ counts: true, logs: trained })).out, ['23:00 nofood 0'])
  assert.deepEqual(run(day({ counts: true, logs: trained, photo: true })).out, [])
  assert.deepEqual(run(day({ counts: true, logs: [...eats(WED), { goal: 'snack', date: WED, time: '15:30' } as unknown as LogRow] })).out.filter((l) => l >= '22'), [])
  // The streak is at stake: the last chance pair says it, no third one.
  assert.ok(!run(day()).out.some((l) => /nofood/.test(l)))
})

test('a photo he sent but never opened: told at 22:00, and the last call when a streak is at stake', () => {
  assert.deepEqual(run(day({ photo: true })).out.filter((l) => l >= '22'), ['22:00 photo 0', '23:45 last2 2'])
  assert.deepEqual(run(day({ photo: true, streak: 0 })).out.filter((l) => l >= '22'), ['22:00 photo 0'])
})
