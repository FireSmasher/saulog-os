// Reads photos from food-photos/main.swift, one JSON line each. The model on this Mac looks for
// food. Only a food photo is sent on; the log holds counts, never what is in a photo.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { call, readMeal } from './food-worker.mjs'

const FILE = new URL('./photos-seen.json', import.meta.url)
const SAME_MEAL_MS = 10 * 60_000

// shortcut: a second food photo within 10 minutes counts as the same meal, so "Yes to all" never
// logs a meal twice. Group the photos per meal if he misses a dish.
export async function look(p, state, read, send) {
  if (state.seen[p.id]) return
  if (Math.abs(p.ms - state.lastFood) >= SAME_MEAL_MS) {
    const items = await read({ image: p.image })
    if (items.length) {
      const { sent } = await send({ meal: { id: p.id, date: p.date, time: p.time, image: p.image, items } })
      if (sent) state.lastFood = p.ms
    }
  }
  state.seen[p.id] = p.ms
}

if (process.argv[2] === 'run') {
  let state = { seen: {}, lastFood: 0 }
  try {
    state = JSON.parse(readFileSync(FILE, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  for await (const line of createInterface({ input: process.stdin })) {
    try {
      await look(JSON.parse(line), state, readMeal, call)
    } catch (e) {
      console.error(new Date().toISOString(), 'will try again:', e.message) // not marked as seen
      continue
    }
    for (const [id, ms] of Object.entries(state.seen)) if (Date.now() - ms > 3 * 86400_000) delete state.seen[id]
    writeFileSync(new URL(FILE + '.tmp'), JSON.stringify(state))
    renameSync(new URL(FILE + '.tmp'), FILE)
  }
}
