// Saving sets. Every change to a set (log, undo, by-hand card) is written down on the phone
// first, then sent. Sending reads the row fresh from Supabase and changes only the sets
// concerned, so another device's sets stay. Every change can safely be sent twice.
// Pure: the database and the storage are passed in, so `npm test` covers it.
// A write only counts when the row is still what was read, so two devices at the same instant
// lose nothing: the later one reads again.
import type { WorkoutRow, WSet } from './buhat.ts'

export type RawRow = { id: string; date: string; time: string; split: string; exercise: string; sets: unknown }
export type SetDb = {
  load: () => Promise<WorkoutRow[]>
  day: (date: string) => Promise<RawRow[]>
  insert: (r: RawRow & { notes: string }) => Promise<void>
  // `was`: the sets as they were read. Rows changed, 0 when they are something else by now.
  update: (id: string, sets: unknown[], was: unknown[]) => Promise<number>
  remove: (id: string, was: unknown[]) => Promise<number>
}
type Store = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void }

// Where a set sits: by its id, or (old sets have none) the nth set that looks the same.
type Ref = { id: string } | { look: string; nth: number }
type Change = { add: WSet[]; edit: { ref: Ref; set: WSet }[]; remove: Ref[] }
type Place = { date: string; time: string; split: string; exercise: string }
type Op = Place & Change & { op: string; row: string; notes: string }

export type CardSet = WSet & { from?: number } // from: its place in the list the card opened with

const look = (s: WSet) => `${s.at ?? ''}|${Number(s.weight)}|${Number(s.reps)}`
const name = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

function readSets(sets: unknown[]): WSet[] {
  return (sets as Record<string, unknown>[])
    .map((s) => ({
      weight: Number(s.weight),
      reps: Number(s.reps),
      ...(typeof s.at === 'string' ? { at: s.at } : {}),
      ...(typeof s.id === 'string' ? { id: s.id } : {}),
    }))
    .filter((s) => Number.isFinite(s.weight) && s.reps > 0)
}

export function toRow(r: Record<string, unknown>): WorkoutRow | null {
  if (!Array.isArray(r.sets)) return null // cardio rows keep an object here
  return { id: String(r.id), date: String(r.date), time: String(r.time).slice(0, 5), split: String(r.split), exercise: String(r.exercise), sets: readSets(r.sets) }
}

// What the card changed, against the list it opened with. Sets it never saw are not in it.
function diff(opened: WSet[], next: CardSet[]): Change {
  const ref = (i: number): Ref => {
    const s = opened[i]
    return s.id ? { id: s.id } : { look: look(s), nth: opened.slice(0, i + 1).filter((x) => !x.id && look(x) === look(s)).length }
  }
  const change: Change = { add: [], edit: [], remove: [] }
  const kept = new Set<number>()
  const same = new Map<string, number>() // old sets that stay as they are, per look
  for (const { from, ...set } of next) {
    if (from === undefined) {
      change.add.push({ ...set, id: crypto.randomUUID() })
      continue
    }
    kept.add(from)
    const was = opened[from]
    if (was.weight === set.weight && was.reps === set.reps) {
      if (!was.id) same.set(look(was), (same.get(look(was)) ?? 0) + 1)
    } else change.edit.push({ ref: ref(from), set: { ...set, id: was.id ?? crypto.randomUUID() } })
  }
  opened.forEach((s, i) => {
    if (kept.has(i)) return
    if (s.id) return void change.remove.push({ id: s.id })
    // Counted from after the ones that stay: sent twice, the second time finds nothing.
    const nth = (same.get(look(s)) ?? 0) + 1
    same.set(look(s), nth)
    change.remove.push({ look: look(s), nth })
  })
  return change
}

function find(sets: WSet[], ref: Ref): number {
  if ('id' in ref) return sets.findIndex((s) => s.id === ref.id)
  let n = 0
  return sets.findIndex((s) => !s.id && look(s) === ref.look && ++n === ref.nth)
}

