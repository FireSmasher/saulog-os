import test from 'node:test'
import assert from 'node:assert/strict'
import type { DraftRow } from './plate.ts'
import { lessonsOf, besideOwn, placeOf, saveLesson, decide, doubleOf, learned, noteOf, sift, type Lesson, type Near, type Place } from './doubles.ts'
import { rowsFromSnap } from './plate.ts'

const near = (over: Partial<Near> = {}): Near => ({ id: 'log-1', name: 'Salted peanuts', time: '01:07', apart: 20, photo: true, ...over })
const same = { id: 'log-1', answer: 'same' }

test('sure only with the same name, soon after, and a picture of both', () => {
  assert.equal(decide('Salted peanuts', same, false, [near()], [])?.sure, true)
  assert.equal(decide('Salted peanuts', same, false, [near({ apart: 43 })], [])?.sure, false)
  assert.equal(decide('Salted peanuts', same, false, [near({ photo: false })], [])?.sure, false)
  assert.equal(decide('Tea', same, false, [near({ name: 'Apple juice' })], [])?.sure, false)
  assert.equal(decide('Salted peanuts', { id: 'log-1', answer: 'unsure' }, false, [near()], [])?.sure, false)
})

test('the same name is always a question, also when the model says new or said nothing', () => {
  assert.equal(decide('Peanuts, salted', { id: 'log-1', answer: 'new' }, false, [near()], [])?.sure, false)
  assert.equal(decide('Peanuts, salted', undefined, false, [near()], [])?.sure, false)
  assert.equal(decide('Omelette', undefined, false, [near()], []), null)
  assert.equal(decide('Omelette', { id: 'made up', answer: 'same' }, false, [near()], []), null)
})

test('two equal answers teach it, one or two different ones do not', () => {
  const said = (apart: number, same: boolean, name = 'Salted peanuts'): Lesson => ({ name, as: 'Salted peanuts', apart, same })
  const ask = (l: Lesson[], apart = 43, guess: object = same) => decide('Salted peanuts', guess, false, [near({ apart })], l)
  assert.equal(ask([said(45, true)])?.sure, false)
  assert.equal(ask([said(45, true), said(50, true)])?.sure, true)
  assert.equal(ask([said(45, true), said(50, true)], 90)?.sure, false) // longer than he ever said "same" for
  const another = [said(40, false), said(60, false)]
  assert.equal(ask(another, 43, { ...same, answer: 'unsure' }), null) // another one: counts without a question
  assert.equal(ask(another)?.sure, false) // but the Mac sees the same one: he is asked, or two wrong taps would hold for good
  assert.equal(ask([said(40, false), said(60, false)], 10)?.sure, true)
  assert.equal(ask([said(45, true), said(45, false)])?.sure, false)
  assert.equal(learned([said(45, true, 'Tea'), said(45, true, 'Tea')], 'Salted peanuts', 'Salted peanuts', 43), null)
})

test('twice on the pictures of one meal: one or two', () => {
  const two: Lesson = { name: 'Butter', as: 'Butter', apart: 0, same: false }
  assert.deepEqual(decide('Butter', undefined, true, [], []), { id: '', name: 'Butter', time: '', apart: 0, sure: false })
  assert.equal(decide('Butter', undefined, true, [], [two, two])?.sure, true)
  assert.equal(decide('Butter', undefined, true, [], [{ ...two, same: true }, { ...two, same: true }]), null)
  // What he said about two in one meal says nothing about a later meal.
  assert.equal(decide('Butter', undefined, false, [near({ name: 'Butter' })], [two, two])?.sure, false)
})

const ID = '11111111-2222-4333-8444-555555555555'
const food = (name: string, extra = {}) => ({ name, grams: 50, grams_said: false, kcal_100g: 200, protein_100g: 3, carb_100g: 28, fat_100g: 1, seen_in_photo: true, x: 50, y: 50, ...extra })
const draft = (items: object[]) => rowsFromSnap(ID, '2027-01-02', '01:26', [], items, [near(), near({ id: 'log-2', name: 'Apple juice' })], [])

