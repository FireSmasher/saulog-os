// Runs on Edwin's Mac: waits for a meal from the app, reads it with a local Ollama model,
// sends back foods and grams. Only calls out, opens no port.
// launchd cannot read Documents, so the running copy is in ~/Library/Application Support/saulog-food.
import { readFileSync, writeFileSync } from 'node:fs'
import { sign } from 'node:crypto'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'

const URL = 'https://dmyelqbeifdirjpqvhsl.supabase.co/functions/v1/food-parse'
const APP_KEY = 'sb_publishable_oaRcQ24PWSG56ntbdGBDWg_mIeCcul8' // public, same as in the app
const MODEL = 'gemma4:26b'

const SYSTEM = `You turn one meal into a list of foods with grams and nutrition per 100 g.
Inputs: maybe a photo of the meal, maybe what the person said, maybe foods already on the plate.

Rules:
- Grams the person said are the truth. Copy them exactly and set grams_said to true. Never change them because the photo looks different.
- The photo is for naming foods and spotting things the person did not mention, such as cooking oil, butter, sauce, dressing or a drink. Add those with your best gram estimate, grams_said false.
- If something was said without grams, estimate the grams from the photo or a normal portion, grams_said false.
- Name foods plainly as they would appear in a food database, in English, with the state when it matters (for example "Rice, cooked", "Chicken breast, raw", "Olive oil").
- Nutrition is per 100 g of the food as eaten, from typical database values. Be realistic; do not round to zero.
- Do not repeat foods listed as already on the plate.
- Several photos are always ONE meal: some show the whole table, some are close-ups of a dish that is already on it. Look at all of them before you write anything. Take the amounts from the photo that shows the whole meal. Take names, ingredients, sauces and labels from the close-ups. A food that is on more than one photo is one entry, never two. A dish that is only on a close-up is its own entry.
- main: the number of the photo with the most different foods open and visible at once, never a closed lid, a label or one packet. 1 when there is one photo.
- If I said what it is or which restaurant it is from, that is the truth: use that name and the normal portion of that place. Write the restaurant in brackets after the name of each main dish, for example "Nasi lemak (Madam Kwan's)", not after drinks and sides.
- x and y: where the middle of that food is on the main photo, in percent (0 to 100) from the left and from the top. 0 and 0 when it is not on that photo.
- Use one entry per food. If there is no food, return an empty list.`

const n = { type: 'number' }
const food = {
  name: { type: 'string' }, grams: n, grams_said: { type: 'boolean' }, kcal_100g: n,
  protein_100g: n, carb_100g: n, fat_100g: n, seen_in_photo: { type: 'boolean' }, x: n, y: n,
}
const FORMAT = {
  type: 'object', required: ['main', 'items'],
  properties: { main: { type: 'integer' }, items: { type: 'array', items: { type: 'object', required: Object.keys(food), properties: food } } },
}

async function ask(system, text, photos, format) {
  const res = await fetch('http://127.0.0.1:11434/api/chat', {
    method: 'POST',
    signal: AbortSignal.timeout(150_000),
    body: JSON.stringify({
      model: MODEL, stream: false, think: false, format, keep_alive: -1,
      options: { temperature: 0, num_ctx: 16384 },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: text, ...(photos.length && { images: photos }) },
      ],
    }),
  })
  if (!res.ok) throw new Error('ollama ' + res.status)
  return JSON.parse((await res.json()).message.content)
}

// `images`: every photo of the meal; `image` alone when there is one. `main` in the answer counts
// from 0. `firstIsMain`: the app already shows the first photo, so the places of the foods are on it.
// Several photos are read one by one first (`alone`: the foods on each), or a bar that is on one
// close-up only gets lost.
export async function readMeal({ image, images, transcript, onPlate = [], firstIsMain = false, alone }) {
  const photos = images?.length ? images : image ? [image] : []
  if (photos.length > 1 && !alone) {
    alone = []
    for (const p of photos) alone.push((await readMeal({ image: p })).items)
  }
  const text =
    (photos.length > 1 ? `${photos.length} photos of the same meal.${firstIsMain ? ' The main photo is photo 1.' : ''}\nSeen on each photo alone (every one goes on the plate, unless it is the same food under another name):\n${alone.map((l, i) => `${i + 1}: ${l.map((f) => f.name).join('; ') || 'no food'}`).join('\n')}\n` : '') +
    (transcript ? `What I said: "${transcript}"\n` : 'I said nothing; use the photo.\n') +
    (onPlate.length ? `Already on the plate (do not repeat): ${onPlate.join('; ')}\n` : '') +
    'Record the plate as JSON.'
  const { main, items } = await ask(SYSTEM, text, photos, FORMAT)
  return { items: photos.length > 1 ? await findTwice(items, photos, alone) : items, main: !firstIsMain && photos[main - 1] ? main - 1 : 0 }
}

