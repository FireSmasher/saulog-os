// Pure logic for logging a meal: the food library, search, the spoken-grams parser and
// the plate maths. No network, no React, tested by `npm test`.
import type { FoodLog } from './day'
import { decide, noteOf, type Lesson, type Near } from './doubles.ts'

export type Per100 = { kcal: number; protein: number; carb: number; fat: number }

export type Food = Per100 & {
  name: string
  barcode?: string
  mine?: number // how many days he logged it in the history window (0 = library only)
  lastGrams?: number
  guess?: boolean // the numbers are an estimate, not from a list or a packet
}

export type Source = 'said' | 'photo' | 'barcode' | 'search' | 'typed'

export type PlateItem = {
  key: string
  name: string
  grams: number
  per100: Per100
  source: Source
  // true when a number is not from him: grams guessed from the photo, or nutrition
  // estimated by the AI because no food in his library matched.
  gramsGuess: boolean
  nutritionGuess: boolean
  barcode?: string
  unmatched?: boolean // no nutrition at all yet: he has to pick a food
  read?: string // what the photo reader first said, "Chicken 150": his fix is learned from this
  at?: [number, number] // where it is on the photo, percent from the left and the top
  said?: string // the words it came from, "rice|200", see retype
  from?: string[] // the names it was typed or read by, see addRead
  fixed?: boolean // he changed the food or the weight by hand: a photo read later leaves it
}

const round1 = (n: number) => Math.round(n * 10) / 10

// ---------- Library ----------

// data/foods.json rows: [name, kcal, protein, carb, fat, barcode] per 100 g.
export type LibraryRow = [string, number, number, number, number, string]

export function libraryFromRows(rows: LibraryRow[]): Food[] {
  return rows.map(([name, kcal, protein, carb, fat, barcode]) => ({
    name, kcal, protein, carb, fat, ...(barcode ? { barcode } : {}),
  }))
}

// His own foods, from his past rows: nutrition per 100 g worked back from what he logged.
export function foodsFromHistory(history: FoodLog[]): Food[] {
  const byName = new Map<string, { latest: FoodLog; days: Set<string> }>()
  for (const l of history) {
    if (!(l.grams > 0)) continue
    const key = norm(l.name)
    if (!key) continue
    const cur = byName.get(key)
    if (!cur) byName.set(key, { latest: l, days: new Set([l.date]) })
    else {
      cur.days.add(l.date)
      if (l.date + l.time > cur.latest.date + cur.latest.time) cur.latest = l
    }
  }
  return [...byName.values()].map(({ latest: l, days }) => ({
    name: l.name,
    kcal: round1((l.kcal / l.grams) * 100),
    protein: round1((l.protein / l.grams) * 100),
    carb: round1((l.carb / l.grams) * 100),
    fat: round1((l.fat / l.grams) * 100),
    mine: days.size,
    lastGrams: l.grams,
    ...(l.item_id && /^\d{8,14}$/.test(l.item_id) ? { barcode: l.item_id } : {}),
  }))
}

export function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9% ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Plural to singular, enough for food words ("eggs" -> "egg", "berries" -> "berry").
function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 4 && w.endsWith('oes')) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

const STOP = new Set(['of', 'the', 'a', 'an', 'some', 'with', 'and', 'my', 'i', 'had', 'ate', 'about', 'around', 'like'])

function words(s: string): string[] {
  return norm(s).split(' ').filter((w) => w && !STOP.has(w)).map(stem)
}

// Every query word must appear in the name (start of a word counts more). His own
// foods rank first, then shorter names, so "chicken" finds his usual chicken breast.
export function search(foods: Food[], query: string, limit = 12): Food[] {
  const q = words(query)
  if (!q.length) return []
  const scored: { f: Food; s: number }[] = []
  for (const f of foods) {
    const w = words(f.name)
    let s = 0
    let ok = true
    for (const t of q) {
      if (w.includes(t)) s += 3
      else if (w.some((x) => x.startsWith(t))) s += 2
      else if (t.length >= 4 && w.some((x) => x.includes(t))) s += 1
      else {
        ok = false
        break
      }
    }
    if (!ok) continue
    if (f.mine) s += 4 + Math.min(f.mine, 10) / 2
    s -= Math.max(0, w.length - q.length) * 0.35
    scored.push({ f, s })
  }
  return scored.sort((a, b) => b.s - a.s || a.f.name.length - b.f.name.length).slice(0, limit).map((x) => x.f)
}

