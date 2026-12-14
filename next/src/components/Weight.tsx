import { useCallback, useEffect, useMemo, useState } from 'react'
import { localDate } from '../lib/day'
import { fullDate } from '../lib/dates'
import { userKey } from '../lib/user-store'
import { newWeighIn, parseWeight, weightTrend, type WeightRow } from '../lib/weight'

// Bodyweight card (Edwin, 1 Dec 2026). Every weigh-in goes to Supabase (weight_logs); one
// that cannot be sent yet waits in a list on this phone and is sent on the next open.
export type WeightApi = { uid: string; load: () => Promise<WeightRow[]>; save: (w: WeightRow) => Promise<void> }

const read = <T,>(k: string, f: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) || 'null') as T) ?? f
  } catch {
    return f
  }
}
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    // storage blocked: fine
  }
}
const key = (r: WeightRow) => `${r.date}|${r.time}`

function merge(a: WeightRow[], b: WeightRow[]): WeightRow[] {
  const m = new Map<string, WeightRow>()
  for (const r of [...a, ...b]) m.set(key(r), r)
  return [...m.values()].sort((x, y) => key(x).localeCompare(key(y)))
}

export function Weight({ api, onToast }: { api: WeightApi; onToast: (t: string) => void }) {
  const today = localDate()
  const CACHE = userKey('weights', api.uid)
  const PENDING = userKey('weight-pending', api.uid)
  const [rows, setRows] = useState<WeightRow[]>(() => merge(read<WeightRow[]>(CACHE, []), read<WeightRow[]>(PENDING, [])))
  const [open, setOpen] = useState(false)
  const [kg, setKg] = useState('')
  const [date, setDate] = useState(today)
  const [time, setTime] = useState('')
  const [all, setAll] = useState(false)

  const sync = useCallback(async () => {
    for (const p of read<WeightRow[]>(PENDING, [])) {
      try {
        await api.save(p)
        write(PENDING, read<WeightRow[]>(PENDING, []).filter((x) => key(x) !== key(p)))
      } catch {
        break
      }
    }
    try {
      const fresh = merge(await api.load(), read<WeightRow[]>(PENDING, []))
      setRows(fresh)
      write(CACHE, fresh)
    } catch {
      // offline: the cached list stays
    }
  }, [api, CACHE, PENDING])

  useEffect(() => {
    void sync()
  }, [sync])

  function openForm() {
    const now = newWeighIn()
    setDate(now.date)
    setTime(now.time)
    setOpen(true)
  }

  const value = parseWeight(kg)
  async function save() {
    if (value === null) return
    const w: WeightRow = { date, time, kg: value, source: 'app' }
    write(PENDING, merge(read<WeightRow[]>(PENDING, []), [w]))
    setRows((r) => merge(r, [w]))
    setKg('')
    setOpen(false)
    try {
      await api.save(w)
      write(PENDING, read<WeightRow[]>(PENDING, []).filter((x) => key(x) !== key(w)))
      onToast(`Weight saved · ${value} kg`)
      void sync()
    } catch {
      onToast(`Weight kept on this phone · ${value} kg. It goes up when you are online.`)
    }
  }

  const t = useMemo(() => weightTrend(rows, today), [rows, today])
  const recent = [...rows].reverse()
  const spark = rows.slice(-30)
  const lo = Math.min(...spark.map((r) => r.kg))
  const hi = Math.max(...spark.map((r) => r.kg))
  const pts = spark.map((r, i) => `${spark.length > 1 ? (i / (spark.length - 1)) * 100 : 50},${hi > lo ? 28 - ((r.kg - lo) / (hi - lo)) * 24 : 16}`).join(' ')

  return (
    <section className="glass card weight-card" aria-label="Bodyweight">
      <div className="weight-head">
        <div>
          <h2 className="card-title">Weight</h2>
          <span className="small muted">
            {t.last ? `Last ${t.last.kg} kg · ${t.last.date === today ? 'today' : fullDate(t.last.date)}` : 'No weigh-ins yet'}
            {t.avg !== null ? ` · 7-day avg ${t.avg} kg` : ''}
            {t.change !== null ? ` (${t.change > 0 ? '+' : ''}${t.change} kg vs week before)` : ''}
          </span>
        </div>
        {!open && (
          <button className="way" onClick={openForm}>
            Log weight
          </button>
        )}
      </div>
      {spark.length > 1 && (
        <svg className="weight-spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      {open && (
        <div className="weight-form">
          <label className="field">
            kg
            <input inputMode="decimal" placeholder="92.4" value={kg} autoFocus onChange={(e) => setKg(e.target.value)} />
          </label>
          <label className="field">
            Day
            <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
          <label className="field">
            Time (optional)
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <div className="weight-actions">
            <button className="btn" disabled={value === null} onClick={() => void save()}>
              Save
            </button>
            <button className="link-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {recent.length > 0 && (
        <ul className="weight-list">
          {recent.slice(0, all ? 60 : 5).map((r) => (
            <li key={key(r)}>
              <span className="weight-when">
                {fullDate(r.date)}
                {r.time && <small className="set-time">{r.time.slice(0, 5)}</small>}
              </span>
              <strong>{r.kg} kg</strong>
            </li>
          ))}
        </ul>
      )}
      {recent.length > 5 && (
        <button className="link-btn" onClick={() => setAll((a) => !a)}>
          {all ? 'Show less' : 'Show more'}
        </button>
      )}
    </section>
  )
}
