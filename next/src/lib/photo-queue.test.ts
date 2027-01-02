import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPhotoQueue, hasUnsent, memoryDisk, type SendPhoto } from './photo-queue.ts'

const pic = () => new File(['jpeg'], 'IMG.jpg', { type: 'image/jpeg' })

test('a photo without internet survives closing the app and sends itself with its own time', async () => {
  const disk = memoryDisk()
  let offline = true
  const sent: string[] = []
  const send = async (f: File, date: string, time: string, id: string) => {
    if (offline) throw new Error('offline')
    sent.push(`${date} ${time} ${await f.text()} ${id}`)
  }
  const a = createPhotoQueue(disk, send)
  await a.add(pic(), '2027-01-02', '13:05')
  assert.deepEqual([a.get()[0].failed, a.get()[0].stored, hasUnsent()], [true, true, false])
  const id = a.get()[0].id
  offline = false
  const b = createPhotoQueue(disk, send)
  await b.restore()
  assert.deepEqual(sent, [`2027-01-02 13:05 jpeg ${id}`])
  assert.equal(b.get().length, 0)
  assert.equal((await disk.all()).length, 0)
})

test('never twice at the same time, and each try waits longer', async () => {
  let t = 0
  let tries = 0
  const q = createPhotoQueue(memoryDisk(), async () => {
    tries++
    throw new Error('no')
  }, () => t)
  await q.add(pic(), 'd', 't')
  await q.sendAll()
  assert.equal(tries, 1)
  t = 31_000
  await Promise.all([q.sendAll(), q.sendAll()])
  assert.equal(tries, 2)
  t = 62_000
  await q.sendAll()
  assert.equal(tries, 2)
  await q.sendAll(true)
  assert.equal(tries, 3)
  for (let i = 4; i < 9; i++) {
    t += 60_000 // landed: never more than a minute late
    await q.sendAll()
    assert.equal(tries, i)
  }
})

test('phone full: still sent now, and an update of the app waits for it', async () => {
  let go = () => {}
  const q = createPhotoQueue({ ...memoryDisk(), put: async () => Promise.reject(new Error('full')) }, () => new Promise<void>((r) => (go = r)))
  const adding = q.add(pic(), 'd', 't')
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(hasUnsent(), true)
  go()
  await adding
  assert.deepEqual([q.get().length, hasUnsent()], [0, false])
})

test('a photo he removed does not come back', async () => {
  const disk = memoryDisk()
  const q = createPhotoQueue(disk, async () => Promise.reject(new Error('offline')))
  await q.add(pic(), 'd', 't')
  q.forget(q.get()[0].id)
  await createPhotoQueue(disk, async () => {}).restore()
  assert.equal((await disk.all()).length, 0)
})

test('a phone that never answers does not hold the photo back', async () => {
  let sent = 0
  const disk = { ...memoryDisk(), put: () => new Promise<void>(() => {}) }
  await createPhotoQueue(disk, async () => void sent++).add(pic(), 'd', 't')
  assert.equal(sent, 1)
})

test('the picture of a typed meal waits with the foods it belongs to', async () => {
  const disk = memoryDisk()
  await createPhotoQueue(disk, async () => { throw new Error('offline') }).add(pic(), 'd', 't', ['food1'])
  const got: unknown[] = []
  await createPhotoQueue(disk, async (_f, _d, _t, _id, logIds) => void got.push(logIds)).restore()
  assert.deepEqual(got, [['food1']])
})

test('the close-ups and what he says it is go along, also after closing the app', async () => {
  const disk = memoryDisk()
  let offline = true
  const sent: unknown[] = []
  const send: SendPhoto = async (f, _d, _t, _id, _logs, extra) => {
    if (offline) throw new Error('offline')
    sent.push([await f.text(), await Promise.all((extra?.more ?? []).map((m) => m.text())), extra?.about])
  }
  const close = new File(['close'], 'IMG2.jpg', { type: 'image/jpeg' })
  await createPhotoQueue(disk, send).add(pic(), 'd', 't', undefined, { more: [close], about: 'It is rice.' })
  offline = false
  await createPhotoQueue(disk, send).restore()
  assert.deepEqual(sent, [['jpeg', ['close'], 'It is rice.']])
})

test('a picture he has not sent yet survives closing the app, and is never sent by itself', async () => {
  const disk = memoryDisk()
  const sent: string[] = []
  const send = async (_f: File, _d: string, _t: string, id: string) => void sent.push(id)
  const meal = { id: 'm', files: [pic()], date: '2027-01-02', time: '13:05', ask: false }
  await createPhotoQueue(disk, send).hold(meal)
  const b = createPhotoQueue(disk, send)
  await b.restore()
  assert.deepEqual([sent, b.get().length], [[], 0])
  const [back] = await b.held()
  assert.deepEqual([back.id, back.time, back.ask, await back.files[0].text()], ['m', '13:05', false, 'jpeg'])
  // Send writes over it: one entry, so it can not come back as a second meal.
  await b.add(back.files[0], back.date, back.time, undefined, {}, back.id)
  assert.deepEqual([sent, (await disk.all()).length, (await b.held()).length], [['m'], 0, 0])
})

test('Send or "Do not add" while the picture is still being written: it does not come back', async () => {
  const disk = memoryDisk()
  const q = createPhotoQueue(disk, async () => Promise.reject(new Error('offline')))
  const meal = (id: string) => ({ id, files: [pic()], date: 'd', time: 't', ask: true })
  void q.hold(meal('no'))
  q.forget('no')
  void q.hold(meal('send'))
  await q.add(pic(), 'd', 't', undefined, {}, 'send')
  await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual([(await disk.all()).map((p) => [p.id, p.ask]), (await q.held()).length], [[['send', undefined]], 0])
})
