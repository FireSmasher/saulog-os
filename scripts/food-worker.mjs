// Runs on Edwin's Mac: waits for a meal from the app, reads it with a local Ollama model,
// sends back foods and grams. Only calls out, opens no port.
// launchd cannot read Documents, so the running copy is in ~/Library/Application Support/saulog-food.
import { readFileSync } from 'node:fs'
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
- x and y: where the middle of that food is on the photo, in percent (0 to 100) from the left and from the top. 0 and 0 when it is not on the photo.
- Use one entry per food. If there is no food, return an empty list.`

const n = { type: 'number' }
const food = {
  name: { type: 'string' }, grams: n, grams_said: { type: 'boolean' }, kcal_100g: n,
  protein_100g: n, carb_100g: n, fat_100g: n, seen_in_photo: { type: 'boolean' }, x: n, y: n,
}
const FORMAT = {
  type: 'object', required: ['items'],
  properties: { items: { type: 'array', items: { type: 'object', required: Object.keys(food), properties: food } } },
}

export async function readMeal({ image, transcript, onPlate = [] }) {
  const text =
    (transcript ? `What I said: "${transcript}"\n` : 'I said nothing; use the photo.\n') +
    (onPlate.length ? `Already on the plate (do not repeat): ${onPlate.join('; ')}\n` : '') +
    'Record the plate as JSON.'
  const res = await fetch('http://127.0.0.1:11434/api/chat', {
    method: 'POST',
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model: MODEL, stream: false, think: false, format: FORMAT, keep_alive: -1,
      options: { temperature: 0, num_ctx: 16384 },
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: text, ...(image && { images: [image] }) },
      ],
    }),
  })
  if (!res.ok) throw new Error('ollama ' + res.status)
  return JSON.parse((await res.json()).message.content).items
}

const keyFile = homedir() + '/Library/Application Support/saulog-food/worker.pem'

export async function call(msg) {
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

if (process.argv[2] === 'run' && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failed = {}
  for (;;) {
    try {
      const job = await call({ next: true })
      if (!job.id) continue
      const t = Date.now()
      const out = await readMeal(job).then((items) => ({ items }), (e) => ({ error: String(e) }))
      // A meal photo stays in the queue, so a slow model is no "no food found". Three tries.
      if (job.log && out.error && (failed[job.id] = (failed[job.id] ?? 0) + 1) < 3) throw new Error(out.error)
      await call({ done: job.id, log: job.log, model: MODEL, ...out })
      console.log(new Date().toISOString(), out.error ?? out.items.length + ' foods', Date.now() - t + ' ms')
    } catch (e) {
      console.error(new Date().toISOString(), String(e))
      await new Promise((r) => setTimeout(r, 15_000))
    }
  }
}
