import { test } from 'node:test'
import assert from 'node:assert/strict'
import { workoutRunning } from './workout-running.ts'

test('opens on Buhat only while a workout is running', () => {
  const now = new Date(2026, 11, 1, 18, 30)
  assert.equal(workoutRunning(now, JSON.stringify({ date: '2026-12-01', start: 1, paused: 0, pauseAt: null, end: null })), true)
  assert.equal(workoutRunning(now, JSON.stringify({ date: '2026-12-01', start: 1, paused: 0, pauseAt: null, end: 5 })), false) // finished
  assert.equal(workoutRunning(now, JSON.stringify({ date: '2026-11-30', start: 1, paused: 0, pauseAt: null, end: null })), false) // yesterday
  assert.equal(workoutRunning(now, null), false)
  assert.equal(workoutRunning(now, '{bad'), false)
})
