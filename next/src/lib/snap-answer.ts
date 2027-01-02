// Yes or No to a photo that waits. Another phone may have answered it already, so this looks first:
// a meal he corrected or deleted there must not come back from the draft this phone still holds.
// Pure: the database is passed in, so `npm test` covers it.
import type { FoodLog } from './day.ts'
import type { DraftRow } from './plate.ts'

export type SnapDb = {
  logs: (id: string) => Promise<string[] | null> // the food rows of a photo, [] while it waits, null when it is gone
  rows: (ids: string[]) => Promise<FoodLog[]>
  put: (rows: DraftRow[]) => Promise<FoodLog[]>
  mark: (id: string, logs: string[]) => Promise<void>
  drop: (id: string) => Promise<boolean> // only a photo that waits. false: there was none
}
export type Logged = { rows: FoodLog[]; by: 'here' | 'elsewhere' | 'gone' }

// `typed`: he looked at these weights just now. Else a row that a cut-off try has saved already stays
// as it is, he may have corrected it since.
export async function yes(db: SnapDb, id: string, rows: DraftRow[], typed: boolean): Promise<Logged> {
  const logs = await db.logs(id)
  if (!logs) return { rows: [], by: 'gone' }
  if (logs.length) return { rows: await db.rows(logs), by: 'elsewhere' }
  const have = typed ? [] : await db.rows(rows.map((r) => r.id))
  const todo = rows.filter((r) => !have.some((h) => h.id === r.id))
  const saved = [...have, ...(todo.length ? await db.put(todo) : [])]
  await db.mark(id, saved.map((l) => l.id))
  return { rows: saved, by: 'here' }
}

// false: its meal is logged, so the photo stays.
export const no = async (db: SnapDb, id: string): Promise<boolean> => (await db.drop(id)) || !(await db.logs(id))?.length