export function bestMatch(foods: Food[], name: string): Food | null {
  return search(foods, name, 1)[0] ?? null
}

// Scanners report the same product as UPC-A (12 digits) or EAN-13 with a leading 0.
export function barcodeVariants(code: string): string[] {
  const c = code.trim()
  const out = [c]
  if (c.length === 12) out.push('0' + c)
  if (c.length === 13 && c.startsWith('0')) out.push(c.slice(1))
  return out
}

export function findBarcode(foods: Food[], code: string): Food | null {
  const v = barcodeVariants(code)
  // His own row first: it carries his usual grams.
  return foods.find((f) => f.mine && f.barcode && v.includes(f.barcode)) ?? foods.find((f) => f.barcode && v.includes(f.barcode)) ?? null
}

// ---------- Spoken grams ----------

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100, half: 0.5,
}

// Typical weight of one piece, for "two eggs" with no grams said.
const PIECE: [RegExp, number][] = [
  [/egg/, 60], [/banana/, 120], [/apple/, 180], [/orange/, 150], [/slice|toast|bread/, 40],
  [/tortilla|wrap/, 60], [/kiwi/, 75], [/bar\b|protein bar/, 50], [/scoop|whey|shake/, 30],
  [/croissant/, 60], [/bagel/, 95], [/date/, 8], [/clementine|mandarin/, 70], [/potato/, 170],
]

export type Said = { name: string; grams: number; gramsGuess: boolean }

// "200 grams chicken breast, 60 g oats and two eggs" ->
// [{chicken breast 200}, {oats 60}, {eggs 120 (guess)}]
export function parseSpoken(text: string): Said[] {
  const cleaned = text
    .toLowerCase()
    .replace(/(\d),(\d{3})\b/g, '$1$2') // 1,200 -> 1200
    .replace(/(\d),(\d)/g, '$1.$2') // 1,5 -> 1.5
  const parts = cleaned
    .split(/,|;|\.\s|\n|\band then\b|\bthen\b|\bplus\b|\band\b|\bwith\b|\balso\b/)
    .map((p) => p.trim())
    .filter(Boolean)
  const out: Said[] = []
  for (const part of parts) {
    let rest = ` ${part} `
    let grams: number | null = null
    let pieces: number | null = null
    // number words to digits: "two hundred" -> 200, "a hundred and fifty" handled by split
    rest = rest.replace(/\b(a|an|one|two|three|four|five|six|seven|eight|nine)\s+hundred\b/g, (_m, w: string) => ` ${NUMBER_WORDS[w] * 100} `)
    rest = rest.replace(/\b(half)\s+(a\s+)?(kilo|kg)\b/g, ' 500 g ')
    rest = rest.replace(
      /\b(a|an|one|two|three|four|five|half)\s+(heaped\s+|level\s+)?(tablespoons?|tbsp|spoons?|teaspoons?|tsp|cups?|scoops?)\b/g,
      (_m, w: string, _h: string, u: string) => ` ${NUMBER_WORDS[w]} ${u} `,
    )
    const m = rest.match(
      /(\d+(?:\.\d+)?)\s*(kilograms?|kilos?|kg|grams?|gramm|gr|g|millilit(?:er|re)s?|ml|lit(?:er|re)s?|l|tablespoons?|tbsp|spoons?|teaspoons?|tsp|cups?|scoops?)?\b/,
    )
    if (m) {
      const n = parseFloat(m[1])
      const unit = m[2] ?? ''
      // Kitchen measures: a tablespoon of oil is about 14 g, of most things about 15 g.
      if (/^(tablespoon|tbsp|spoon)/.test(unit)) grams = n * 15
      else if (/^(teaspoon|tsp)/.test(unit)) grams = n * 5
      else if (/^cup/.test(unit)) grams = n * 240
      else if (/^scoop/.test(unit)) grams = n * 30
      else if (/^k/.test(unit)) grams = n * 1000
      else if (/^l|^lit/.test(unit)) grams = n * 1000
      else if (unit) grams = n
      else if (n > 20) grams = n // a bare big number is grams
      else pieces = n
      rest = rest.replace(m[0], ' ')
    } else {
      const w = rest.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|a|an|half)\b/)
      if (w) {
        pieces = NUMBER_WORDS[w[1]]
        rest = rest.replace(w[0], ' ')
      }
    }
    const name = rest
      .replace(/\b(of|the|some|i had|i ate|had|ate|about|around|roughly|like|piece|pieces|portion|portions|grams?)\b/g, ' ')
      .replace(/[^a-z0-9äöüß%' -]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!name || name.length < 2) continue
    if (grams !== null) out.push({ name, grams: Math.round(grams), gramsGuess: false })
    else {
      const per = PIECE.find(([re]) => re.test(name))?.[1]
      const count = pieces ?? 1
      out.push({ name, grams: Math.round(count * (per ?? 100)), gramsGuess: true })
    }
  }
  return out
}

