import { test } from 'node:test'
import assert from 'node:assert/strict'
import { itemFromRow, part, remembered, rowsFromSnap,
  barcodeVariants,
  findBarcode,
  foodsFromHistory,
  itemFromAi,
  itemFromFood,
  itemFromSaid,
  itemNumbers,
  parseSpoken,
  retype,
  addRead,
  itemFromEstimate,
  plateTotals,
  search,
  ownFood,
  foodFromParts,
  toRow,
  type Food,
} from './plate.ts'
import type { FoodLog } from './day.ts'

const lib: Food[] = [
  { name: 'Chicken breast, raw', kcal: 165, protein: 31, carb: 0, fat: 3.6 },
  { name: 'Chicken thigh, raw, skinless', kcal: 179, protein: 24, carb: 0, fat: 8.5 },
  { name: 'Oats, rolled', kcal: 380, protein: 13, carb: 60, fat: 7 },
  { name: 'Egg, whole, raw', kcal: 143, protein: 12.6, carb: 0.7, fat: 9.5 },
  { name: 'Skyr natur (Arla)', kcal: 63, protein: 11, carb: 4, fat: 0.2, barcode: '4000000000001' },
]

test('spoken grams: units, order, pieces', () => {
  assert.deepEqual(parseSpoken('200 grams chicken breast, 60 g oats and two eggs'), [
    { name: 'chicken breast', grams: 200, gramsGuess: false },
    { name: 'oats', grams: 60, gramsGuess: false },
    { name: 'eggs', grams: 120, gramsGuess: true },
  ])
  assert.deepEqual(parseSpoken('rice 250g'), [{ name: 'rice', grams: 250, gramsGuess: false }])
  assert.deepEqual(parseSpoken('half a kilo of skyr'), [{ name: 'skyr', grams: 500, gramsGuess: false }])
  assert.deepEqual(parseSpoken('two hundred grams of greek yogurt'), [{ name: 'greek yogurt', grams: 200, gramsGuess: false }])
  assert.deepEqual(parseSpoken('1,5 kg potatoes'), [{ name: 'potatoes', grams: 1500, gramsGuess: false }])
  assert.deepEqual(parseSpoken('300 ml milk'), [{ name: 'milk', grams: 300, gramsGuess: false }])
  assert.deepEqual(parseSpoken('a spoon of olive oil'), [{ name: 'olive oil', grams: 15, gramsGuess: false }])
  assert.deepEqual(parseSpoken('2 tsp honey'), [{ name: 'honey', grams: 10, gramsGuess: false }])
  assert.deepEqual(parseSpoken('one scoop whey'), [{ name: 'whey', grams: 30, gramsGuess: false }])
  assert.deepEqual(parseSpoken('a banana'), [{ name: 'banana', grams: 120, gramsGuess: true }])
})

test('search: every word must match, his foods first', () => {
  assert.equal(search(lib, 'chicken')[0].name, 'Chicken breast, raw')
  assert.equal(search(lib, 'eggs')[0].name, 'Egg, whole, raw')
  assert.equal(search(lib, 'chicken oats').length, 0)
  const mine: Food[] = [...lib, { name: 'Chicken thigh fillet', kcal: 180, protein: 25, carb: 0, fat: 9, mine: 6 }]
  assert.equal(search(mine, 'chicken')[0].name, 'Chicken thigh fillet')
})

test('said items match the library and keep his grams', () => {
  const i = itemFromSaid(lib, { name: 'chicken breast', grams: 200, gramsGuess: false })
  assert.equal(i.name, 'Chicken breast, raw')
  assert.deepEqual(itemNumbers(i), { kcal: 330, protein: 62, carb: 0, fat: 7.2 })
  const u = itemFromSaid(lib, { name: 'zzz unknown', grams: 50, gramsGuess: false })
  assert.equal(u.unmatched, true)
})

