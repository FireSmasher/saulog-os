import { test } from 'node:test'
import assert from 'node:assert/strict'
import { climb, GUIDE_ALL, musclesFor, readWorkout, similarTo } from './buhat.ts'
import { weekLine } from './weight.ts'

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
