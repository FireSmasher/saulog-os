// One food_logs row as the app reads it. Its own file so food-parse can use it too.
import type { FoodLog } from './day'

export const COLUMNS = 'id, date, time, name, grams, kcal, protein, carb, fat, is_restaurant, item_type, item_id, notes'

export function toLog(r: Record<string, unknown>): FoodLog {
  return {
    id: String(r.id),
    date: String(r.date),
    time: String(r.time).slice(0, 5),
    name: String(r.name ?? ''),
    grams: Number(r.grams),
    kcal: Number(r.kcal),
    protein: Number(r.protein),
    carb: Number(r.carb),
    fat: Number(r.fat),
    is_restaurant: Boolean(r.is_restaurant),
    item_type: r.item_type == null ? null : String(r.item_type),
    item_id: r.item_id == null ? null : String(r.item_id),
    notes: String(r.notes ?? ''),
  }
}
