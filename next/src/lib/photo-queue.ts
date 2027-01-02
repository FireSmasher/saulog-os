// Meal photos on their way. Each one is kept on the phone until it is sent, so closing the app or
// having no internet loses nothing. Lives outside the page: a look at the gym does not stop it.
import { shared } from './shared.ts'

// more: the other pictures of the same meal, close-ups mostly. about: what he says it is.
export type Extra = { more?: File[]; about?: string }
export type Unsent = { id: string; date: string; time: string; file: File; photo: string; others: string[]; stored: boolean; failed: boolean; logIds?: string[] } & Extra
export type SavedPhoto = { id: string; date: string; time: string; type: string; bytes: ArrayBuffer; logIds?: string[]; more?: { type: string; bytes: ArrayBuffer }[]; about?: string; ask?: boolean }
// Pictures he still looks over, not sent. ask: no time inside the picture.
export type Held = { id: string; files: File[]; date: string; time: string; ask: boolean }
export type PhotoDisk = { all: () => Promise<SavedPhoto[]>; put: (p: SavedPhoto) => Promise<void>; del: (id: string) => Promise<void> }
export type SendPhoto = (file: File, date: string, time: string, id: string, logIds?: string[], extra?: Extra) => Promise<void>
const DISK_MS = 3000 // a phone that does not answer must not hold the photo back

type Bytes = { type: string; bytes: ArrayBuffer }
const packed = (files: File[]): Promise<Bytes[]> => Promise.all(files.map(async (f) => ({ type: f.type, bytes: await f.arrayBuffer() })))
const opened = (b: Bytes) => new File([b.bytes], 'meal.jpg', { type: b.type })

const all = new Set<{ get: () => Unsent[] }>()
// True while a reload would lose a photo or cut one off.
export const hasUnsent = () => [...all].some((q) => q.get().some((u) => !u.stored || !u.failed))

