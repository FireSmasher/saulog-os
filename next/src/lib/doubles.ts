// Is this food new, or one he already logged seen again (a close-up, the packet, the half eaten
// plate)? The Mac looks at the pictures and gives its opinion. What counts is decided here, so the
// model never drops a food on its own word alone: sure only soon after, with the same name and a
// picture of both, or when he answered the same twice before. Everything else becomes a question in Kain.
import { sameFood, type DraftRow } from './plate.ts'
import { apart, sameMeal, takenOf } from './photo-time.ts'

export type Near = { id: string; name: string; time: string; apart: number; photo: boolean } // a food logged around then, `apart` in minutes
export type Lesson = { name: string; as: string; apart: number; same: boolean; at?: number } // one answer of his
export type Double = Pick<Near, 'id' | 'name' | 'time' | 'apart'> & { sure: boolean; twice?: boolean } // no id: seen twice on the pictures of this meal. twice: that as well

export const NEAR_MIN = 180
const SURE_MIN = 30

// His last two answers on these foods agree: no need to ask again. "Same" holds up to the longest
// gap he said it for, "another one" from the shortest. null: nothing learned.
export function learned(lessons: Lesson[], name: string, as: string, apart: number): boolean | null {
  const last = lessons
    .filter((l) => (l.apart === 0) === (apart === 0) && ((sameFood(l.name, name) && sameFood(l.as, as)) || (sameFood(l.name, as) && sameFood(l.as, name))))
    .slice(-2)
  if (last.length < 2 || last[0].same !== last[1].same) return null
  const gaps = last.map((l) => l.apart)
  if (last[0].same) return apart <= Math.max(...gaps) ? true : null
  return apart >= Math.min(...gaps) ? false : null
}

// `guess`: what the Mac saw. null: a food of its own.
export function decide(name: string, guess: unknown, twice: unknown, near: Near[], lessons: Lesson[]): Double | null {
  const g = (guess ?? {}) as { id?: unknown; answer?: unknown }
  const hit = g.answer === 'same' || g.answer === 'unsure' ? near.find((n) => n.id === g.id) : undefined
  const as = hit ?? near.filter((n) => sameFood(n.name, name)).sort((a, b) => a.apart - b.apart)[0]
  const two = twice === true ? learned(lessons, name, name, 0) : true // true: one portion
  if (as) {
    const known = learned(lessons, name, as.name, Math.max(1, as.apart)) // 0 is for two in one meal
    // The Mac and his earlier answers do not agree: that is a question, so a wrong tap never teaches it for good.
    const sure = g.answer !== 'new' && (known ?? (!!hit && g.answer === 'same' && sameFood(as.name, name) && as.photo && as.apart <= SURE_MIN))
    if (known !== false || (hit && g.answer === 'same')) return { id: as.id, name: as.name, time: as.time, apart: as.apart, sure, ...(two !== true && { twice: true }) }
  }
  return two === true ? null : { id: '', name, time: '', apart: 0, sure: two === false }
}

// It travels in the notes of the draft row, and goes before the row is logged.
export const noteOf = (d: Double) => ` | double ${d.sure ? 1 : 0} ${d.apart} ${d.time || '-'} ${d.id || '-'} ${d.name.replaceAll('|', ' ')}${d.twice ? ' | twice' : ''}`
const NOTE = / \| double ([01]) (\d+) (\S+) (\S+) ([^|]+?)( \| twice)?(?= \||$)/
export function doubleOf(r: Pick<DraftRow, 'notes'>): Double | null {
  const m = r.notes.match(NOTE)
  return m && { sure: m[1] === '1', apart: Number(m[2]), time: m[3] === '-' ? '' : m[3], id: m[4] === '-' ? '' : m[4], name: m[5].trim(), ...(m[6] && { twice: true }) }
}
const clean = (r: DraftRow, by = 1): DraftRow => ({
  ...r, notes: r.notes.replace(NOTE, ''), ...(by !== 1 && { grams: r.grams * by, kcal: r.kcal * by, protein: r.protein * by, carb: r.carb * by, fat: r.fat * by }),
})