test('draft rows carry it, and what is logged does not', () => {
  const rows = draft([food('Salted peanuts', { same }), food('Tea', { same: { id: 'log-2', answer: 'unsure' } }), food('Omelette'), food('Butter', { twice: true })])
  assert.deepEqual(rows.map((r) => doubleOf(r)?.name), ['Salted peanuts', 'Apple juice', undefined, 'Butter'])
  const at = (p: Place) => () => p
  const first = sift(rows, at('logged'), {})
  assert.deepEqual([first.eat, first.out, first.ask].map((l) => l.length), [1, 1, 2])

  const [tea, butter] = first.ask.map((q) => q.row.id)
  const done = sift(rows, at('logged'), { [tea]: false, [butter + '/2']: false })
  assert.deepEqual(done.eat.map((r) => [r.name, r.grams, r.kcal]), [['Tea', 50, 100], ['Omelette', 50, 100], ['Butter', 100, 200]])
  assert.ok(done.eat.every((r) => !r.notes.includes('double') && r.notes.includes('| at 50 50')))
  assert.deepEqual(sift(rows, at('logged'), { [tea]: true, [butter + '/2']: true }).eat.map((r) => [r.name, r.grams]), [['Omelette', 50], ['Butter', 50]])

  assert.equal(sift(rows, at('gone'), {}).eat.length, 3) // he deleted the first meal, so this one counts
  assert.equal(sift(rows, at('soon'), {}).wait, true)
  assert.equal(sift(rows, at('open'), {}).ask.length, 3)
})

test('the note survives odd names', () => {
  const d = { id: 'log-1', name: 'A | B', time: '01:07', apart: 7, sure: true }
  assert.deepEqual(doubleOf({ notes: 'saulog-next: photo | read x 3' + noteOf(d) }), { ...d, name: 'A   B' })
  assert.equal(doubleOf({ notes: 'saulog-next: photo | read x 3' }), null)
})

test('his answers are kept in a storage that cannot overwrite', async () => {
  const files = new Map<string, string>()
  const box = {
    list: async (d: string) => ({ data: [...files.keys()].filter((p) => p.startsWith(d + '/')).map((p) => ({ name: p.slice(d.length + 1) })), error: null }),
    download: async (p: string) => (files.has(p) ? { data: new Blob([files.get(p)!]), error: null } : { data: null, error: { message: 'Object not found' } }),
    upload: async (p: string, b: string) => (files.has(p) ? { data: null, error: { message: 'exists' } } : (files.set(p, b), { data: {}, error: null })),
    remove: async (all: string[]) => all.forEach((p) => files.delete(p)),
  }
  const say = (name: string) => ({ name, as: name, apart: 40, same: true })
  await saveLesson(box, 'me', say('Tea'), 1)
  const first = [...files]
  await saveLesson(box, 'me', say('Rice'), 2)
  assert.equal(files.size, 1)
  first.forEach(([p, b]) => files.set(p, b)) // another phone had written at the same moment
  assert.deepEqual((await lessonsOf(box, 'me')).map((l) => l.name), ['Tea', 'Rice'])
  const down = { ...box, download: async () => ({ data: null, error: { message: 'no internet' } }) }
  const before = [...files]
  await assert.rejects(saveLesson(down, 'me', say('Egg'), 3))
  assert.deepEqual([...files], before)
})