// ---------- Plate maths ----------

// Also the id of its row in food_logs, so logging the plate again after a lost reply is no double.
export const newKey = (): string => crypto.randomUUID()

export function itemFromFood(food: Food, grams: number, source: Source, gramsGuess = false): PlateItem {
  return {
    key: newKey(),
    name: food.name,
    grams,
    per100: { kcal: food.kcal, protein: food.protein, carb: food.carb, fat: food.fat },
    source,
    gramsGuess,
    nutritionGuess: !!food.guess,
    ...(food.barcode ? { barcode: food.barcode } : {}),
  }
}

export function itemFromSaid(foods: Food[], s: Said): PlateItem {
  const f = bestMatch(foods, s.name)
  const said = `${norm(s.name)}|${s.gramsGuess ? '' : s.grams}`
  if (f) return { ...itemFromFood(f, s.grams, 'said', s.gramsGuess), said, from: [norm(s.name), norm(f.name)] }
  return {
    said, from: [norm(s.name)], key: newKey(), name: s.name, grams: s.grams, per100: { kcal: 0, protein: 0, carb: 0, fat: 0 },
    source: 'said', gramsGuess: s.gramsGuess, nutritionGuess: false, unmatched: true,
  }
}

// A food in no list that his Mac looked up. It is still the food he typed.
export const itemFromEstimate = (i: PlateItem, f: Food): PlateItem => ({
  ...itemFromFood(f, i.gramsGuess ? f.lastGrams! : i.grams, 'said', i.gramsGuess),
  key: i.key, said: i.said, from: [...(i.from ?? []), norm(f.name)],
})

const names = (i: PlateItem) => [...(i.from ?? []), norm(i.name)]
const like = (a: PlateItem) => (b: PlateItem) => names(a).some((n) => names(b).includes(n))

// He changed the text. What was on the plate for the same words stays as he left it: the food, the
// weight, and off it when he took it off (`gone`). Another weight in the text counts for that food.
// So does a food the photo put there: typing it says more about it, it is not a second one.
export function retype(plate: PlateItem[], gone: string[], fresh: PlateItem[]): { items: PlateItem[]; gone: string[]; back: PlateItem[] } {
  const old = plate.filter((i) => i.said)
  const seen = plate.filter((i) => !i.said && i.from) // `from` without `said`: read from the photo
  const off = [...gone]
  const still: string[] = []
  const left = fresh.filter((n) => {
    const at = off.indexOf(n.said!)
    if (at >= 0) still.push(...off.splice(at, 1))
    return at < 0
  })
  const take = (list: PlateItem[], match: (o: PlateItem) => boolean) => {
    const at = list.findIndex(match)
    return at < 0 ? undefined : list.splice(at, 1)[0]
  }
  const same = left.map((n) => take(old, (o) => o.said === n.said)) // first, so no other line takes it
  const word = (i: PlateItem) => i.said!.split('|')[0]
  const items = left.map((n, at) => {
    if (same[at]) return same[at]
    const o = take(old, (x) => word(x) === word(n)) ?? take(seen, (x) => like(n)(x.from!.includes(norm(x.name)) ? x : { ...x, from: undefined })) // swapped: only its new name counts
    return o ? { ...o, said: n.said, ...(!n.gramsGuess && { grams: n.grams, gramsGuess: false }) } : n
  })
  const kept = plate.filter((i) => !i.said && !items.some((n) => n.key === i.key))
  // He deleted the words of a food the photo saw too: the food is still there.
  const back = old.filter((o) => o.source === 'photo' || o.read).map((o) => ({ ...o, said: undefined }))
  return { items: [...kept, ...back, ...items], gone: still, back }
}