test('a food that is in no list: his numbers, or an estimate that says so', () => {
  const typed = { kcal: '155', protein: '2,1', carb: '', fat: '3.2' }
  assert.deepEqual(ownFood(' Halo-halo | big ', typed), { name: 'Halo-halo   big', kcal: 155, protein: 2.1, carb: 0, fat: 3.2 })
  // Never a silent 0, never an impossible number.
  for (const bad of [{ kcal: '' }, { kcal: '-5' }, { kcal: '1550' }, { protein: '120' }, { kcal: 'abc' }]) assert.equal(ownFood('Halo-halo', { ...typed, ...bad }), null)
  assert.equal(ownFood('  ', typed), null)
  assert.equal(ownFood('Water', { ...typed, kcal: '0' })?.kcal, 0)

  const ai = { grams_said: false, seen_in_photo: false }
  const parts = [
    { ...ai, name: 'Pandesal', grams: 50, kcal_100g: 285, protein_100g: 8.5, carb_100g: 58, fat_100g: 3.5 },
    { ...ai, name: 'Cheese', grams: 20, kcal_100g: 350, protein_100g: 20, carb_100g: 3, fat_100g: 28 },
  ].map((a) => itemFromAi([], a))
  const guess = foodFromParts('pandesal with cheese', parts)!
  assert.deepEqual(guess, { name: 'pandesal with cheese', kcal: 303.6, protein: 11.9, carb: 42.3, fat: 10.6, guess: true, lastGrams: 70 })
  assert.equal(foodFromParts('asdfgh', []), null)
  const same = { kcal: '303.6', protein: '11.9', carb: '42.3', fat: '10.6' }
  assert.match(toRow(itemFromFood(ownFood(guess.name, same, guess)!, 70, 'search'), '2027-01-02', '12:00').notes, /AI estimate/)
  assert.equal(ownFood(guess.name, { ...same, kcal: '250' }, guess)?.guess, undefined)
})

test('typing more leaves the foods he corrected alone', () => {
  const read = (t: string) => parseSpoken(t).map((s) => itemFromSaid(lib, s))
  const names = (l: { name: string; grams: number }[]) => l.map((i) => `${i.name} ${i.grams}`)
  // He picked another food twice and set the weight by hand.
  const [a, b] = read('200 g adobo, 60 g oats')
  const plate = [{ ...a, name: 'Pork adobo', unmatched: false, grams: 350 }, b]
  const more = retype(plate, [], read('200 g adobo, 60 g oats, 300 ml milk'))
  assert.deepEqual(names(more.items).slice(0, 2), ['Pork adobo 350', names([b])[0]])
  assert.equal(more.items.length, 3)
  assert.equal(more.items[0].key, a.key) // an estimate on its way still finds it
  // Another weight in the text counts, the food stays.
  assert.equal(names(retype(plate, [], read('250 g adobo')).items)[0], 'Pork adobo 250')
  // Taken off stays off, until the words themselves are gone.
  const off = retype([plate[0]], [b.said!], read('200 g adobo, 60 g oats'))
  assert.deepEqual([off.items.length, off.gone], [1, [b.said]])
  assert.deepEqual(retype([plate[0]], off.gone, read('200 g adobo')).gone, [])
  // The same food twice stays two, each with its own fix.
  const [x, y] = read('100 g oats, 100 g oats')
  assert.deepEqual(names(retype([x, { ...y, grams: 90 }], [], read('100 g oats, 100 g oats')).items).map((n) => n.slice(-3).trim()), ['100', '90'])
})

