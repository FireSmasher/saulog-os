// Saving food. Every change (log, edit, delete) is written down on the phone first, then sent, so
// it also works without internet. Row ids come from the phone: sending twice writes the same row.
// Pure: the database and the storage are passed in, so `npm test` covers it.
// shortcut: a change that waited wins over a change to the same food made on another device meanwhile.
import type { FoodLog } from './day.ts'
import { toLog } from './log-row.ts'
import { userKey } from './user-store.ts'

export type FoodRow = Omit<FoodLog, 'notes'> & { notes?: string }
type Pic = { id: string; path: string } // a photo whose meal he deleted
type Sent = { id: string; date: string; time: string } // a photo he removed before it was sent
type Change = { put?: FoodRow[]; del?: string[]; pics?: Pic[]; unsend?: Sent }
type Op = Change & { op: string }
export type FoodDb = {
  put: (rows: FoodRow[]) => Promise<void>
  del: (ids: string[]) => Promise<void>
  pic: (p: Pic) => Promise<void>
  unsend: (s: Sent) => Promise<void>
}
type Store = Pick<Storage, 'getItem' | 'setItem'>

function lay(rows: FoodLog[], ops: Change[]): FoodLog[] {
  for (const { put = [], del = [] } of ops) {
    const out = new Set([...put.map((r) => r.id), ...del])
    if (out.size) rows = [...rows.filter((r) => !out.has(r.id)), ...put.map(toLog)]
  }
  return rows
}

export type FoodQueue = ReturnType<typeof createFoodQueue>
export function createFoodQueue(uid: string, db: FoodDb, store: Store) {
  const WAITING = userKey('food-waiting', uid)
  const done = new Set<string>() // also when the phone refuses to write the shorter list
  const ops = (): Op[] => {
    try {
      return (JSON.parse(store.getItem(WAITING) || '[]') as Op[]).filter((o) => !done.has(o.op))
    } catch {
      return []
    }
  }
  const keep = (list: Op[]) => store.setItem(WAITING, JSON.stringify(list))

  const pages = new Set<() => void>()
  let waiting = ops().length // what a try left behind, so a normal save shows nothing
  // A change the server says no to does not send itself. 'date time' of it, '' when there is none.
  let refused = ''
  let said = '' // while a try is under way
  const show = () => {
    refused = said
    waiting = ops().length
    pages.forEach((f) => f())
  }

  const sent: Op[] = [] // since the app opened, to lay over a load that started earlier
  let now = '' // the change on its way to the server
  async function write(op: Op) {
    if (op.put?.length) await db.put(op.put)
    if (op.del?.length) await db.del(op.del)
    for (const p of op.pics ?? []) await db.pic(p)
    if (op.unsend) await db.unsend(op.unsend)
    sent.push(op)
  }

  // In order. A change the server refuses keeps back only later changes to the same food.
  async function drain() {
    said = ''
    const stuck = new Set<string>()
    const tried = new Set<string>()
    const rows = (o: Op) => [...(o.put ?? []).map((r) => r.id), ...(o.del ?? [])]
    for (;;) {
      const op = ops().find((o) => !tried.has(o.op))
      if (!op) return
      tried.add(op.op)
      if (rows(op).some((id) => stuck.has(id))) {
        rows(op).forEach((id) => stuck.add(id))
        continue
      }
      now = op.op
      try {
        await write(op)
        done.add(op.op)
        try {
          keep(ops())
        } catch {
          // it is in `done`, and sending it again is safe
        }
      } catch (e) {
        const code = String((e as { code?: unknown } | null)?.code ?? '')
        if (!code) return // no internet: the rest would fail too
        // Wrong in itself (22, 23) or not allowed (42). The rest is a busy server or an old sign-in: that passes.
        if (/^(22|23|42)/.test(code)) said ||= op.put?.[0] ? `${op.put[0].date} ${op.put[0].time}` : '- -'
        rows(op).forEach((id) => stuck.add(id))
      } finally {
        now = ''
      }
    }
  }
  let running: Promise<void> | null = null
  const send = (): Promise<void> =>
    (running ??= drain().finally(() => {
      running = null
      show()
    }))

  // A newer change to a food takes the older waiting save of it away. So a food the server refuses
  // can still be corrected or deleted.
  const without = (list: Op[], ids: Set<string>): Op[] =>
    list
      .map((o) => (o.op === now || !o.put ? o : { ...o, put: o.put.filter((r) => !ids.has(r.id)) }))
      .filter((o) => o.put?.length || o.del?.length || o.pics?.length || o.unsend)

  // Resolves once it is safe on the phone. Rejects only when the phone is full and the server is
  // not there either.
  async function push(c: Change): Promise<void> {
    const op: Op = { op: crypto.randomUUID(), ...c }
    try {
      keep([...without(ops(), new Set([...(c.put ?? []).map((r) => r.id), ...(c.del ?? [])])), op])
    } catch {
      await send() // the older ones first, or they would undo this one
      return write(op)
    }
    // One that is being sent right now may be past its last look at the list.
    void (running ? running.then(send) : send())
  }

  return {
    put: async (rows: FoodRow[]): Promise<FoodLog[]> => {
      if (rows.length) await push({ put: rows })
      return rows.map(toLog)
    },
    del: (ids: string[], pics: Pic[] = []) => (ids.length || pics.length ? push({ del: ids, pics }) : Promise.resolve()),
    unsend: (s: Sent) => push({ unsend: s }),
    send,
    waiting: () => waiting,
    refused: () => refused,
    subscribe: (f: () => void) => {
      pages.add(f)
      return () => void pages.delete(f)
    },
    over: (rows: FoodLog[]) => lay(rows, ops()),
    // A load, with what was not in its answer yet laid over it.
    load: async <T>(get: () => Promise<T>, put: (got: T, over: (rows: FoodLog[]) => FoodLog[]) => T): Promise<T> => {
      const from = sent.length
      const got = await get()
      return put(got, (rows) => lay(rows, [...sent.slice(from), ...ops()]))
    },
  }
}