function apply(sets: WSet[], c: Change): WSet[] {
  let out = [...sets]
  const add = c.add.filter((s) => find(out, { id: s.id! }) < 0)
  const spots = c.edit.map((e) => Math.max(find(out, { id: e.set.id! }), find(out, e.ref)))
  c.edit.forEach((e, i) => {
    if (spots[i] < 0) add.push(e.set) // removed elsewhere, but he just typed it here
    else out[spots[i]] = { ...out[spots[i]], ...e.set }
  })
  const gone = c.remove.map((r) => find(out, r))
  out = out.filter((_, i) => !gone.includes(i))
  for (const s of add) {
    // A set that waited goes before the ones logged after it.
    let i = out.length
    while (i > 0 && s.at && out[i - 1].at && Date.parse(out[i - 1].at!) > Date.parse(s.at)) i--
    out.splice(i, 0, s)
  }
  return out
}

// The row a change belongs to: its id, or the same exercise started on another device.
const rowOf = <T extends RawRow>(rows: T[], op: Op): T | undefined =>
  rows.find((r) => r.id === op.row) ?? rows.find((r) => r.date === op.date && name(r.exercise) === name(op.exercise))

function overlay(rows: WorkoutRow[], ops: Op[]): WorkoutRow[] {
  for (const op of ops) {
    const r = rowOf(rows, op)
    const sets = apply(r?.sets ?? [], op)
    if (!r) rows = sets.length ? [...rows, { id: op.row, date: op.date, time: op.time, split: op.split, exercise: op.exercise, sets }] : rows
    else rows = sets.length ? rows.map((x) => (x === r ? { ...r, sets } : x)) : rows.filter((x) => x !== r)
  }
  return rows
}

