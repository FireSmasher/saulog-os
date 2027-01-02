import { test } from 'node:test'
import assert from 'node:assert/strict'
import { afterUndo } from './undo-time.ts'

function page() {
  const on = new Set<() => void>()
  const p = { visibilityState: 'visible' as DocumentVisibilityState, addEventListener: (_: string, f: () => void) => void on.add(f), removeEventListener: (_: string, f: () => void) => void on.delete(f) }
  const go = (s: DocumentVisibilityState) => ((p.visibilityState = s), [...on].forEach((f) => f()))
  return { p: p as unknown as Document, go, on }
}

test('"Breakfast deleted", then he closes the app: it is deleted at once, and only once', async () => {
  const { p, go, on } = page()
  const ran: boolean[] = []
  const undo = afterUndo((left) => ran.push(left), 10, p)
  go('hidden')
  assert.deepEqual(ran, [true])
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual([ran, undo(), on.size], [[true], false, 0])
})

test('Undo in time keeps the meal, no Undo deletes it', async () => {
  const { p, go } = page()
  const ran: boolean[] = []
  assert.equal(afterUndo((left) => ran.push(left), 5, p)(), true)
  go('hidden')
  await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(ran, [])
  afterUndo((left) => ran.push(left), 5, page().p)
  await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual(ran, [false])
})
