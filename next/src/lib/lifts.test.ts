import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { SPLITS } from './buhat.ts'
import { LIFTS } from './lifts.ts'

const SOURCE = `${homedir()}/Documents/Agents/Nippard/02_TRAINING/LIFTS.json`

test('every workout in the tracker has a plan', () => {
  for (const s of SPLITS) assert.ok(s in LIFTS, `${s} has no plan`)
})

test('every exercise has sets, rest and a cue, every workout a note', () => {
  for (const [name, p] of Object.entries(LIFTS)) {
    assert.ok(p.note && p.exercises.length, name)
    for (const e of p.exercises) assert.ok(e.ex && e.sets && e.rest && e.cue, `${name}: ${e.ex}`)
  }
})

test("same as Nippard's file (if not: copy LIFTS.json over src/lib/lifts.json)", { skip: !existsSync(SOURCE) }, () => {
  assert.deepEqual(LIFTS, JSON.parse(readFileSync(SOURCE, 'utf8')).lifts)
})
