import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adoptOldKeys, storedUser, userKey } from './user-store.ts'
import { workoutRunning } from './workout-running.ts'

function phone(start: Record<string, unknown> = {}) {
  const m = new Map(Object.entries(start).map(([k, v]) => [k, JSON.stringify(v)]))
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    get: (name: string, uid: string) => JSON.parse(m.get(userKey(name, uid)) ?? 'null'),
  }
}
const weigh = { date: '2026-12-13', time: '08:00', kg: 92.1, source: 'app' }
const clock = { date: '2026-12-14', start: 1, paused: 0, pauseAt: null, end: null }
const saved = {
  'saulog-next-weights': [weigh],
  'saulog-next-weight-pending': [weigh],
  'saulog-next-rest': { endAt: 5, total: 90, best: null },
  'saulog-next-clock': clock,
  'saulog-next-sessions': { '2026-12-13': { active: 9, paused: 1 } },
  'saulog-next-session-dirty': ['2026-12-13'],
  'saulog-next-session-backfill-v1': true,
  'saulog-next-added': { '2026-12-14': ['Curl'] },
  'saulog-next-rest-days': ['2026-12-12'],
  'saulog-next-milestones': ['7:2026-12-01'],
}

test('a second account on the phone never sees or sends what the first one left', () => {
  const p = phone()
  p.setItem(userKey('weight-pending', 'a'), JSON.stringify([weigh]))
  assert.deepEqual(p.get('weight-pending', 'a'), [weigh])
  assert.equal(p.get('weight-pending', 'b'), null)
})

test('everything already saved on the phone moves to the account, nothing waiting is lost', () => {
  const p = phone(saved)
  adoptOldKeys('a', p)
  for (const [k, v] of Object.entries(saved)) {
    assert.deepEqual(JSON.parse(p.getItem(`${k}:a`) ?? 'null'), v, k)
    assert.equal(p.getItem(k), null, k)
  }
  const after = [...p.m]
  adoptOldKeys('a', p)
  adoptOldKeys('b', p)
  assert.deepEqual([...p.m], after) // again, or another account: nothing changes
})

test('an old version still open in another tab: what it saved later is added', () => {
  const p = phone(saved)
  adoptOldKeys('a', p)
  const later = { ...weigh, date: '2026-12-14' }
  p.setItem('saulog-next-weight-pending', JSON.stringify([later]))
  p.setItem('saulog-next-added', JSON.stringify({ '2026-12-14': ['Dip'] }))
  adoptOldKeys('a', p)
  assert.deepEqual(p.get('weight-pending', 'a'), [weigh, later])
  assert.deepEqual(p.get('added', 'a'), { '2026-12-14': ['Curl', 'Dip'] })
})

test('a full phone keeps the old key for the next try', () => {
  const p = phone(saved)
  const full = { ...p, setItem: () => { throw new Error('full') } }
  adoptOldKeys('a', full)
  assert.deepEqual(JSON.parse(p.getItem('saulog-next-weight-pending')!), [weigh])
})

test('the opening tab reads the clock of the signed-in account, also before the move', () => {
  const at = new Date('2026-12-14T18:30:00')
  const p = phone({ 'saulog-next-auth': { user: { id: 'a' } } })
  assert.equal(storedUser(p), 'a')
  const open = () => {
    Object.defineProperty(globalThis, 'localStorage', { value: p, configurable: true })
    return workoutRunning(at)
  }
  assert.equal(open(), false)
  p.setItem('saulog-next-clock', JSON.stringify(clock))
  assert.equal(open(), true)
  adoptOldKeys('a', p)
  assert.equal(open(), true)
  p.setItem('saulog-next-auth', JSON.stringify({ user: { id: 'b' } }))
  assert.equal(open(), false)
})
