// Network side of logging a meal: the food library file, live barcode lookup, the AI
// draft (Edge Function food-parse), saving rows and the photo thumbnail.
import { myId, supabase } from './supabase'
import { toLog, COLUMNS } from './food'
import type { FoodLog } from './day'
import {
  barcodeVariants,
  libraryFromRows,
  itemFromAi,
  toRow,
  type AiItem,
  type DraftRow,
  type Food,
  type LibraryRow,
  type PlateItem,
} from './plate'

let library: Promise<Food[]> | null = null

export function loadLibrary(): Promise<Food[]> {
  if (!library) {
    library = fetch(import.meta.env.BASE_URL + 'data/foods.json')
      .then((r) => (r.ok ? (r.json() as Promise<LibraryRow[]>) : []))
      .then(libraryFromRows)
      .catch(() => {
        library = null
        return []
      })
  }
  return library
}

// OpenFoodFacts, only when the code is not in his library.
export async function lookupBarcodeLive(code: string): Promise<Food | null> {
  for (const c of barcodeVariants(code)) {
    try {
      const res = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(c)}.json?fields=code,product_name,brands,nutriments`,
      )
      if (!res.ok) continue
      const data = await res.json()
      const p = data.product
      if (!p) continue
      const n = p.nutriments ?? {}
      const kcal = n['energy-kcal_100g'] ?? (n.energy_100g != null ? n.energy_100g / 4.184 : null)
      if (kcal == null || n.proteins_100g == null) continue
      const brand = String(p.brands ?? '').split(',')[0].trim()
      let name = String(p.product_name ?? '').trim()
      if (!name) continue
      if (brand && !name.toLowerCase().includes(brand.toLowerCase())) name = `${name} (${brand})`
      const r1 = (x: unknown) => Math.round(Number(x ?? 0) * 10) / 10
      return { name, kcal: r1(kcal), protein: r1(n.proteins_100g), carb: r1(n.carbohydrates_100g), fat: r1(n.fat_100g), barcode: code }
    } catch {
      // offline or blocked: try the next variant, then give up
    }
  }
  return null
}

// ---------- Photo ----------

export type Photo = { ai: string; thumb: Blob; preview: string }

async function drawScaled(file: File, max: number): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas
}

const toBlob = (c: HTMLCanvasElement, q: number) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('photo'))), 'image/jpeg', q))

// A 1024 px copy for the AI and a 320 px thumbnail to keep. The full photo is never stored.
export async function preparePhoto(file: File): Promise<Photo> {
  const big = await drawScaled(file, 1024)
  const ai = big.toDataURL('image/jpeg', 0.8).split(',')[1]
  const small = await drawScaled(file, 800)
  const thumb = await toBlob(small, 0.75)
  return { ai, thumb, preview: URL.createObjectURL(thumb) }
}

// ---------- AI draft ----------

export type AiResult = { items: PlateItem[] } | { error: string }

export async function askAi(foods: Food[], photo: Photo | null, transcript: string, onPlate: string[]): Promise<AiResult> {
  const { data, error } = await supabase.functions.invoke('food-parse', {
    body: { image: photo?.ai, transcript, onPlate },
  })
  if (error) {
    let code = 'unreachable'
    try {
      const ctx = (error as { context?: Response }).context
      if (ctx) code = ((await ctx.json()) as { error?: string }).error ?? code
    } catch {
      // keep "unreachable"
    }
    return { error: code }
  }
  const items = ((data as { items?: AiItem[] })?.items ?? []).filter((x) => x && x.name && x.grams > 0).map((a) => itemFromAi(foods, a))
  return { items }
}

// ---------- Save ----------

export async function saveMeal(items: PlateItem[], date: string, time: string, photo: Photo | null): Promise<FoodLog[]> {
  const { data, error } = await supabase.from('food_logs').upsert(items.map((i) => toRow(i, date, time)), { onConflict: 'id' }).select(COLUMNS)
  if (error) throw error
  const saved = (data ?? []).map(toLog)
  if (photo) void saveThumb(photo, date, time, saved.map((s) => s.id))
  return saved
}

// Best effort: needs the meal-photos bucket and food_photos table from
// supabase/next-setup.sql. Until those exist this quietly does nothing.
async function saveThumb(photo: Photo, date: string, time: string, logIds: string[]) {
  try {
    const { data: u } = await supabase.auth.getUser()
    if (!u.user) return
    const path = `${u.user.id}/${date}/${time.replace(':', '')}-${Date.now().toString(36)}.jpg`
    const up = await supabase.storage.from('meal-photos').upload(path, photo.thumb, { contentType: 'image/jpeg' })
    if (up.error) return
    await supabase.from('food_photos').insert({ date, time, path, log_ids: logIds })
  } catch {
    // not set up yet
  }
}

// ---------- Snap and forget ----------

// Sends the photo off and returns. His Mac reads it and food-parse saves a draft, also when the
// app is closed. A food_photos row with no log_ids is open: his own photos log on the next open of
// the app, the ones his Mac found in his library wait for a Yes. The file name says which is which.
// The id stays the same when he tries again, so a reply that got lost never logs a meal twice.
const snapPath = async (id: string, date: string, time: string) => `${await myId()}/${date}/${time.replace(':', '')}-app-${id.slice(0, 8)}.jpg`

export async function snapMeal(file: File, date: string, time: string, id: string): Promise<void> {
  const photo = await preparePhoto(file)
  URL.revokeObjectURL(photo.preview)
  const path = await snapPath(id, date, time)
  const up = await supabase.storage.from('meal-photos').upload(path, photo.thumb, { contentType: 'image/jpeg' })
  if (up.error && !/exists/i.test(up.error.message)) throw up.error // there from the try before
  const row = await supabase.from('food_photos').upsert({ id, date, time, path }, { onConflict: 'id', ignoreDuplicates: true })
  if (row.error) throw row.error
  const { error } = await supabase.functions.invoke('food-parse', { body: { image: photo.ai, log: id } })
  if (error) {
    // Nothing to drop: it did arrive, and its meal is logged.
    if (await dropUnsent(id, path)) throw error
  }
}

// false: there was no open row. A photo whose meal is logged stays.
async function dropUnsent(id: string, path: string): Promise<boolean> {
  const { data, error } = await supabase.from('food_photos').delete().eq('id', id).eq('log_ids', '{}').select('id')
  if (error) throw error
  if (!data.length) return false
  // Waits: a new try uses the same file name.
  await supabase.storage.from('meal-photos').remove([path, await draftPath(id)])
  return true
}

// Remove on a photo that shows as not sent: a part of it may have arrived.
export const unsendSnap = async (id: string, date: string, time: string): Promise<void> => void (await dropUnsent(id, await snapPath(id, date, time)))

// A photo link works for an hour. The same link is given again for 50 minutes, so photos do not
// reload on every refresh, and then a new one, so a dead link is rare.
const LINK_MS = 50 * 60_000
const links = new Map<string, { url: string; until: number }>()
async function photoLinks(paths: string[]): Promise<(string | undefined)[]> {
  const old = paths.filter((p) => (links.get(p)?.until ?? 0) < Date.now())
  if (old.length) {
    const { data, error } = await supabase.storage.from('meal-photos').createSignedUrls(old, 3600)
    if (error) throw error
    data.forEach((d, i) => d.signedUrl && links.set(old[i], { url: d.signedUrl, until: Date.now() + LINK_MS }))
  }
  return paths.map((p) => {
    const l = links.get(p)
    return l && l.until > Date.now() ? l.url : undefined
  })
}

export type Snap = { id: string; own: boolean; date: string; time: string; since: number; path: string; photo: string; rows: DraftRow[] | null }

const draftPath = async (id: string) => `${await myId()}/drafts/${id}.json`

// rows: null = not read yet, [] = no food found.
export async function openSnaps(): Promise<Snap[]> {
  const { data, error } = await supabase
    .from('food_photos')
    .select('id, date, time, path, created_at')
    .eq('user_id', await myId())
    .eq('log_ids', '{}')
    .order('date')
    .order('time')
  if (error) throw error
  if (!data?.length) return []
  const box = supabase.storage.from('meal-photos')
  const photos = await photoLinks(data.map((r) => String(r.path))).catch(() => []) // the question still shows without its photo
  return Promise.all(
    data.map(async (r, i) => {
      const draft = await box.download(await draftPath(String(r.id)))
      return {
        id: String(r.id), own: String(r.path).includes('-app-'), date: String(r.date), time: String(r.time).slice(0, 5), since: Date.parse(String(r.created_at)),
        path: String(r.path), photo: photos[i] ?? '',
        rows: draft.data ? (JSON.parse(await draft.data.text()) as DraftRow[]) : null,
      }
    }),
  )
}

// The photos he said Yes to, newest first, each with the food rows it belongs to.
export type KeptPhoto = { id: string; path: string; photo: string; logs: string[] }
export async function mealPhotos(from: string, to: string): Promise<KeptPhoto[]> {
  const { data, error } = await supabase
    .from('food_photos')
    .select('id, path, log_ids')
    .eq('user_id', await myId())
    .neq('log_ids', '{}')
    .gte('date', from)
    .lte('date', to)
    .order('date', { ascending: false })
    .order('time', { ascending: false })
  if (error) throw error
  if (!data?.length) return []
  const photos = await photoLinks(data.map((r) => String(r.path)))
  return data.flatMap((r, i) => (photos[i] ? [{ id: String(r.id), path: String(r.path), photo: photos[i], logs: r.log_ids as string[] }] : []))
}

// Every food row of his between two dates, for the month page.
export async function logsBetween(from: string, to: string): Promise<FoodLog[]> {
  const { data, error } = await supabase.from('food_logs').select(COLUMNS).eq('user_id', await myId()).gte('date', from).lte('date', to).order('date').order('time')
  if (error) throw error
  return (data ?? []).map(toLog)
}

// Yes: the draft becomes his meal. The row ids are fixed, so a second tap is no double.
export async function confirmSnap(s: Snap): Promise<FoodLog[]> {
  const { data, error } = await supabase.from('food_logs').upsert(s.rows ?? [], { onConflict: 'id' }).select(COLUMNS)
  if (error) throw error
  const saved = (data ?? []).map(toLog)
  const marked = await supabase.from('food_photos').update({ log_ids: saved.map((l) => l.id) }).eq('id', s.id)
  if (marked.error) throw marked.error
  void supabase.storage.from('meal-photos').remove([await draftPath(s.id)])
  return saved
}

// No: the photo, its row and the draft all go.
export async function dropSnap(s: Pick<Snap, 'id' | 'path'>): Promise<void> {
  const { error } = await supabase.from('food_photos').delete().eq('id', s.id)
  if (error) throw error
  void supabase.storage.from('meal-photos').remove([s.path, await draftPath(s.id)])
}
