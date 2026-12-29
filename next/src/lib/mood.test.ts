import test from 'node:test'
import assert from 'node:assert/strict'
import { MOODS, MOOD_LINES, moodOf } from './mood.ts'

test('the sushi gets more offended until today counts', () => {
  const day = [5, 9, 14, 19, 22].map((hour) => moodOf({ counts: false, hour, streak: 5 }))
  assert.deepEqual(day, ['sleepy', 'wait', 'annoyed', 'offended', 'furious'])
  assert.equal(moodOf({ counts: true, hour: 22, streak: 5 }), 'happy')
  assert.equal(moodOf({ counts: true, hour: 9, streak: 9, gold: true }), 'gold')
  assert.equal(moodOf({ counts: true, hour: 9, streak: 14, gold: true, bigDay: true }), 'proud')
  assert.equal(moodOf({ counts: false, hour: 9, streak: 5, frozenYesterday: true }), 'frozen')
  assert.equal(moodOf({ counts: false, hour: 9, streak: 0 }), 'off')
  for (const m of MOODS) assert.ok(MOOD_LINES[m].length >= 3)
})