test('the photo adds to what he typed, it never doubles or undoes his own fix', () => {
  const typed = (t: string) => parseSpoken(t).map((s) => itemFromSaid(lib, s))
  const read = (name: string, grams: number) => itemFromAi(lib, { name, grams, grams_said: false, kcal_100g: 130, protein_100g: 3, carb_100g: 28, fat_100g: 0.3, seen_in_photo: true })
  const names = (l: { name: string; grams: number }[]) => l.map((i) => `${i.name} ${i.grams}`)
  const [rice] = typed('200 g taro cake')
  const his = { ...rice, unmatched: false, name: 'Other cake', grams: 250, fixed: true }
  // He fixed it while the Mac was still reading.
  assert.deepEqual(names(addRead([his], [read('Taro cake', 200), read('Kimchi', 50)]).items), ['Other cake 250', 'Kimchi 50'])
  // He fixes it after the reading and types more: the same words are still that food.
  const [seen] = addRead([rice], [read('Taro cake', 180)]).items
  const after = { ...seen, grams: 250, fixed: true }
  assert.deepEqual(names(retype([after], [], typed('200 g taro cake, 50 g durian')).items), ['Taro cake 250', 'durian 50'])
  // The photo calls it something else: it stands for his words, they do not come back as a second food.
  const other = addRead([rice], [read('Yam pie', 180)])
  assert.deepEqual([names(other.items), names(other.left)], [['Yam pie 180'], ['taro cake 200']])
  // The same food twice, one of them fixed: the other one stays.
  const [a, b] = typed('200 g taro cake, 90 g taro cake')
  assert.deepEqual(names(addRead([{ ...a, fixed: true }, b], []).items), ['taro cake 200', 'taro cake 90'])
  assert.equal(addRead([{ ...rice, source: 'search', said: undefined }], []).items.length, 1)
})

test('a food the photo put on the plate is not there twice once he types it too', () => {
  const typed = (t: string) => parseSpoken(t).map((s) => itemFromSaid(lib, s))
  const read = (name: string, grams: number) => itemFromAi(lib, { name, grams, grams_said: false, kcal_100g: 130, protein_100g: 3, carb_100g: 28, fat_100g: 0.3, seen_in_photo: true })
  const names = (l: { name: string; grams: number }[]) => l.map((i) => `${i.name} ${i.grams}`)
  const cake = read('Taro cake', 180)
  // He set the photo's weight by hand, then types it with another food. With and without it in the next reading.
  const { items } = retype([{ ...cake, grams: 200, fixed: true }], [], typed('200 g taro cake, 50 g durian'))
  assert.deepEqual(names(items), ['Taro cake 200', 'durian 50'])
  assert.deepEqual(names(addRead(items, [read('Taro cake', 170), read('Durian', 50)]).items), ['Taro cake 200', 'Durian 50'])
  assert.deepEqual(names(addRead(items, [read('Durian', 50)]).items), ['Taro cake 200', 'Durian 50'])
  // The Mac is off: the weight he types counts for the food of the photo. Without a weight the photo's stays.
  assert.deepEqual(names(retype([cake], [], typed('200 g taro cake')).items), ['Taro cake 200'])
  assert.deepEqual(names(retype([cake], [], typed('taro cake')).items), ['Taro cake 180'])
  // Typed twice is two. One he searched himself is his own, next to it.
  assert.equal(retype([cake], [], typed('200 g taro cake, 90 g taro cake')).items.length, 2)
  const { from: _, ...picked } = cake
  assert.equal(retype([{ ...picked, source: 'search' }], [], typed('200 g taro cake')).items.length, 2)
  // He swapped the photo's food. Typing the old name is a new food, typing the new name is not.
  const swap = { ...cake, name: 'Durian', fixed: true }
  const both = retype([swap], [], typed('90 g taro cake')).items
  assert.deepEqual(names(both), ['Durian 180', 'taro cake 90'])
  assert.deepEqual(names(addRead(both, [read('Taro cake', 180)]).items), ['Durian 180', 'taro cake 90'])
  assert.deepEqual(names(retype([swap], [], typed('90 g durian')).items), ['Durian 90'])
  // The reading may use the new name too.
  assert.deepEqual(names(addRead([swap], [read('Durian', 90)]).items), ['Durian 180'])
  // A guess that waits for his answer: he opens it and types. Taking the words away again keeps the food.
  const [row] = rowsFromSnap('11111111-2222-4333-8444-555555555555', '2027-01-02', '13:00', [], [{ name: 'Taro cake', grams: 180, grams_said: false, kcal_100g: 130, protein_100g: 3, carb_100g: 28, fat_100g: 0.3, seen_in_photo: true }])
  const opened = retype([itemFromRow(row)], [], typed('200 g taro cake, 50 g durian')).items
  assert.deepEqual(names(opened), ['Taro cake 200', 'durian 50'])
  const less = retype(opened, [], typed('50 g durian'))
  assert.deepEqual([names(less.items), names(less.back)], [['Taro cake 200', 'durian 50'], ['Taro cake 200']])
  // Grams he typed win over the reading.
  assert.deepEqual(names(addRead(typed('200 g taro cake'), [read('Taro cake', 150)]).items), ['Taro cake 200'])
  // A food the second reading misses is named.
  assert.deepEqual(names(addRead([cake, read('Kimchi', 50)], [read('Taro cake', 180)]).left), ['Kimchi 50'])
  // Looked up by his Mac, then swapped for another food: still the food he typed.
  const [durian] = typed('100 g durian')
  const found = itemFromEstimate(durian, { name: 'Durian fruit', kcal: 147, protein: 1, carb: 27, fat: 5, lastGrams: 200, guess: true })
  assert.deepEqual([found.key, found.grams, found.unmatched], [durian.key, 100, undefined])
  assert.deepEqual(names(addRead([{ ...found, name: 'Ice cream', fixed: true }], [read('Durian', 90)]).items), ['Ice cream 100'])
})

