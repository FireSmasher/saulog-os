// When a picture was taken, as the phone that took it showed the time. iOS gives a picked picture
// the date of the picking, so only the time written inside the picture counts.
import { addDays, localDate } from './day.ts'

export type Taken = { date: string; time: string }

// Null: no time inside (WhatsApp takes it out), or one that cannot be true. Then the app asks.
export function takenAt(bytes: ArrayBuffer, today = localDate()): Taken | null {
  const v = new DataView(bytes)
  // JPEG, HEIC and PNG keep the same block in different places, so look for its first four bytes.
  for (let i = 0; i + 8 < v.byteLength; i++) {
    const head = v.getUint8(i)
    if (head !== 0x49 && head !== 0x4d) continue
    const mark = v.getUint32(i)
    if (mark !== 0x49492a00 && mark !== 0x4d4d002a) continue
    try {
      const t = originalTime(v, i, mark === 0x49492a00)
      const m = t && /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d)/.exec(t)
      if (!m) continue
      const date = `${m[1]}-${m[2]}-${m[3]}`
      // Tomorrow can be true: he flew west.
      if (addDays(date, 0) === date && m[4] < '24:00' && m[4].slice(3) < '60' && date >= '2000-01-01' && date <= addDays(today, 1)) return { date, time: m[4] }
    } catch {
      // ran off the end: these bytes only looked like the start
    }
  }
  return null
}

function originalTime(v: DataView, start: number, little: boolean): string | null {
  const find = (dir: number, tag: number) => {
    const n = v.getUint16(start + dir, little)
    for (let k = 0; k < n; k++) if (v.getUint16(start + dir + 2 + k * 12, little) === tag) return v.getUint32(start + dir + 2 + k * 12 + 8, little)
    return null
  }
  const exif = find(v.getUint32(start + 4, little), 0x8769)
  const at = exif && find(exif, 0x9003) // DateTimeOriginal
  return at ? String.fromCharCode(...new Uint8Array(v.buffer, start + at, 19)) : null
}

// Pictures less than 20 minutes apart are one meal: the whole table and its close-ups. His Mac
// uses the same 20 minutes (scripts/food-photos.mjs).
const SAME_MEAL = 20
export const MAX_PICTURES = 8 // of one meal; food-parse takes no more
const minutes = (t: Taken) => Date.parse(`${t.date}T${t.time}:00Z`) / 60_000
export const apart = (a: Taken, b: Taken) => Math.abs(minutes(a) - minutes(b))
// His own pictures and the ones his Mac found. Closer, because foods on the Mac's copy are left out
// by themselves: a dessert a quarter of an hour later must stay.
export const sameMeal = (a: Taken, b: Taken) => apart(a, b) < 5

// Oldest first. Pictures without a time go with the only meal there is, else they are their own.
export function byMeal<T extends { at: Taken | null }>(pics: T[]): T[][] {
  const out: T[][] = []
  for (const p of pics.filter((x) => x.at).sort((a, b) => minutes(a.at!) - minutes(b.at!))) {
    const last = out.at(-1)
    if (last && apart(last.at(-1)!.at!, p.at!) < SAME_MEAL) last.push(p)
    else out.push([p])
  }
  const undated = pics.filter((x) => !x.at)
  if (!undated.length) return out
  if (out.length === 1) out[0].push(...undated)
  else out.push(undated)
  return out
}

// Every picture of a meal is kept, and the name of the first one says how many there are, so they
// are all shown and all deleted: 1305-app-1a2b3c4d-x3.jpg, and next to it ...-x3-2.jpg and ...-x3-3.jpg.
export const pathOfMeal = (start: string, pictures: number) => `${start}${pictures > 1 ? `-x${pictures}` : ''}.jpg`
export const picturesOf = (path: string): string[] =>
  Array.from({ length: Number(/-x([2-8])\.jpg$/.exec(path)?.[1] ?? 1) }, (_, i) => (i ? path.replace(/\.jpg$/, `-${i + 1}.jpg`) : path))

// The day and minute in a stored photo's name: <user>/2027-01-01/1305-app-1a2b3c4d.jpg
export function takenOf(path: string): Taken {
  const [, date, name = ''] = path.split('/')
  return { date, time: `${name.slice(0, 2)}:${name.slice(2, 4)}` }
}