export const byHand = (i: PlateItem) => i.fixed || (i.source !== 'said' && i.source !== 'photo')

// The Mac has read the photo. What he did by hand stays, and that food does not come a second time.
// The rest makes way for the reading, but grams he typed count. `left`: foods the reading does not
// name. It may call them something else, so they do not come back by themselves: tell him.
export function addRead(plate: PlateItem[], read: PlateItem[]): { items: PlateItem[]; left: PlateItem[] } {
  const his = plate.filter(byHand)
  const open = [...his]
  const rest = plate.filter((i) => !byHand(i))
  const fresh = read.flatMap((r) => {
    const mine = open.findIndex(like(r))
    if (mine >= 0) return open.splice(mine, 1), []
    const at = rest.findIndex(like(r))
    if (at < 0) return [r]
    const [{ said, grams, gramsGuess }] = rest.splice(at, 1)
    return [{ ...r, said, ...(said && !gramsGuess && { grams, gramsGuess }) }]
  })
  const twin = (i: PlateItem) => !!i.said && his.some(like(i)) // the same food typed twice, he fixed one
  return { items: [...his, ...rest.filter(twin), ...fresh], left: rest.filter((i) => !twin(i)) }
}

// One food read by the AI. A match in his foods wins over the AI's estimate. `strict` is for
// meals logged without him looking: then his own food must also be close in calories.
export type AiItem = {
  name: string
  grams: number
  grams_said: boolean
  kcal_100g: number
  protein_100g: number
  carb_100g: number
  fat_100g: number
  seen_in_photo: boolean
  x?: number // middle of the food on the photo, percent from the left and the top
  y?: number
  same?: unknown // the logged food it may be, see doubles.ts
  twice?: unknown
}

export function itemFromAi(foods: Food[], a: AiItem, strict = false): PlateItem {
  const match = bestMatch(foods, a.name)
  const close = match && a.kcal_100g > 0 && Math.abs(match.kcal - a.kcal_100g) / a.kcal_100g < 0.35
  const food = close || (match?.mine && !strict) ? match : null
  return {
    key: newKey(),
    name: food ? food.name : a.name,
    from: [norm(a.name), norm(food?.name ?? a.name)],
    grams: Math.round(a.grams),
    per100: food
      ? { kcal: food.kcal, protein: food.protein, carb: food.carb, fat: food.fat }
      : { kcal: a.kcal_100g, protein: a.protein_100g, carb: a.carb_100g, fat: a.fat_100g },
    source: a.grams_said ? 'said' : 'photo',
    gramsGuess: !a.grams_said,
    nutritionGuess: !food,
    ...(food?.barcode ? { barcode: food.barcode } : {}),
  }
}

// A food that is in no list, under the name he typed. Null while a number is missing or impossible.
// `guess`: the estimate the numbers started from; once he changes one, they are his.
export function ownFood(name: string, typed: Record<keyof Per100, string>, guess: Food | null = null): Food | null {
  const num = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : 0)
  const per = { kcal: num(typed.kcal), protein: num(typed.protein), carb: num(typed.carb), fat: num(typed.fat) }
  const ok = (n: number, max: number) => n >= 0 && n <= max
  const clean = name.trim().replaceAll('|', ' ').slice(0, 120)
  if (!norm(clean) || !typed.kcal.trim() || !ok(per.kcal, 900) || ![per.protein, per.carb, per.fat].every((n) => ok(n, 100))) return null
  const same = guess && (Object.keys(per) as (keyof Per100)[]).every((k) => per[k] === guess[k])
  return { name: clean, ...per, ...(same && { guess: true, lastGrams: guess.lastGrams }) }
}

