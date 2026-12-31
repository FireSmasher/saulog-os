import { test } from 'node:test'
import assert from 'node:assert/strict'
import { climb, GUIDE, GUIDE_ALL, isPushUp, musclesFor, PUSHUPS, pushUps, readWorkout, similarTo, SPLITS, todaySplit } from './buhat.ts'
import { LIFTS } from './lifts.ts'
import { stampWeighIn, weekLine } from './weight.ts'

test('a stand-in trains the same main muscle, and the original comes back', () => {
  for (const { ex } of GUIDE_ALL) {
    let now = ex
    for (let i = 0; i < 4; i++) {
      const next = similarTo(ex, now, [])
      assert.ok(next, ex)
      assert.ok(musclesFor(next).main.some((m) => musclesFor(ex).main.includes(m)), `${ex} -> ${next}`)
      now = next
      if (now === ex) break
    }
    assert.equal(now, ex)
  }
  assert.equal(similarTo('Assisted Pull-Up', 'Assisted Pull-Up', ['One-Arm Lat Pulldown', 'Lat Pulldown']), null)
})

test('a written workout becomes sets, and what it cannot read is named', () => {
  const r = readWorkout('bench press 3x10 60kg\nPlank 2 x 40\nLeg press 100,5 kg 2x8\nsquat 5x5 at 80\nwent for a chat')
  assert.deepEqual(r.done.map((d) => [d.exercise, d.sets.length, d.sets[0].weight, d.sets[0].reps]), [['Bench press', 3, 60, 10], ['Plank', 2, 0, 40], ['Leg press', 2, 100.5, 8], ['Squat', 5, 80, 5]])
  assert.deepEqual(r.missed, ['went for a chat'])
})

test('the climbing line has one best a day, oldest first', () => {
  const row = (date: string, weight: number) => ({ id: date + weight, date, time: '18:00', split: 'Upper', exercise: 'Cable Curl', sets: [{ weight, reps: 10 }] })
  const c = climb([row('2026-12-08', 9), row('2026-12-01', 5), row('2026-12-08', 7)], { ex: 'Cable Curl', sets: '2 x 10', cue: '' })
  assert.equal(c.length, 2)
  assert.ok(c[1] > c[0])
})

test('the weight line is the average of the week up to each day', () => {
  const w = (date: string, kg: number) => ({ date, time: '', kg, source: null })
  assert.deepEqual(weekLine([w('2026-12-01', 90), w('2026-12-03', 92), w('2026-12-20', 88)]).map((r) => r.kg), [90, 91, 88])
})

test('all six workouts can be picked, and Legs is the one in his plan file', () => {
  assert.deepEqual(SPLITS, ['Full Body', 'Upper', 'Lower', 'Push', 'Pull', 'Legs'])
  assert.deepEqual(GUIDE.Legs.map((g) => [g.sets, g.cue]), LIFTS.Legs.exercises.map((l) => [l.sets, l.cue]))
  const legs = { id: '1', date: '2027-01-01', time: '18:00', split: 'Legs', exercise: 'Leg Press', sets: [{ weight: 95, reps: 10 }] }
  assert.deepEqual([todaySplit([legs], '2027-01-01'), todaySplit([legs], '2027-01-02')], ['Legs', 'Full Body'])
})

test('push-ups add up, and never count as a gym workout', () => {
  const row = (date: string, split: string, exercise: string, reps: number[]) => ({ id: date + exercise, date, time: '18:00', split, exercise, sets: reps.map((r) => ({ weight: 0, reps: r })) })
  const rows = [row('2026-12-25', PUSHUPS, 'Push-Ups', [50]), row('2026-12-28', 'Upper', 'Cable Curl', [10]), row('2026-12-29', PUSHUPS, 'Push-Ups', [15]), row('2027-01-01', PUSHUPS, 'push ups', [20, 25])]
  const p = pushUps(rows, '2027-01-01')
  assert.deepEqual([p.done.length, p.week, p.last], [2, 60, 25])
  // ten more inside an Upper workout: all of them show, the card still saves to its own row
  const both = pushUps([...rows, row('2027-01-01', 'Upper', 'Push-Up', [10])], '2027-01-01')
  assert.deepEqual([both.done.length, both.row?.split, both.week], [3, PUSHUPS, 70])
  assert.equal(pushUps([row('2027-01-01', 'Upper', 'Push-Up', [10])], '2027-01-01').row, null)
  assert.equal(pushUps([], '2027-01-01').last, 10)
  assert.equal(todaySplit(rows, '2027-01-01'), 'Lower')
  assert.deepEqual(['Push-Ups', 'push up', 'Triceps Pushdown'].map(isPushUp), [true, true, false])
})

test('Save stamps the weigh-in, unless he picked the time himself', () => {
  const now = new Date(2027, 0, 1, 8, 5)
  assert.deepEqual(stampWeighIn(false, { date: '2026-12-31', time: '23:58' }, now), { date: '2027-01-01', time: '08:05' })
  assert.deepEqual(stampWeighIn(true, { date: '2026-12-31', time: '07:00' }, now), { date: '2026-12-31', time: '07:00' })
})