export type Asked = { row: DraftRow; double: Double }
// Where the food it may be is now: logged, in a photo that is about to log, in one that still waits
// for his answer, or gone.
export type Place = 'logged' | 'soon' | 'open' | 'gone'
type Photo = { id: string; own: boolean; date: string; time: string; since: number; path: string; rows: DraftRow[] | null }
type Logged = { id: string; name: string; date: string; time: string }
// `logs`: what is logged since `from`.
export function placeOf(s: Photo, photos: Photo[], logs: Logged[], from: string, d: Pick<Double, 'id' | 'name'>): Place {
  if (logs.some((l) => l.id === d.id)) return 'logged'
  const back = (x: Photo) => !!x.rows?.some((r) => s.rows?.some((y) => y.id === doubleOf(r)?.id)) // it points at this one
  const at = photos.find((x) => x.id !== s.id && x.rows?.some((r) => r.id === d.id))
  if (at) {
    // The Mac found the picture he put in himself: his own one counts.
    if (s.own && !at.own && sameMeal(takenOf(s.path), at)) return 'gone'
    // Each points at the other: the first one sent counts.
    if (back(at) && (at.since > s.since || (at.since === s.since && at.id > s.id))) return 'gone'
    return s.own && !at.own ? 'open' : 'soon'
  }
  // That photo is not read, or its foods did not load: wait for it. (A row has the id of its photo, but for the end.)
  if (photos.some((x) => x.id !== s.id && !x.rows && x.id.slice(0, -2) === d.id.slice(0, -2))) return 'soon'
  // Too long ago to know, or the same food came in with another photo at that time: he says.
  const like = (x: { name: string }) => sameFood(x.name, d.name)
  const other = logs.some((l) => like(l) && apart(l, s) <= NEAR_MIN) || photos.some((x) => x.id !== s.id && !back(x) && apart(x, s) <= NEAR_MIN && x.rows?.some(like))
  return s.date < from || other ? 'open' : 'gone'
}
// The Mac found a picture of a meal he put in himself. `own`: what he logged with it. The same name is
// that food, a name that looks like it or a food seen twice is a question, the rest is new.
export const besideOwn = (rows: DraftRow[], own: Logged[], at: { date: string; time: string }): DraftRow[] =>
  rows.map((r) => {
    const d = doubleOf(r)
    const exact = own.find((l) => l.name.trim().toLowerCase() === r.name.trim().toLowerCase())
    const as = exact ?? own.find((l) => sameFood(l.name, r.name))
    if (d?.id || !as) return r
    return { ...r, notes: clean(r).notes + noteOf({ id: as.id, name: as.name, time: as.time, apart: Math.max(1, apart(as, at)), sure: !!exact && !d, ...(d && { twice: true }) }) }
  })

// eat: counts. out: seen again, left out. ask: for him. wait: an earlier photo comes first.
// `told`: his answers by `keyOf`, true for the same one.
export const keyOf = (q: Asked) => (q.double.id ? q.row.id : q.row.id + '/2')
export function sift(rows: DraftRow[], place: (d: Double) => Place, told: Record<string, boolean>) {
  const res = { eat: [] as DraftRow[], out: [] as Asked[], ask: [] as Asked[], wait: false }
  for (const row of rows) {
    const double = doubleOf(row)
    // A food of its own. Seen twice on this meal: one or two?
    const count = () => {
      const q = { row: clean(row), double: double?.id ? { id: '', name: row.name, time: '', apart: 0, sure: false } : double! }
      if (!double || (double.id && !double.twice)) res.eat.push(q.row)
      else if (keyOf(q) in told || q.double.sure) res.eat.push(clean(row, told[keyOf(q)] ? 1 : 2))
      else res.ask.push(q)
    }
    const at = double?.id ? place(double) : 'gone'
    if (!double || at === 'gone') count()
    else if (row.id in told) (told[row.id] ? res.out.push({ row: clean(row), double }) : count())
    else if (at === 'soon') res.wait = true
    else if (double.sure && at === 'logged') res.out.push({ row: clean(row), double })
    else res.ask.push({ row: clean(row), double })
  }
  return res
}
export const lessonOf = ({ row, double }: Asked, same: boolean): Lesson => ({ name: row.name, as: double.name, apart: double.id ? Math.max(1, double.apart) : 0, same })

type Reply<T> = Promise<{ data: T | null; error: { message: string } | null }>
type Box = {
  list: (folder: string, o: { limit: number }) => Reply<{ name: string }[]>
  download: (path: string) => Reply<Blob>
  upload: (path: string, body: string, o: object) => Reply<unknown>
  remove: (paths: string[]) => Promise<unknown>
}
async function answers(box: Box, user: string) {
  const list = await box.list(`${user}/doubles`, { limit: 100 })
  if (list.error) throw list.error
  const files = (list.data ?? []).map((f) => `${user}/doubles/${f.name}`)
  const all = await Promise.all(
    files.map(async (path) => {
      const { data, error } = await box.download(path)
      if (error || !data) throw error ?? new Error('no answers')
      return JSON.parse(await data.text()) as Lesson[]
    }),
  )
  const once = new Map(all.flat().map((l) => [`${l.at} ${l.name} ${l.as}`, l]))
  return { files, lessons: [...once.values()].sort((a, b) => (a.at ?? 0) - (b.at ?? 0)) }
}
export const lessonsOf = async (box: Box, user: string) => (await answers(box, user)).lessons

// The storage lets him add and delete files, not overwrite them. So each answer writes a new file with
// all of them, and only then the files it has read go. Two phones at once lose nothing.
export async function saveLesson(box: Box, user: string, l: Lesson, at = Date.now()): Promise<void> {
  const { files, lessons } = await answers(box, user)
  const path = `${user}/doubles/${at}-${crypto.randomUUID().slice(0, 8)}.json`
  const { error } = await box.upload(path, JSON.stringify([...lessons, { ...l, at }].slice(-200)), { contentType: 'application/json', cacheControl: '0' })
  if (error) throw error
  if (files.length) await box.remove(files)
}
