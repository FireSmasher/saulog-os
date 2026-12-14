import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stepWeight } from './step-weight.ts'

test('plus and minus on an assisted exercise done with added weight', () => {
  assert.equal(stepWeight(20, 1, true), 22.5)
  assert.equal(stepWeight(20, -1, true), 17.5)
})

test('help goes down to zero, not past it in one tap', () => {
  assert.equal(stepWeight(-20, 1, true), -17.5)
  assert.equal(stepWeight(-1, 1, true), 0)
  assert.equal(stepWeight(0, -1, true), -2.5)
})

test('normal weights never go below zero', () => {
  assert.equal(stepWeight(0, -1, false), 0)
  assert.equal(stepWeight(40, 1, false), 42.5)
  assert.equal(stepWeight(8, -1, false), 7.5)
})