test('two photos that point at each other count once', () => {
  const photo = (id: string, since: number, of: string, x = {}) => ({
    id, own: true, date: '2027-01-02', time: '13:00', since, path: `me/2027-01-02/1300-app-${id}.jpg`,
    rows: [{ id: id + '-1', notes: noteOf({ id: of, name: 'Tea', time: '13:00', apart: 9, sure: true }) } as DraftRow], ...x,
  })
  const [a, b] = [photo('a', 1, 'b-1'), photo('b', 2, 'a-1')]
  const tea = (id: string, time = '13:00') => ({ id, name: 'Tea', date: '2027-01-02', time })
  const at = (s: typeof a, all: (typeof a)[], id: string, logs: ReturnType<typeof tea>[] = []) => placeOf(s, all, logs, '2026-11-20', { id, name: 'Tea' })
  assert.deepEqual([at(a, [a, b], 'b-1'), at(b, [a, b], 'a-1')], ['gone', 'soon'])
  assert.equal(at(a, [a, photo('b', 2, 'x')], 'b-1'), 'soon') // read in the other order
  const copy = photo('m', 0, 'x', { own: false, path: 'me/2027-01-02/1300-m.jpg' })
  assert.equal(at(a, [a, copy], 'm-1'), 'gone') // the same picture, found by his Mac
  assert.equal(at(a, [a, { ...copy, time: '12:30' }], 'm-1'), 'open')
  assert.equal(at(a, [a, b], 'b-1', [tea('b-1')]), 'logged')

  // The Mac's copy went, and his own picture logged the same tea: this one is a question.
  const c = photo('c', 5, 'm-1', { time: '13:25' })
  assert.equal(at(c, [c], 'm-1', [tea('a-1')]), 'open')
  assert.equal(at(c, [c], 'm-1', [tea('a-1', '08:00')]), 'gone') // he deleted it
  assert.equal(at({ ...c, date: '2026-09-01' }, [c], 'm-1'), 'open') // too old to know
})

test('foods on a picture his Mac found beside his own: left out, asked or new, never dropped', () => {
  const at = { date: '2027-01-02', time: '13:00' }
  const own = ['Rice', 'Tea', 'Butter'].map((name, i) => ({ id: `log-${i}`, name, ...at }))
  const rows = [...draft([food('tea'), food('Rice pudding'), food('Omelette')]), ...draft([food('Butter', { twice: true })]).map((r) => ({ ...r, id: 'b' }))]
  const done = sift(besideOwn(rows, own, at), () => 'logged', {})
  assert.deepEqual([done.out, done.ask].map((l) => l.map((o) => o.row.name)), [['tea'], ['Rice pudding', 'Butter']])
  assert.deepEqual(done.eat.map((r) => r.name), ['Omelette'])
  // "New one" for the butter: then it still asks whether it is one or two.
  const next = sift(besideOwn(rows, own, at), () => 'logged', { b: false })
  assert.deepEqual(next.ask.map((q) => [q.row.name, q.double.id]), [['Rice pudding', 'log-0'], ['Butter', '']])
  assert.equal(sift(besideOwn(rows, own, at), () => 'logged', { b: false, 'b/2': false }).eat.at(-1)!.grams, 100)
  const all = sift(rows, () => 'logged', { b: false }).eat.concat(next.eat)
  assert.ok(all.every((r) => !/double|twice/.test(r.notes)))
})

test('a photo whose foods did not load is waited for, not counted twice', () => {
  const s = { id: ID, own: true, date: '2027-01-02', time: '13:10', since: 2, path: 'me/2027-01-02/1310-app-b.jpg', rows: [] }
  const first = { ...s, id: 'aaaaaaaa-2222-4333-8444-5555555555ff', time: '13:00', since: 1, rows: null }
  const tea = { id: 'aaaaaaaa-2222-4333-8444-555555555500', name: 'Tea' }
  assert.equal(placeOf(s, [s, first], [], '2026-11-20', tea), 'soon')
  assert.equal(placeOf(s, [s], [], '2026-11-20', tea), 'gone')
})

test('the Mac says another one, his answers say the same one: he is asked', () => {
  const said = [45, 60].map((apart) => ({ name: 'Coffee', as: 'Coffee', apart, same: true }))
  const coffee = [near({ name: 'Coffee', apart: 50 })]
  assert.equal(decide('Coffee', { id: 'log-1', answer: 'new' }, false, coffee, said)?.sure, false)
  assert.equal(decide('Coffee', { id: 'log-1', answer: 'unsure' }, false, coffee, said)?.sure, true)
  const d = decide('Coffee', { id: 'log-1', answer: 'unsure' }, true, coffee, [])!
  assert.deepEqual([d.twice, doubleOf({ notes: 'x' + noteOf(d) + ' | at 1 2' })], [true, d])
})
