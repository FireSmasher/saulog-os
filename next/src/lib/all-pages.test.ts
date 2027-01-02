import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allPages } from './all-pages.ts'

test('every row past the first 1,000 is loaded, none twice, and an error is an error', async () => {
  const table = Array.from({ length: 2001 }, (_, i) => i)
  const db = (from: number, to: number) => Promise.resolve({ data: table.slice(from, to + 1), error: null })
  assert.deepEqual(await allPages(db), table)
  assert.deepEqual(await allPages((f, t) => Promise.resolve({ data: table.slice(0, 1000).slice(f, t + 1), error: null })), table.slice(0, 1000))
  await assert.rejects(allPages((f, t) => (f ? Promise.resolve({ data: null, error: new Error('no signal') }) : db(f, t))), /no signal/)
})
