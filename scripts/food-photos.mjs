// Reads photos from food-photos/main.swift, one JSON line each. The model on this Mac looks for
// food. Only a food photo is sent on; the log holds counts, never what is in a photo.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { call, compare, readMeal } from './food-worker.mjs'

const FILE = new URL('./photos-seen.json', import.meta.url)
const SAME_MEAL_MS = 20 * 60_000 // one meal, photographed slowly
const MAX_PHOTOS = 8

// Food photos less than 20 minutes apart are one meal: the whole table and the close-ups are read
// together, and sent with the one that shows the most first. A meal waits until 20 minutes after its last
// photo, so a close-up that comes later is not missed: what is not in `seen` comes again next hour.
// A photo that could not be read holds its meal back, five times at most: half a meal would become two.
export async function look(photos, state, read, check, send, now = Date.now(), save = () => {}) {
  const tries = (state.tries ??= {})
  const held = []
  const near = (a, b) => Math.abs(a - b) < SAME_MEAL_MS
  const meals = []
  for (const p of [...photos].sort((a, b) => a.ms - b.ms)) {
    if (state.seen[p.id]) continue
    try {
      const { items } = await read({ image: p.image })
      delete tries[p.id]
      if (!items.length) state.seen[p.id] = p.ms
      else if (near(meals.at(-1)?.at(-1).ms, p.ms)) meals.at(-1).push({ ...p, items })
      else meals.push([{ ...p, items }])
    } catch (e) {
      console.error(new Date().toISOString(), 'will try again:', e.message, e.cause?.code ?? '') // not marked as seen
      tries[p.id] = (tries[p.id] ?? 0) + 1
      if (tries[p.id] < 5) held.push(p.ms)
    }
  }
  // More than fit: the next ones are a meal of their own, compared with the first.
  const ready = meals.filter((m) => !near(m.at(-1).ms, now) && !m.some((p) => held.some((ms) => near(p.ms, ms))))
  const parts = ready.flatMap((m) => Array.from({ length: Math.ceil(m.length / MAX_PHOTOS) }, (_, i) => m.slice(i * MAX_PHOTOS, (i + 1) * MAX_PHOTOS)))
  for (const part of parts) {
    try {
      const { items, main } = part.length > 1 ? await read({ images: part.map((p) => p.image), alone: part.map((p) => p.items) }) : { items: part[0].items, main: 0 }
      const { id, date, time } = part[0]
      const checked = await check(items, part.map((p) => p.image), { id, date, time })
      await send({ meal: { id, date, time, image: part[main].image, more: part.filter((_, i) => i !== main).map((p) => p.image), items: checked } })
      for (const p of part) state.seen[p.id] = p.ms
      save() // stopped halfway: what is sent is not sent again
    } catch (e) {
      console.error(new Date().toISOString(), 'will try again:', e.message, e.cause?.code ?? '')
    }
  }
}

// The finder hands over the last 24 hours. Was the Mac off for longer, then the photos in between
// were never looked at, and he has to know (saulog_os_backup.py tells him). Kept for a week.
export function gapOf(state, now) {
  const from24 = now - 24 * 3600_000
  if (state.ran < from24) return { from: state.ran, to: from24 }
  return now - state.gap?.to < 7 * 86400_000 ? state.gap : undefined
}

if (process.argv[2] === 'run') {
  let state = { seen: {} }
  try {
    state = JSON.parse(readFileSync(FILE, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const start = Date.now()
  const gap = gapOf(state, start)
  const photos = []
  for await (const line of createInterface({ input: process.stdin })) {
    try {
      photos.push(JSON.parse(line))
    } catch (e) {
      console.error(new Date().toISOString(), 'bad line:', e.message)
    }
  }
  const save = () => {
    const seen = Object.fromEntries(Object.entries(state.seen).filter(([, ms]) => Date.now() - ms < 3 * 86400_000))
    const tries = Object.fromEntries(Object.entries(state.tries).filter(([id]) => photos.some((p) => p.id === id)))
    writeFileSync(new URL(FILE + '.tmp'), JSON.stringify({ seen, tries, gap, ran: start }))
    renameSync(new URL(FILE + '.tmp'), FILE)
  }
  await look(photos, state, readMeal, compare, call, Date.now(), save)
  save()
}
