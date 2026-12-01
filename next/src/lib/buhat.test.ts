import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bestCount, clockActive, clockPaused, exerciseState, GUIDE, groupWords, isBest, parseTarget, rotationNext, setsLabel, todaySplit, workedToday, workoutDays, type WorkoutRow } from './buhat.ts'

let n = 0
const row = (date: string, split: string, exercise: string, sets: [number, number][], time = '18:00'): WorkoutRow => ({
  id: String(n++), date, time, split, exercise, sets: sets.map(([weight, reps]) => ({ weight, reps })),
})

test('targets', () => {
  assert.deepEqual(parseTarget('3 x 8-10'), { sets: 3, lo: 8, hi: 10, perSide: false })
  assert.deepEqual(parseTarget('2 x 12-15 /side'), { sets: 2, lo: 12, hi: 15, perSide: true })
  assert.deepEqual(parseTarget('3 x 8'), { sets: 3, lo: 8, hi: 8, perSide: false })
})

test('sessions run in order and resume', () => {
  assert.equal(todaySplit([], '2026-11-02'), 'Full Body')
  assert.equal(todaySplit([row('2026-11-02', 'Full Body', 'Leg Press', [[80, 10]])], '2026-11-04'), 'Upper')
  assert.equal(todaySplit([row('2026-11-04', 'Upper', 'Cable Curl', [[20, 10]]), row('2026-11-02', 'Full Body', 'Leg Press', [[80, 10]])], '2026-11-06'), 'Lower')
  assert.equal(todaySplit([row('2026-11-06', 'Lower', 'Leg Press', [[80, 10]])], '2026-11-08'), 'Full Body')
  assert.equal(todaySplit([row('2026-11-08', 'Upper', 'Cable Curl', [[20, 10]])], '2026-11-08'), 'Upper') // started today
  assert.equal(todaySplit([row('2026-10-30', 'Push', 'Bench', [[40, 8]])], '2026-11-02'), 'Full Body') // old splits
})

test('next set: repeat last time, or add weight after hitting the top on every set', () => {
  const lp = GUIDE['Full Body'][0] // Leg Press 3 x 8-10
  const a = exerciseState(lp, [row('2026-10-30', 'Full Body', 'Leg Press', [[80, 10], [80, 9], [80, 9]])], '2026-11-02')
  assert.deepEqual(a.next, { weight: 80, reps: 10 })
  const b = exerciseState(lp, [row('2026-10-30', 'Full Body', 'Leg Press', [[80, 10], [80, 10], [80, 10]])], '2026-11-02')
  assert.deepEqual(b.next, { weight: 85, reps: 8 })
  const bench = GUIDE.Upper[0]
  assert.deepEqual(exerciseState(bench, [], '2026-11-02').next, { weight: 40, reps: 8 }) // from the cue
  const c = exerciseState(lp, [row('2026-11-02', 'Full Body', 'Leg Press', [[80, 10], [80, 10], [80, 9]])], '2026-11-02')
  assert.equal(c.complete, true)
  assert.equal(c.next, null)
})

test('last time prefers the same session type', () => {
  const lower = GUIDE.Lower[0]
  const rows = [row('2026-10-28', 'Lower', 'Leg Press', [[90, 12]]), row('2026-10-30', 'Full Body', 'Leg Press', [[80, 10]])]
  assert.equal(exerciseState(lower, rows, '2026-11-02', 'Lower').last[0].weight, 90)
  assert.equal(exerciseState(lower, rows, '2026-11-02').last[0].weight, 80)
})

test('alternative names count as the same exercise', () => {
  const pull = GUIDE['Full Body'][2]
  const s = exerciseState(pull, [row('2026-10-30', 'Full Body', 'One-Arm Lat Pulldown Machine', [[35, 12]])], '2026-11-02')
  assert.equal(s.last.length, 1)
})

test('true bests only', () => {
  const lp = GUIDE['Full Body'][0]
  const hist = [row('2026-10-30', 'Full Body', 'Leg Press', [[80, 10]])]
  assert.equal(isBest(hist, lp, { weight: 80, reps: 10 }), false)
  assert.equal(isBest(hist, lp, { weight: 80, reps: 11 }), true)
  assert.equal(isBest([], lp, { weight: 80, reps: 10 }), false) // first time is not a best
  assert.equal(bestCount([...hist, row('2026-11-02', 'Full Body', 'Leg Press', [[80, 11], [80, 10], [85, 10]])]), 2)
})

