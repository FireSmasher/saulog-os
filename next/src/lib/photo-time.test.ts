import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byMeal, sameMeal, takenAt, takenOf, pathOfMeal, picturesOf } from './photo-time.ts'

// The smallest block with a DateTimeOriginal, with `before` bytes of something else in front.
function picture(when: string, { little = false, before = 30 } = {}) {
  const v = new DataView(new ArrayBuffer(before + 80))
  const u16 = (at: number, n: number) => v.setUint16(before + at, n, little)
  const u32 = (at: number, n: number) => v.setUint32(before + at, n, little)
  v.setUint32(before, little ? 0x49492a00 : 0x4d4d002a)
  u32(4, 8)
  u16(8, 1), u16(10, 0x8769), u16(12, 4), u32(14, 1), u32(18, 26)
  u16(26, 1), u16(28, 0x9003), u16(30, 2), u32(32, 20), u32(36, 50)
  ;[...when].forEach((c, i) => v.setUint8(before + 50 + i, c.charCodeAt(0)))
  return v.buffer
}

test('the time the picture was taken, not the time it was picked', () => {
  for (const little of [true, false]) assert.deepEqual(takenAt(picture('2026-12-31 13:05:59'.replaceAll('-', ':'), { little }), '2027-01-01'), { date: '2026-12-31', time: '13:05' })
})

test('no time, a cut-off file or an impossible time: null, so the app asks', () => {
  assert.equal(takenAt(new ArrayBuffer(0)), null)
  assert.equal(takenAt(new TextEncoder().encode('no time in here, MM and II too').buffer as ArrayBuffer), null)
  assert.equal(takenAt(picture('2026:12:31 13:05:59').slice(0, 70), '2027-01-01'), null)
  for (const t of ['0000:00:00 00:00:00', '2026:02:30 12:00:00', '2026:12:31 25:00:00', '2026:12:31 12:75:00', '2031:01:01 12:00:00', '    :  :     :  :  ']) assert.equal(takenAt(picture(t), '2027-01-01'), null, t)
})

test('a time of tomorrow is true after a flight west', () => {
  assert.deepEqual(takenAt(picture('2027:01:02 08:00:00'), '2027-01-01'), { date: '2027-01-02', time: '08:00' })
})

test('a broken block before the good one is passed over', () => {
  const good = new Uint8Array(picture('2027:01:01 08:00:00'))
  const both = new Uint8Array(4 + good.length)
  both.set([0x4d, 0x4d, 0x00, 0x2a])
  both.set(good, 4)
  assert.deepEqual(takenAt(both.buffer, '2027-01-01'), { date: '2027-01-01', time: '08:00' })
})

const at = (time: string, date = '2027-01-01') => ({ date, time })

test('the picture he put in and the one his Mac found are the same meal', () => {
  const own = takenOf('uid/2027-01-01/1305-app-1a2b3c4d.jpg')
  assert.deepEqual(own, at('13:05'))
  assert.ok(sameMeal(own, takenOf('uid/2027-01-01/1301-9f8e7d6c.jpg')))
  assert.ok(!sameMeal(own, at('13:15')))
  assert.ok(sameMeal(at('23:58'), at('00:02', '2027-01-02')))
})

test('the whole table and its close-ups are one meal, in any order of picking', () => {
  const p = (id: string, t: ReturnType<typeof at> | null) => ({ id, at: t })
  const ids = (l: { id: string }[][]) => l.map((m) => m.map((x) => x.id).join(''))
  assert.deepEqual(ids(byMeal([p('c', at('13:19')), p('d', at('13:43')), p('a', at('13:00')), p('b', at('13:02'))])), ['abc', 'd'])
  assert.deepEqual(ids(byMeal([p('x', null), p('a', at('13:00'))])), ['ax'])
  assert.deepEqual(ids(byMeal([p('x', null), p('a', at('13:00')), p('d', at('19:00'))])), ['a', 'd', 'x'])
  assert.deepEqual(byMeal([]), [])
})

test('the first name tells every picture of the meal, and an old photo stays one picture', () => {
  const three = pathOfMeal('uid/2027-01-01/1305-app-1a2b3c4d', 3)
  assert.deepEqual(picturesOf(three), [three, 'uid/2027-01-01/1305-app-1a2b3c4d-x3-2.jpg', 'uid/2027-01-01/1305-app-1a2b3c4d-x3-3.jpg'])
  assert.equal(three, 'uid/2027-01-01/1305-app-1a2b3c4d-x3.jpg')
  assert.deepEqual(takenOf(three), at('13:05'))
  const one = pathOfMeal('uid/2027-01-01/1305-9f8e7d6c', 1)
  assert.deepEqual(picturesOf(one), ['uid/2027-01-01/1305-9f8e7d6c.jpg'])
})
