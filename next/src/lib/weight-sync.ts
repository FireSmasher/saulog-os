// Network side of the weight card.
import { supabase } from './supabase'
import { allWeights, sendWeight, type WeightRow } from './weight'

export function loadWeights(me: string): Promise<WeightRow[]> {
  return allWeights(async (from, to) => {
    const { data, error } = await supabase
      .from('weight_logs')
      .select('*')
      .eq('user_id', me)
      .order('date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to)
    if (error) throw error
    return data ?? []
  })
}

export async function saveWeight(me: string, w: WeightRow): Promise<void> {
  await sendWeight(async (row, onConflict) => (await supabase.from('weight_logs').upsert(row, { onConflict })).error, me, w)
}
