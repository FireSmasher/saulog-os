// Network side of the weight card.
import { supabase } from './supabase'
import { allPages } from './all-pages'
import { sendWeight, toWeight, type WeightRow } from './weight'

export async function loadWeights(me: string): Promise<WeightRow[]> {
  const rows = await allPages((from, to) =>
    supabase
      .from('weight_logs')
      .select('*')
      .eq('user_id', me)
      .order('date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to),
  )
  return rows.map(toWeight)
}

export async function saveWeight(me: string, w: WeightRow): Promise<void> {
  await sendWeight(async (row, onConflict) => (await supabase.from('weight_logs').upsert(row, { onConflict })).error, me, w)
}