test('barcode variants and lookup', () => {
  assert.deepEqual(barcodeVariants('012345678905'), ['012345678905', '0012345678905'])
  assert.equal(findBarcode(lib, '4000000000001')?.name, 'Skyr natur (Arla)')
  assert.equal(findBarcode(lib, '999'), null)
})

test('history becomes his foods with per 100 g values', () => {
  const rows: FoodLog[] = [
    { id: '1', date: '2026-10-29', time: '08:00', name: 'Skyr', grams: 250, kcal: 158, protein: 28, carb: 10, fat: 0.5, is_restaurant: false, item_type: 'food', item_id: 'x' },
    { id: '2', date: '2026-10-30', time: '08:00', name: 'skyr', grams: 500, kcal: 316, protein: 56, carb: 20, fat: 1, is_restaurant: false, item_type: 'food', item_id: '4000000000001' },
  ]
  const f = foodsFromHistory(rows)
  assert.equal(f.length, 1)
  assert.equal(f[0].mine, 2)
  assert.equal(f[0].lastGrams, 500)
  assert.equal(f[0].kcal, 63.2)
  assert.equal(f[0].barcode, '4000000000001')
})

test('plate totals and the food_logs row', () => {
  const a = itemFromSaid(lib, { name: 'oats', grams: 60, gramsGuess: false })
  const b = itemFromSaid(lib, { name: 'chicken breast', grams: 100, gramsGuess: false })
  const t = plateTotals([a, b])
  assert.equal(Math.round(t.kcal), 393)
  const row = toRow(a, '2026-10-31', '08:00')
  assert.equal(row.kcal, 228)
  assert.equal(row.notes, 'saulog-next: said')
  assert.equal(row.item_type, 'food')
})