// The reader may split one dish into its parts: together they are the food he named.
export function foodFromParts(name: string, parts: PlateItem[]): Food | null {
  const grams = parts.reduce((t, i) => t + i.grams, 0)
  if (!(grams > 0)) return null
  const t = plateTotals(parts)
  const per = (n: number) => String(round1((n * 100) / grams))
  const typed = { kcal: per(t.kcal), protein: per(t.protein), carb: per(t.carb), fat: per(t.fat) }
  const food = ownFood(name, typed)
  return food && { ...food, guess: true, lastGrams: Math.round(grams) }
}

// Rows for a meal nobody checks first. Ids come from the photo id, so a repeat is no double.
export function rowsFromSnap(id: string, date: string, time: string, foods: Food[], ai: unknown, near: Near[] = [], lessons: Lesson[] = []) {
  const ok = (n: unknown, max: number) => typeof n === 'number' && n >= 0 && n <= max
  return ((Array.isArray(ai) ? ai : []) as AiItem[])
    .filter((a) => a && typeof a.name === 'string' && a.name.trim() && ok(a.grams, 3000) && a.grams >= 1 && ok(a.kcal_100g, 900) &&
      ok(a.protein_100g, 100) && ok(a.carb_100g, 100) && ok(a.fat_100g, 100))
    .slice(0, 30)
    .map((a, n) => {
      const name = a.name.trim().slice(0, 120).replaceAll('|', ' ')
      // 0 and 0: the food is not on the photo.
      const at: [number, number] | undefined = ok(a.x, 100) && ok(a.y, 100) && (a.x || a.y) ? [Math.round(a.x!), Math.round(a.y!)] : undefined
      const key = id.slice(0, -2) + n.toString(16).padStart(2, '0')
      const row = toRow({ ...itemFromAi(foods, { ...a, name }, true), key, read: `${name} ${Math.round(a.grams)}`, at }, date, time)
      const double = decide(name, a.same, a.twice, near, lessons)
      return double ? { ...row, notes: row.notes + noteOf(double) } : row
    })
}

// A saved draft row back on the plate, so he can change it. 'typed' keeps it there when he adds more.
export function itemFromRow(r: MealRow): PlateItem {
  const per = (n: number) => (r.grams > 0 ? (n * 100) / r.grams : 0)
  const notes = r.notes ?? ''
  const at = notes.match(/\| at (\d+) (\d+)/)
  const read = notes.match(/\| read ([^|]+)/)?.[1].trim() ?? (/\bphoto\b/.test(notes) ? `${r.name} ${r.grams}` : undefined)
  return {
    ...(r.item_id && /^\d{8,14}$/.test(r.item_id) ? { barcode: r.item_id } : {}),
    ...(read && { read, from: [norm(splitRead(read)?.name ?? r.name)] }),
    at: at ? [Number(at[1]), Number(at[2])] : undefined,
    key: r.id, name: r.name, grams: r.grams, source: 'typed',
    per100: { kcal: per(r.kcal), protein: per(r.protein), carb: per(r.carb), fat: per(r.fat) },
    gramsGuess: notes.includes('grams guessed'), nutritionGuess: notes.includes('AI estimate'),
  }
}

export function itemNumbers(i: PlateItem): Per100 {
  const f = i.grams / 100
  return {
    kcal: round1(i.per100.kcal * f),
    protein: round1(i.per100.protein * f),
    carb: round1(i.per100.carb * f),
    fat: round1(i.per100.fat * f),
  }
}

export function plateTotals(items: PlateItem[]): Per100 {
  return items.reduce(
    (t, i) => {
      const n = itemNumbers(i)
      return { kcal: t.kcal + n.kcal, protein: t.protein + n.protein, carb: t.carb + n.carb, fat: t.fat + n.fat }
    },
    { kcal: 0, protein: 0, carb: 0, fat: 0 },
  )
}