export type PhotoQueue = ReturnType<typeof createPhotoQueue>
export function createPhotoQueue(disk: PhotoDisk, send: SendPhoto, now: () => number = Date.now) {
  const list = shared<Unsent[]>([])
  all.add(list)
  const busy = new Set<string>()
  const gone = new Set<string>()
  const wait = new Map<string, { tries: number; until: number }>()
  const patch = (id: string, p: Partial<Unsent>) => list.set(list.get().map((u) => (u.id === id ? { ...u, ...p } : u)))

  function forget(id: string) {
    const u = list.get().find((x) => x.id === id)
    gone.add(id)
    list.set(list.get().filter((x) => x.id !== id))
    if (u) for (const url of [u.photo, ...u.others]) URL.revokeObjectURL(url)
    void disk.del(id).catch(() => {})
  }

  async function go(id: string) {
    const u = list.get().find((x) => x.id === id)
    if (!u || busy.has(id)) return
    busy.add(id)
    patch(id, { failed: false })
    try {
      await send(u.file, u.date, u.time, id, u.logIds, { more: u.more, about: u.about })
      forget(id)
    } catch {
      const tries = (wait.get(id)?.tries ?? 0) + 1
      wait.set(id, { tries, until: now() + Math.min(60_000, 15_000 * 2 ** tries) })
      patch(id, { failed: true })
    } finally {
      busy.delete(id)
    }
  }

  // The pictures on the "Add" sheet, so closing the app before Send loses nothing. Send writes over
  // them under the same id. A full phone: they stay on screen only.
  const holding = new Map<string, Promise<void>>()
  function hold({ id, files, date, time, ask }: Held): Promise<void> {
    const before = holding.get(id) ?? Promise.resolve()
    const mine = before
      .then(() => packed(files))
      .then(([first, ...more]) => (gone.has(id) || list.get().some((u) => u.id === id) ? undefined : disk.put({ id, date, time, ...first, more, ask })))
      .then(() => (gone.has(id) ? disk.del(id) : undefined))
      .catch(() => {})
    holding.set(id, mine)
    return mine
  }
  const held = async (): Promise<Held[]> =>
    (await disk.all().catch(() => []))
      .filter((p) => p.ask !== undefined && !gone.has(p.id) && !list.get().some((u) => u.id === p.id))
      .map((p) => ({ id: p.id, files: [p, ...(p.more ?? [])].map(opened), date: p.date, time: p.time, ask: p.ask! }))

  async function add(file: File, date: string, time: string, logIds?: string[], { more, about }: Extra = {}, id: string = crypto.randomUUID()) {
    list.set([...list.get(), { id, date, time, file, photo: URL.createObjectURL(file), others: (more ?? []).map((f) => URL.createObjectURL(f)), stored: false, failed: false, logIds, more, about }])
    // The phone is full: it still goes off now, and the page says to keep the app open.
    const stored = (holding.get(id) ?? Promise.resolve())
      .then(() => packed([file, ...(more ?? [])]))
      .then(([first, ...rest]) => disk.put({ id, date, time, ...first, logIds, ...(rest.length && { more: rest }), ...(about && { about }) }))
      .then(
        () => (gone.has(id) ? disk.del(id) : patch(id, { stored: true })),
        () => {},
      )
      .catch(() => {})
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([stored, new Promise<void>((r) => (timer = setTimeout(r, DISK_MS)))])
    clearTimeout(timer)
    await go(id)
  }

  // `soon`: the internet is back or the app just opened. Else each photo waits longer after every try.
  const sendAll = async (soon = false): Promise<void> => {
    await Promise.all(list.get().filter((u) => u.failed && (soon || now() >= (wait.get(u.id)?.until ?? 0))).map((u) => go(u.id)))
  }

  let restored: Promise<void> | null = null
  const restore = (): Promise<void> =>
    (restored ??= disk.all().then(
      (saved) => {
        const known = new Set([...gone, ...list.get().map((u) => u.id)])
        const back = saved
          .filter((p) => p.ask === undefined && !known.has(p.id))
          .map((p): Unsent => {
            const [file, ...more] = [p, ...(p.more ?? [])].map(opened)
            return { id: p.id, date: p.date, time: p.time, file, photo: URL.createObjectURL(file), others: more.map((f) => URL.createObjectURL(f)), stored: true, failed: true, logIds: p.logIds, more, about: p.about }
          })
        if (back.length) list.set([...back, ...list.get()])
        return sendAll(true)
      },
      () => {
        restored = null // the phone did not answer: the next look tries again
      },
    ))

  return { get: list.get, subscribe: list.subscribe, add, hold, held, retry: go, forget, restore, sendAll, busy: (id: string) => busy.has(id) }
}

export function memoryDisk(): PhotoDisk {
  const m = new Map<string, SavedPhoto>()
  return { all: async () => [...m.values()], put: async (p) => void m.set(p.id, p), del: async (id) => void m.delete(id) }
}

// IndexedDB, one entry per photo and account. The bytes are kept, not the File: iOS can drop the
// file behind a camera picture.
export function phoneDisk(uid: string): PhotoDisk {
  const open = () =>
    new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open('saulog-next-photos', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' })
      r.onsuccess = () => ok(r.result)
      r.onerror = () => no(r.error)
    })
  const run = async <T>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open()
    try {
      return await new Promise<T>((ok, no) => {
        const t = db.transaction('photos', mode)
        const r = ask(t.objectStore('photos'))
        t.oncomplete = () => ok(r.result)
        t.onerror = t.onabort = () => no(t.error)
      })
    } finally {
      db.close()
    }
  }
  return {
    all: async () => (await run<(SavedPhoto & { uid: string })[]>('readonly', (s) => s.getAll())).filter((p) => p.uid === uid),
    put: async (p) => void (await run('readwrite', (s) => s.put({ ...p, uid }))),
    del: async (id) => void (await run('readwrite', (s) => s.delete(id))),
  }
}