test('a snapped meal: same ids on a repeat, bad numbers dropped, his own food only when close', () => {
  const ai = { grams: 200, grams_said: false, protein_100g: 20, carb_100g: 1, fat_100g: 5, seen_in_photo: true }
  const id = '11111111-2222-4333-8444-555555555555'
  const mine = [{ name: 'Rice cakes', kcal: 380, protein: 8, carb: 80, fat: 3, mine: 5 }]
  const list = [
    { ...ai, name: 'Rice', kcal_100g: 130 },
    { ...ai, name: 'Rice cakes', kcal_100g: 390 },
    { ...ai, name: 'Bad', kcal_100g: 5000 },
    { ...ai, name: 'None', kcal_100g: 100, grams: 0 },
  ]
  const rows = rowsFromSnap(id, '2026-12-29', '13:00', mine, list)
  assert.deepEqual(rows.map((r) => [r.name, r.kcal]), [['Rice', 260], ['Rice cakes', 760]])
  assert.deepEqual(rowsFromSnap(id, '2026-12-29', '13:00', mine, list).map((r) => r.id), rows.map((r) => r.id))
  assert.notEqual(rows[0].id, rows[1].id)
  // Change: back on the plate with the same id and numbers, and half the grams is half the kcal.
  const back = itemFromRow(rows[0])
  assert.deepEqual([back.key, itemNumbers(back).kcal, itemNumbers({ ...back, grams: 100 }).kcal], [rows[0].id, 260, 130])
  assert.deepEqual(rowsFromSnap(id, '2026-12-29', '13:00', mine, null), [])
})

const ai = (name: string, grams: number, x?: number) => ({ name, grams, grams_said: false, kcal_100g: 100, protein_100g: 10, carb_100g: 10, fat_100g: 2, seen_in_photo: true, x, y: x })
const draft = (n: number, ...foods: ReturnType<typeof ai>[]) => rowsFromSnap(`${n}0000000-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, `2026-12-2${n}`, '19:00', [], foods)
const asLog = (r: ReturnType<typeof toRow>): FoodLog => ({ ...r })

test('a fix is remembered the next time the meal looks the same', () => {
  const [chicken, rice] = draft(1, ai('Chicken', 150, 24), ai('Rice', 200))
  assert.match(chicken.notes, /\| read Chicken 150 \| at 24 24$/)
  assert.doesNotMatch(draft(3, { ...ai('Olive oil', 10), x: 0, y: 0 })[0].notes, /\| at/) // not on the photo
  const fixed = [
    asLog(toRow({ ...itemFromRow(chicken), name: 'Tofu', grams: 150, gramsGuess: false }, chicken.date, chicken.time)),
    asLog(toRow({ ...itemFromRow(rice), grams: 300, gramsGuess: false }, rice.date, rice.time)),
  ]
  const next = remembered(draft(2, ai('Grilled chicken', 100), ai('Rice', 100), ai('Cucumber', 50)), fixed)
  assert.deepEqual(next.map((r) => [r.name, r.grams]), [['Tofu', 100], ['Rice', 150], ['Cucumber', 50]])
  assert.ok(next.every((r) => r.notes.includes('grams guessed'))) // still "about" until he says so
  // and it carries on from the meal it was used on
  assert.equal(remembered(draft(3, ai('Chicken', 200), ai('Rice', 100)), [...fixed, ...next.map(asLog)])[0].name, 'Tofu')
})

test('another meal, or one he left alone, changes nothing', () => {
  const old = draft(1, ai('Chicken', 150), ai('Rice', 200)).map((r) => ({ ...asLog(r), grams: 300 }))
  const pizza = draft(2, ai('Pizza', 300), ai('Salad', 80), ai('Chicken', 60))
  assert.deepEqual(remembered(pizza, old), pizza)
  const same = draft(3, ai('Chicken', 150), ai('Rice', 200))
  assert.deepEqual(remembered(same, draft(1, ai('Chicken', 150), ai('Rice', 200)).map(asLog)), same)
})

test('half a plate is not learned as a smaller portion', () => {
  const half = draft(1, ai('Chicken', 200), ai('Rice', 200)).map((r) => asLog(toRow(part(itemFromRow(r), 0.5), r.date, r.time)))
  assert.deepEqual(half.map((l) => l.grams), [100, 100])
  const full = draft(2, ai('Chicken', 200), ai('Rice', 200))
  assert.deepEqual(remembered(full, half), full)
})