export function sourceNote(i: PlateItem): string {
  const parts: string[] = []
  if (i.source === 'said') parts.push('said')
  if (i.source === 'photo') parts.push('photo')
  if (i.source === 'barcode') parts.push('barcode')
  if (i.source === 'search') parts.push('search')
  if (i.gramsGuess) parts.push('grams guessed')
  if (i.nutritionGuess) parts.push('AI estimate')
  return `saulog-next: ${parts.join(', ')}${i.read ? ` | read ${i.read}` : ''}${i.at ? ` | at ${i.at.join(' ')}` : ''}`
}

// The row that goes into food_logs. Same columns the old app writes.
export function toRow(i: PlateItem, date: string, time: string) {
  const n = itemNumbers(i)
  return {
    id: i.key, date, time, name: i.name, grams: i.grams, notes: sourceNote(i),
    kcal: n.kcal, protein: n.protein, carb: n.carb, fat: n.fat,
    is_restaurant: false, item_type: 'food', item_id: i.barcode ?? norm(i.name),
  }
}

// A row of a meal, still a draft or already logged.
export type DraftRow = ReturnType<typeof toRow>
export type MealRow = Pick<FoodLog, 'id' | 'name' | 'grams' | 'kcal' | 'protein' | 'carb' | 'fat' | 'item_id' | 'notes'>

// He ate only a part of it. What was read shrinks too, or the next full plate would be cut as well.
export function part(i: PlateItem, by: number): PlateItem {
  const read = splitRead(i.read ?? '')
  return { ...i, grams: Math.max(1, Math.round(i.grams * by)), ...(read && { read: `${read.name} ${Math.max(0.1, Math.round(read.grams * by * 10) / 10)}` }) }
}

// ---------- What he fixed before ----------

const splitRead = (read: string) => {
  const m = read.match(/^(.*) ([\d.]+)$/)
  return m ? { name: m[1], grams: Number(m[2]) } : null
}
export const sameFood = (a: string, b: string) => {
  const [x, y] = [words(a), words(b)]
  return x.length > 0 && y.length > 0 && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w)))
}

// The latest meal that looked like this one (at least half of the foods the same) tells what he
// changed: another food, or more or less of it. The same change is made here. Weights stay a guess.
export function remembered(rows: DraftRow[], history: FoodLog[]): DraftRow[] {
  const past = new Map<string, { log: FoodLog; read: { name: string; grams: number } }[]>()
  for (const log of history) {
    const read = splitRead(itemFromRow(log).read ?? '')
    if (!read || !(read.grams > 0)) continue
    const meal = log.id.slice(0, -2) // rows of one photo share all but the last two characters
    past.set(meal, [...(past.get(meal) ?? []), { log, read }])
  }
  const now = rows.map((r) => ({ r, read: splitRead(itemFromRow(r).read ?? `${r.name} ${r.grams}`)! }))
  const like = [...past.values()]
    .filter((p) => now.filter((n) => p.some((x) => sameFood(x.read.name, n.read.name))).length * 2 >= Math.max(p.length, now.length))
    .sort((a, b) => (b[0].log.date + b[0].log.time).localeCompare(a[0].log.date + a[0].log.time))[0]
  if (!like) return rows
  return now.map(({ r, read }) => {
    const hit = like.find((x) => sameFood(x.read.name, read.name))
    if (!hit) return r
    const other = !sameFood(hit.log.name, r.name)
    const grams = Math.max(1, Math.round((r.grams * hit.log.grams) / hit.read.grams / 5) * 5)
    if (!other && Math.abs(hit.log.grams / hit.read.grams - 1) < 0.02) return r
    const item = itemFromRow(r)
    const was = itemFromRow(hit.log)
    return toRow({ ...item, ...(other ? { name: was.name, per100: was.per100, barcode: was.barcode } : {}), grams, gramsGuess: true, source: 'photo', read: `${read.name} ${read.grams}` }, r.date, r.time)
  })
}
