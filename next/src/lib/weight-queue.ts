// Weigh-ins that wait on this phone until there is internet.
import { userKey } from './user-store.ts'
import type { WeightRow } from './weight.ts'

type Store = Pick<Storage, 'getItem' | 'setItem'>
export const key = (r: WeightRow) => `${r.date}|${r.time}`
const waitingKey = (uid: string) => userKey('weight-pending', uid)

export function readList(k: string, store: Store = localStorage): WeightRow[] {
  try {
    return (JSON.parse(store.getItem(k) || 'null') as WeightRow[] | null) ?? []
  } catch {
    return []
  }
}
export function writeList(k: string, v: WeightRow[], store: Store = localStorage): boolean {
  try {
    store.setItem(k, JSON.stringify(v))
    return true
  } catch {
    return false // the phone is full or blocked
  }
}

export function mergeWeights(a: WeightRow[], b: WeightRow[]): WeightRow[] {
  const m = new Map<string, WeightRow>()
  for (const r of [...a, ...b]) m.set(key(r), r)
  return [...m.values()].sort((x, y) => key(x).localeCompare(key(y)))
}

export const waitingWeights = (uid: string, store?: Store) => readList(waitingKey(uid), store).length

// It arrived: it moves from the waiting list to the saved one, so the card still shows it offline.
export function weightSent(uid: string, w: WeightRow, store?: Store): void {
  const saved = userKey('weights', uid)
  writeList(saved, mergeWeights(readList(saved, store), [w]), store)
  // The same minute typed again with another weight still has to go.
  writeList(waitingKey(uid), readList(waitingKey(uid), store).filter((x) => key(x) !== key(w) || x.kg !== w.kg), store)
}

export async function sendWaitingWeights(uid: string, save: (w: WeightRow) => Promise<void>, store?: Store): Promise<void> {
  for (const w of readList(waitingKey(uid), store)) {
    try {
      await save(w)
    } catch (e) {
      if ((e as { code?: unknown } | null)?.code) continue // the server refuses this one, not the others
      return // no internet: the rest would fail too
    }
    weightSent(uid, w, store)
  }
}
