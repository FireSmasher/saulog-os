import { useCallback, useEffect, useMemo, useState } from 'react'
import { startsOn } from '../lib/buhat'
import { localDate } from '../lib/day'
import { fullDate } from '../lib/dates'
import { ChevronRightIcon } from './Icons'
import { Wheel } from './Moves'
import { userKey } from '../lib/user-store'
import { newWeighIn, parseWeight, stampWeighIn, weekLine, weightTrend, type WeightRow } from '../lib/weight'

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
  const [picked, setPicked] = useState(false) // he chose the day or time himself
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
    window.addEventListener('online', sync) // a weigh-in from offline goes up right away
    return () => window.removeEventListener('online', sync)
  }, [sync])

  function openForm() {
    const now = newWeighIn()
    setKg(String(t.last?.kg ?? 80))
    setDate(now.date)
    setTime(now.time)
    setPicked(false)
    setOpen(true)
  }

  const value = parseWeight(kg)
  async function save() {
    if (value === null) return
    const w: WeightRow = { ...stampWeighIn(picked, { date, time }), kg: value, source: 'app' }
    write(PENDING, merge(read<WeightRow[]>(PENDING, []), [w]))
    setRows((r) => merge(r, [w]))
    setKg('')
    setOpen(false)
    try {
      await api.save(w)
      write(PENDING, read<WeightRow[]>(PENDING, []).filter((x) => key(x) !== key(w)))
      onToast(`${value} kg saved${w.time ? ` at ${w.time}` : ''}`)
      void sync()
    } catch {
      onToast(`Weight kept on this phone · ${value} kg. It goes up when you are online.`)
    }
  }

  const t = useMemo(() => weightTrend(rows, today), [rows, today])
  const shown = rows.filter((r) => r.date >= startsOn(api.uid))
  const recent = [...shown].reverse()
  // Ten kilos both ways from the last weigh-in, in steps of 100 grams.
  const wheel = useMemo(() => Array.from({ length: 201 }, (_, i) => Math.round(((t.last?.kg ?? 80) - 10) * 10 + i) / 10), [t.last?.kg])

  return (
    <section className="card" aria-label="Bodyweight">
      <p className="eyebrow">Weight</p>
      {t.last ? (
        <div>
          <p className="weight-now">
            {t.last.kg} <small>kg</small>
          </p>
          <p className="small muted weight-note">{fullDate(t.last.date)}{t.last.time ? `, ${t.last.time.slice(0, 5)}` : ''}</p>
          {t.avg !== null && (
            <p className="small muted weight-note">
              7-day average {t.avg} kg
              {t.change !== null ? `, ${t.change > 0 ? '+' : ''}${t.change} kg on the week before` : ''}
            </p>
          )}
        </div>
      ) : (
        <h2 className="card-title">No weigh-ins yet</h2>
      )}
      <WeightChart rows={weekLine(shown).slice(-30)} />
      {open ? (
        <div className="weight-form">
          <Wheel label="Weight" values={wheel} value={value ?? t.last?.kg ?? 80} show={(n) => `${n.toFixed(1)} kg`} onChange={(n) => setKg(String(n))} />
          <label className="field">
            Or type it
            <input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} />
          </label>
          <label className="field">
            Day
            <input type="date" value={date} max={today} onChange={(e) => {
                if (!e.target.value) return
                setDate(e.target.value)
                setPicked(true)
              }} />
          </label>
          <label className="field">
            Time (optional)
            <input type="time" value={time} onChange={(e) => {
                setTime(e.target.value)
                setPicked(true)
              }} />
          </label>
          <div className="card-foot">
            <button className="link-btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="btn" disabled={value === null} onClick={() => void save()}>
              {value === null ? 'Check the weight' : 'Save weight'}
            </button>
          </div>
        </div>
      ) : (
        <div className="card-foot">
          <span className="small muted">10 seconds</span>
          <button className="btn btn-out" onClick={openForm}>
            Log weight
          </button>
        </div>
      )}
      {recent.length > 1 && (
        <button className="link-btn" aria-expanded={all} onClick={() => setAll((a) => !a)}>
          All weigh-ins <ChevronRightIcon className="turn" />
        </button>
      )}
      {all && (
        <ul className="list">
          {recent.slice(0, 60).map((r) => (
            <li key={key(r)} className="list-row">
              <span className="list-main">
                {fullDate(r.date)}
                {r.time && <small className="set-time">{r.time.slice(0, 5)}</small>}
              </span>
              <b>{r.kg} kg</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const dayMonth = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

// The average of each week up to that day, as one smooth line, spaced by date. The newest number is already big above the line.
const smooth = (p: number[][]) => p.map(([x, y], i) => (i ? `C${(p[i - 1][0] + x) / 2} ${p[i - 1][1]} ${(p[i - 1][0] + x) / 2} ${y} ${x} ${y}` : `M${x} ${y}`)).join('')

function WeightChart({ rows }: { rows: WeightRow[] }) {
  if (rows.length < 2) return null
  const at = (r: WeightRow) => Date.parse(r.date + 'T12:00:00Z')
  const first = rows[0]
  const last = rows[rows.length - 1]
  const span = at(last) - at(first)
  if (span <= 0) return null
  const lo = Math.min(...rows.map((r) => r.kg))
  const hi = Math.max(...rows.map((r) => r.kg))
  const x = (r: WeightRow) => 8 + ((at(r) - at(first)) / span) * 284
  const y = (r: WeightRow) => (hi > lo ? 62 - ((r.kg - lo) / (hi - lo)) * 38 : 43)
  const middle = rows.length === 3 && x(rows[1]) > 70 && x(rows[1]) < 230 ? rows[1] : null
  return (
    <svg
      className="weight-chart"
      viewBox="0 0 300 92"
      role="img"
      aria-label={`Weight from ${first.kg} kg on ${dayMonth(first.date)} to ${last.kg} kg on ${dayMonth(last.date)}`}
    >
      <path d={smooth(rows.map((r) => [x(r), y(r)]))} />
      {[first, ...(middle ? [middle] : [])].map((r) => (
        <g key={key(r)} textAnchor={r === first ? 'start' : 'middle'}>
          <circle cx={x(r)} cy={y(r)} r="4" />
          <text x={r === first ? 2 : x(r)} y={y(r) - 10}>
            {r.kg}
          </text>
          <text x={r === first ? 2 : x(r)} y="88">
            {dayMonth(r.date)}
          </text>
        </g>
      ))}
      <circle className="on" cx={x(last)} cy={y(last)} r="6" />
      <text x="298" y="88" textAnchor="end">
        {dayMonth(last.date)}
      </text>
    </svg>
  )
}