const wordsOf = (s) => s.toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^\p{L}]+/u).filter((w) => w.length > 2)
const alike = (a, b) => {
  const [x, y] = [wordsOf(a), wordsOf(b)]
  return x.length > 0 && y.length > 0 && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w)))
}
const TWICE = `Some foods were seen on more than one photo of a meal. Is it one portion photographed again, or are there two?
For each food, first write in \`around\` what it stands on and what is next to it on each of those photos (at most 25 words). Then one answer:
- one: the surroundings fit together: the same tray, the same place, the same neighbours, or a close-up of that place.
- two: two are visible at once, or it stands on a different tray, table or place with other neighbours.
- unsure: the photos do not settle it. The person is then asked.`

// One portion on several photos, or more of it? Only for foods that were read on more than one photo
// and are not two entries already.
// `twice: true`: the app asks him, see next/src/lib/doubles.ts.
export async function findTwice(items, photos, alone) {
  const on = items.map((f) => alone.flatMap((l, n) => (l.some((x) => alike(x.name, f.name)) ? [n + 1] : [])))
  const check = items.flatMap((f, i) => (on[i].length > 1 && items.filter((x) => alike(x.name, f.name)).length === 1 ? [{ key: `${i + 1}. ${f.name}`, i }] : []))
  if (!check.length) return items
  const one = { type: 'object', required: ['around', 'answer'], properties: { around: { type: 'string' }, answer: { type: 'string', enum: ['one', 'two', 'unsure'] } } }
  const text = `${photos.length} photos. Foods to judge:\n${check.map((c) => `${c.key}, on photos ${on[c.i].join(' and ')}`).join('\n')}\nAnswer for every food, as JSON.`
  const out = await ask(TWICE, text, photos, { type: 'object', required: check.map((c) => c.key), properties: Object.fromEntries(check.map((c) => [c.key, one])) })
  return items.map((f, i) => {
    const a = out[check.find((c) => c.i === i)?.key]
    return a && a.answer !== 'one' ? { ...f, twice: true } : f
  })
}

const SAME = `A person photographs what they eat. Often they photograph the same food again: a close-up, the packet, the same plate half eaten, the tray before and after the lid came off. Sometimes it is really more food: a second cup, a dessert, a snack later.
You get the foods already logged, with their time and maybe their photos, and the foods on the new photos. For every new food, one answer:
- same: it is the very food that is already logged, seen again. The same dish, packet, bowl or cup.
- new: it is not among the logged foods, or it is clearly another portion, such as a new packet beside the old one or a fresh full cup.
- unsure: it could be either. The same kind of food, and the photos do not settle it. Say unsure rather than guess: the person is then asked.
Names can differ for one food ("Falafel" and "Chicken meatball", "Cake" and "Pandan cake"), so look at the photos, not only at the names.
Judge each food on its own. First find it on the new photos, then look for it on the older ones.
reason: at most 12 words.
logged: the number of the logged food it is or could be, 0 for new. Only a food of the same kind can be the same: a cake is never a coffee.
The answers the person gave before show how they eat. Follow them.`
// Which of these foods did he already log? `before`: { time, foods, photos, lessons } from the
// server. Each food gets `same: { id, answer }`; what counts and what he is asked is decided in
// next/src/lib/doubles.ts.
export async function findDoubles(items, photos, before) {
  if (!items.length || !before.foods.length) return items
  const old = before.photos
  const text = [
    `Already logged:\n${before.foods.map((f, i) => `${i + 1}. ${f.name}, at ${f.time}`).join('\n')}`,
    old.length ? `Photos 1 to ${old.length} are from before (${old.map((p) => p.time).join(', ')}).` : 'There is no photo from before.',
    `Photos ${old.length + 1} to ${old.length + photos.length} are new, taken at ${before.time}. Foods on them:\n${items.map((f, i) => `${i + 1}. ${f.name}, ${f.grams} g`).join('\n')}`,
    before.lessons.length ? `What the person answered before:\n${before.lessons.slice(-30).map((l) => `- "${l.name}" and "${l.as}", ${l.apart} minutes apart: ${l.same ? 'same' : 'new'}`).join('\n')}` : '',
    'Answer for every new food, as JSON.',
  ].filter(Boolean).join('\n\n')
  // One named slot per food: with a plain list the model puts answers at the wrong food.
  const slot = (f, i) => `${i + 1}. ${f.name}`
  const one = {
    type: 'object', required: ['reason', 'logged', 'answer'],
    properties: { reason: { type: 'string' }, logged: { type: 'integer' }, answer: { type: 'string', enum: ['same', 'new', 'unsure'] } },
  }
  const out = await ask(SAME, text, [...old.map((p) => p.image), ...photos], {
    type: 'object', required: items.map(slot), properties: Object.fromEntries(items.map((f, i) => [slot(f, i), one])),
  })
  return items.map((f, i) => {
    const { logged, answer } = out[slot(f, i)] ?? {}
    return before.foods[logged - 1] ? { ...f, same: { id: before.foods[logged - 1].id, answer } } : f
  })
}

