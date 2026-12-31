// What the app keeps on the phone, per account. Without the account in the key, a second
// person signing in on this phone would see, and send as their own, what the first one left.
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export const userKey = (name: string, uid: string) => `saulog-next-${name}:${uid}`

// The account signed in on this phone, read without waiting for Supabase ('' when signed out).
export function storedUser(store: Pick<Store, 'getItem'>): string {
  try {
    return (JSON.parse(store.getItem('saulog-next-auth') || 'null') as { user?: { id?: string } } | null)?.user?.id ?? ''
  } catch {
    return ''
  }
}

// The sign-in as the phone keeps it. Its hour can be over and with no internet it cannot renew, but
// he is still signed in: his saved day and his sets stay open.
export function storedSession<T extends { user: { id: string } }>(store: Pick<Store, 'getItem'>): T | null {
  try {
    const s = JSON.parse(store.getItem('saulog-next-auth') || 'null') as T | null
    return s?.user?.id ? s : null
  } catch {
    return null
  }
}

const OLD = ['weights', 'weight-pending', 'rest', 'clock', 'sessions', 'session-dirty', 'session-backfill-v1', 'added', 'rest-days', 'milestones']

const union = (a: unknown[], b: unknown[]) => [...new Map([...a, ...b].map((x) => [JSON.stringify(x), x])).values()]
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
// Both present: an old version of the app wrote after the move, so `late` is the newer one.
function add(kept: unknown, late: unknown): unknown {
  if (Array.isArray(kept) && Array.isArray(late)) return union(kept, late)
  if (isObject(kept) && isObject(late))
    return { ...kept, ...Object.fromEntries(Object.entries(late).map(([k, v]) => [k, Array.isArray(v) && Array.isArray(kept[k]) ? union(kept[k], v) : v])) }
  return late ?? kept
}

// Data from before the keys had an account goes to the one signed in now. The old key is only
// removed once the new one is written.
// shortcut: the old keys do not say whose they are, so the first account to open this version gets them.
export function adoptOldKeys(uid: string, store: Store): void {
  for (const name of OLD) {
    const old = `saulog-next-${name}`
    try {
      const late = store.getItem(old)
      if (late === null) continue
      const kept = store.getItem(userKey(name, uid))
      store.setItem(userKey(name, uid), kept === null ? late : JSON.stringify(add(JSON.parse(kept), JSON.parse(late))))
      store.removeItem(old)
    } catch {
      // storage full or blocked: the old key stays for the next open
    }
  }
}