test('muscles worked and labels', () => {
  const w = workedToday(['Leg Press', 'Cable Fly'])
  assert.ok(w.main.has('quadriceps') && w.main.has('chest'))
  assert.ok(w.helper.has('deltoids') && !w.helper.has('chest'))
  assert.equal(groupWords(w.main), 'Chest · Legs')
  assert.equal(setsLabel([{ weight: 80, reps: 10 }, { weight: 80, reps: 9 }]), '80 kg × 10, 9')
})

test('push and pull: picked by hand, outside the rotation', () => {
  const rows = [row('2026-11-30', 'Lower', 'Leg Press', [[50, 10]]), row('2026-12-01', 'Pull', 'Seated Cable Row', [[45, 10]])]
  assert.equal(todaySplit(rows, '2026-12-01'), 'Pull') // started today: stay on it
  assert.equal(todaySplit(rows, '2026-12-02'), 'Full Body') // a Pull day does not move the rotation
  assert.equal(rotationNext(rows, '2026-12-01', true), 'Full Body')
  for (const s of ['Push', 'Pull'] as const) assert.ok(!GUIDE[s].some((g) => /barbell|pec deck|hack squat|deadlift/i.test(g.ex)))
})

test('assisted pull-ups: minus kg, less help is progress', () => {
  const ap = GUIDE.Pull[0]
  assert.deepEqual(exerciseState(ap, [], '2026-12-01').next, { weight: -20, reps: 6 })
  const top = exerciseState(ap, [row('2026-11-28', 'Pull', 'Assisted Pull-Up', [[-20, 10], [-20, 10], [-20, 10]])], '2026-12-01')
  assert.deepEqual(top.next, { weight: -17.5, reps: 6 })
  assert.match(top.nudge, /less help/)
  const near = exerciseState(ap, [row('2026-11-28', 'Pull', 'Assisted Pull-Up', [[-2.5, 10], [-2.5, 10], [-2.5, 10]])], '2026-12-01')
  assert.equal(near.next!.weight, 0) // never past zero
  const hist = [row('2026-11-28', 'Pull', 'Assisted Pull-Up', [[-20, 8]])]
  assert.equal(isBest(hist, ap, { weight: -20, reps: 9 }), true) // more reps, same help
  assert.equal(isBest(hist, ap, { weight: -15, reps: 8 }), true) // less help
  assert.equal(isBest(hist, ap, { weight: -25, reps: 8 }), false) // more help is not a best
  assert.equal(setsLabel([{ weight: -20, reps: 8 }]), '-20 kg × 8 (assisted)')
})

test('history days, newest first', () => {
  const d = workoutDays([row('2026-11-28', 'Pull', 'A', [[1, 1]], '18:05'), row('2026-11-30', 'Lower', 'B', [[1, 1], [1, 2]]), row('2026-11-28', 'Pull', 'C', [[1, 1]], '18:00')])
  assert.deepEqual(d.map((x) => x.date), ['2026-11-30', '2026-11-28'])
  assert.deepEqual(d[1].rows.map((r) => r.exercise), ['C', 'A'])
  assert.equal(d[0].sets, 2)
})

test('workout clock leaves paused time out', () => {
  const c = { date: '2026-12-01', start: 0, paused: 5 * 60_000, pauseAt: null, end: 50 * 60_000 }
  assert.equal(clockActive(c, 0), 45 * 60_000)
  assert.equal(clockPaused(c, 0), 5 * 60_000)
  const live = { ...c, end: null, pauseAt: 40 * 60_000 }
  assert.equal(clockActive(live, 46 * 60_000), 35 * 60_000) // paused since minute 40
  assert.equal(clockPaused(live, 46 * 60_000), 11 * 60_000)
})

test('set times: local ISO with offset, clock and rest gaps, none invented', async () => {
  const { isoLocal, setClock, restGaps } = await import('./buhat.ts')
  const iso = isoLocal(new Date('2026-12-01T17:02:11Z'))
  assert.equal(iso, '2026-12-01T18:02:11+01:00') // TZ=Europe/Berlin in npm test
  assert.equal(setClock({ weight: 40, reps: 8, at: iso }), '18:02')
  assert.equal(setClock({ weight: 40, reps: 8 }), '')
  const sets = [
    { weight: 40, reps: 8, at: '2026-12-01T18:02:11+01:00' },
    { weight: 40, reps: 8, at: '2026-12-01T18:04:26+01:00' },
    { weight: 40, reps: 7 },
  ]
  assert.deepEqual(restGaps(sets), [135, null])
})
