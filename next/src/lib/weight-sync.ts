// Network side of the weight card.
import { myId, supabase } from './supabase'
import type { WeightRow } from './weight'

export async function loadWeights(): Promise<WeightRow[]> {
  const me = await myId()
  const { data, error } = await supabase.from('weight_logs').select('*').eq('user_id', me).order('date', { ascending: true }).limit(2000)
  if (error) throw error
  return (data ?? []).map((r: Record<string, unknown>) => ({
    date: String(r.date),
    time: r.time ? String(r.time).slice(0, 5) : '',
    kg: Number(r.kg),
    source: r.source ? String(r.source) : null,
  }))
}

// Saves one weigh-in. Before the 1 Dec SQL runs there is no time column: then it falls back
// to the old one-per-day row so nothing is lost.
export async function saveWeight(w: WeightRow): Promise<void> {
  const me = await myId()
  const full = await supabase
    .from('weight_logs')
    .upsert({ user_id: me, date: w.date, time: w.time, kg: w.kg, source: w.source ?? 'app' }, { onConflict: 'user_id,date,time' })
  if (!full.error) return
  const old = await supabase.from('weight_logs').upsert({ user_id: me, date: w.date, kg: w.kg }, { onConflict: 'user_id,date' })
  if (old.error) throw full.error
}
