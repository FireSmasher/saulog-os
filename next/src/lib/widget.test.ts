import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays } from './day.ts'
import { widgetData } from './widget.ts'

const base = { plan: false, rest: new Set<string>(), activity: new Set<string>(), kcalTarget: 2000, proteinTarget: 160 }
const today = '2027-02-03' // a Wednesday

test('widget: a new person gets zeros, never a crash', () => {
  const d = widgetData({ ...base, today, food: new Set(), workouts: new Set(), foodRows: [], workoutRows: [] })
  assert.equal(d.streak, 0)
  assert.equal(d.kcalADay, 0)
  assert.equal(d.board, '0'.repeat(168))
  assert.equal(d.week.length, 7)
  assert.equal(d.moods[22], 'wait')
})

test('widget: today, the week and the board say the same', () => {
  const days = Array.from({ length: 5 }, (_, i) => addDays(today, -i))
  const foodRows = days.map((date) => ({ date, time: '12:30', kcal: 700, protein: 50 }))
  const workoutRows = [{ id: 'a', date: today, time: '18:00', split: 'Upper', exercise: 'Barbell Bench Press', sets: [{ weight: 40, reps: 8 }] }]
  const d = widgetData({ ...base, today, food: new Set(days), workouts: new Set([today]), foodRows, workoutRows })
  assert.equal(d.streak, 5)
  assert.equal(d.doneToday, true)
  assert.equal(d.moods[22], 'happy')
  assert.equal(d.moodsOpen[22], 'furious')
  assert.equal(d.kcal, 700)
  assert.equal(d.gym, 'Done')
  assert.deepEqual(d.gymMuscles.main, ['chest'])
  assert.deepEqual(d.week.map((w) => w.food), [true, true, true, false, false, false, false])
  assert.equal(d.week[2].today, true)
  assert.equal(d.eaten.at(-1)!.letter, 'W')
  assert.ok(d.board.endsWith('011111'))
})

test('widget: a rest day of the plan that kept the streak is not a missed day', () => {
  const d = widgetData({ ...base, plan: true, today: '2027-01-08', food: new Set(['2027-01-04', '2027-01-05', '2027-01-08']), workouts: new Set(['2027-01-05']), foodRows: [], workoutRows: [] })
  assert.equal(d.streak, 5)
  assert.ok(d.board.endsWith('011111'))
})

test('widget: the rest days of the plan are not a friend\'s', () => {
  const p = { ...base, today: '2027-01-07', food: new Set(['2027-01-04', '2027-01-05']), workouts: new Set<string>(), foodRows: [], workoutRows: [] }
  assert.equal(widgetData(p).streak, 0)
  assert.notEqual(widgetData(p).gym, 'Rest day')
  assert.equal(widgetData({ ...p, plan: true }).gym, 'Rest day')
})

test('widget: his board is empty before 1 January 2027, a friend keeps the old squares', () => {
  const p = { ...base, today: '2027-01-01', food: new Set(['2026-12-30', '2026-12-31', '2027-01-01']), workouts: new Set<string>(), foodRows: [], workoutRows: [] }
  const lit = (s: string) => s.split('1').length - 1
  assert.deepEqual([widgetData({ ...p, plan: true }).streak, lit(widgetData({ ...p, plan: true }).board)], [1, 1])
  assert.equal(lit(widgetData({ ...p, plan: false }).board), 3)
})
