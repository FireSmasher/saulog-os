// One tap, one row, also when the reply got lost. The row id is made on the phone; a save that
// failed keeps it for the next tap on the same food, so that tap writes the same row again.
// `seen`: the lost save did arrive and its row is on screen, so this tap is a second serving.
const failed = new Map<string, string>()

export async function saveOnce<T>(what: string, seen: (id: string) => boolean, save: (id: string) => Promise<T>): Promise<T> {
  const before = failed.get(what)
  failed.delete(what)
  const id = before && !seen(before) ? before : crypto.randomUUID()
  try {
    return await save(id)
  } catch (e) {
    failed.set(what, id)
    throw e
  }
}

// The same for a whole meal: one save, and every row keeps its own id for the next try.
export const saveAllOnce = <T>(whats: string[], seen: (id: string) => boolean, save: (ids: string[]) => Promise<T>, ids: string[] = []): Promise<T> =>
  ids.length === whats.length ? save(ids) : saveOnce(whats[ids.length], seen, (id) => saveAllOnce(whats, seen, save, [...ids, id]))