export type SetQueue = ReturnType<typeof createSetQueue>
export function createSetQueue(uid: string, db: SetDb, store: Store) {
  const CACHE = `saulog-next-buhat:${uid}`
  const WAITING = `saulog-next-sets-waiting:${uid}`
  const read = <T>(k: string): T | null => {
    try {
      return JSON.parse(store.getItem(k) || 'null') as T | null
    } catch {
      return null
    }
  }
  let memory: Op[] | null = null // only when the phone refuses to store
  const ops = (): Op[] => memory ?? read<Op[]>(WAITING) ?? []
  function keep(list: Op[]) {
    try {
      store.setItem(WAITING, JSON.stringify(list))
      memory = null
    } catch {
      memory = list
    }
  }

  let base = read<WorkoutRow[]>(CACHE) // what Supabase is known to hold
  let view = base && overlay(base, ops())
  const listeners = new Set<() => void>()
  function changed(next?: WorkoutRow[]) {
    if (next) {
      base = next
      try {
        store.setItem(CACHE, JSON.stringify(base))
      } catch {
        // storage full: fine, it loads again
      }
    }
    view = base && overlay(base, ops())
    listeners.forEach((f) => f())
  }

  const sent: Op[] = [] // since the app opened, to lay over a refresh that started earlier
  let loads = 0
  let newestLoad = 0
  async function load() {
    const mine = ++loads
    const from = sent.length
    const fresh = await db.load()
    if (mine < newestLoad) return
    newestLoad = mine
    changed(overlay(fresh, sent.slice(from)))
  }

  async function write(op: Op, tries = 3): Promise<WorkoutRow[]> {
    const day = await db.day(op.date)
    const row = rowOf(day.filter((r) => Array.isArray(r.sets)), op)
    const had = (row?.sets ?? []) as WSet[]
    const sets = apply(had, op)
    const empty = !readSets(sets).length
    if (!row) {
      if (!empty) await db.insert({ id: op.row, date: op.date, time: op.time, split: op.split, exercise: op.exercise, sets, notes: op.notes })
    } else if (JSON.stringify(sets) !== JSON.stringify(had)) {
      if (!(await (empty ? db.remove(row.id, had) : db.update(row.id, sets, had)))) {
        if (tries > 1) return write(op, tries - 1) // another device was faster: read again
        throw new Error('No row was changed')
      }
    }
    const rest = (base ?? []).filter((r) => r.id !== op.row)
    if (empty) return rest.filter((r) => r.id !== row?.id)
    const now = toRow({ ...(row ?? op), id: row?.id ?? op.row, sets })!
    const i = (base ?? []).findIndex((r) => r.id === now.id || r.id === op.row)
    return i < 0 ? [...rest, now] : (base ?? []).flatMap((r, j) => (j === i ? [now] : r.id === now.id || r.id === op.row ? [] : [r]))
  }

  // Sends in order. One exercise that fails keeps its later changes back, not the others.
  async function drain() {
    const stuck = new Set<string>()
    const slot = (o: Op) => `${o.date}|${name(o.exercise)}`
    for (;;) {
      const op = ops().find((o) => !stuck.has(slot(o)))
      if (!op) return
      try {
        const next = await write(op)
        sent.push(op)
        keep(ops().filter((o) => o.op !== op.op))
        changed(next)
      } catch {
        stuck.add(slot(op))
      }
    }
  }
  let running: Promise<void> | null = null
  const send = (): Promise<void> => (running ??= drain().finally(() => (running = null)))

  function push(row: WorkoutRow | null, place: Place, change: Change, notes: string): Promise<void> {
    if (!change.add.length && !change.edit.length && !change.remove.length) return Promise.resolve()
    const { date, time, split, exercise } = place
    keep([...ops(), { op: crypto.randomUUID(), row: row?.id ?? crypto.randomUUID(), date, time, split, exercise, notes, ...change }])
    changed()
    return send()
  }

  // The newest set of the day by its own time; one without a time counts from its row's.
  function newest(date: string): { row: WorkoutRow; index: number; set: WSet } | null {
    let best: { row: WorkoutRow; index: number; set: WSet } | null = null
    let top = -Infinity
    for (const row of (view ?? []).filter((r) => r.date === date)) {
      row.sets.forEach((set, index) => {
        const t = Date.parse(set.at ?? `${row.date}T${row.time}`)
        if (t >= top) [best, top] = [{ row, index, set }, t]
      })
    }
    return best
  }

  return {
    rows: () => view,
    waiting: () => ops().length,
    // The workout days a load found, put right for sets it could not know of yet.
    days: (found: string[]): string[] => {
      const days = new Set(found)
      const rows = view ?? overlay([], ops())
      const has = (date: string) => rows.some((r) => r.date === date && r.sets.length)
      for (const o of sent) if (has(o.date)) days.add(o.date)
      for (const o of ops()) {
        if (has(o.date)) days.add(o.date)
        else if (view) days.delete(o.date)
      }
      return [...days]
    },
    subscribe: (f: () => void) => {
      listeners.add(f)
      return () => void listeners.delete(f)
    },
    load,
    send,
    newest,
    log: ({ row, set, ...place }: Place & { row: WorkoutRow | null; set: WSet }) =>
      push(row, place, diff([], [set]), 'saulog-next'),
    saveCard: ({ row, opened, next, ...place }: Place & { row: WorkoutRow | null; opened: WSet[]; next: CardSet[] }) =>
      push(row, place, diff(opened, next), 'saulog-next by hand'),
    undo: (date: string): Promise<void> => {
      const n = newest(date)
      if (!n) return Promise.resolve()
      const next = n.row.sets.map((s, from) => ({ ...s, from })).filter((_, i) => i !== n.index)
      return push(n.row, n.row, diff(n.row.sets, next), 'saulog-next')
    },
  }
}

// The by-hand card as it opens: an assisted set shows its help as plus kg with the switch on.
// Both always come from here together, or Save would flip the sign.
export type Draft = { w: string; r: string; at?: string; from?: number }
export function openCard(row: WorkoutRow | null, exercise: string): { sets: Draft[]; assisted: boolean } {
  if (!row) return { sets: [{ w: '', r: '' }], assisted: /assist/i.test(exercise) }
  const assisted = row.sets.some((s) => s.weight < 0)
  return { assisted, sets: row.sets.map((s, from) => ({ w: String(assisted ? Math.abs(s.weight) : s.weight), r: String(s.reps), at: s.at, from })) }
}