// `meal`: { id } of an app photo, or { id, date, time }. Without an opinion of the model the server
// still asks him about foods with the same name, so a failure here never loses the meal.
export async function compare(items, photos, meal) {
  try {
    return await findDoubles(items, photos, await call({ before: meal }))
  } catch (e) {
    console.error(new Date().toISOString(), 'not compared:', String(e))
    return items
  }
}

const keyFile = homedir() + '/Library/Application Support/saulog-food/worker.pem'

// No connection (a busy Mac, a short gap in the wifi): twice more. The server can get each message twice.
export async function call(msg, wait = 5_000) {
  for (let left = 2; ; left--) {
    try {
      return await post(msg)
    } catch (e) {
      if (e.message !== 'fetch failed' || !left) throw e
      await new Promise((r) => setTimeout(r, wait))
    }
  }
}

async function post(msg) {
  const body = JSON.stringify(msg)
  const ts = String(Date.now())
  const res = await fetch(URL, {
    method: 'POST',
    signal: AbortSignal.timeout(90_000),
    headers: {
      Authorization: 'Bearer ' + APP_KEY, apikey: APP_KEY, 'Content-Type': 'application/json',
      'x-worker-ts': ts, 'x-worker-sig': sign(null, Buffer.from(ts + '.' + body), readFileSync(keyFile)).toString('base64'),
    },
    body,
  })
  if (!res.ok) throw new Error('supabase ' + res.status + ' ' + (await res.text()).slice(0, 200))
  return res.json()
}

// A meal photo stays in the queue, so a slow or broken answer is no "no food found": three tries.
// A model that is not running says nothing about the photo, so that is no try at all.
export async function handle(job, failed, read = readMeal, check = compare, send = call) {
  const out = await read({ ...job, firstIsMain: true }).catch((e) => ({ error: String(e), off: e.message === 'fetch failed' }))
  if (job.log && out.error && (out.off || (failed[job.id] = (failed[job.id] ?? 0) + 1) < 3)) throw new Error('not read yet: ' + out.error)
  if (job.log && out.items) out.items = await check(out.items, job.images?.length ? job.images : [job.image], { id: job.id })
  await send({ done: job.id, log: job.log, model: MODEL, ...out })
  return out
}

if (process.argv[2] === 'run' && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failed = {}
  for (;;) {
    try {
      const job = await call({ next: true })
      writeFileSync(new globalThis.URL('./worker-ok', import.meta.url), '') // its time: the last answer from the server, see saulog_os_backup.py
      if (!job.id) continue
      const t = Date.now()
      const out = await handle(job, failed)
      console.log(new Date().toISOString(), out.error ?? out.items.length + ' foods', Date.now() - t + ' ms')
    } catch (e) {
      console.error(new Date().toISOString(), String(e), e.cause?.code ?? '')
      await new Promise((r) => setTimeout(r, 15_000))
    }
  }
}
