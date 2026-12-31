import { useState } from 'react'
import '../styles/move.css'
import { addDays, localTime } from '../lib/day'
import { ACTIVITY_KINDS, addActivity, deleteActivity, type ActivityKind, type ActivityLog } from '../lib/activity'
import { saveOnce } from '../lib/save-once'
import { BikeIcon, CloseIcon, RunIcon, WalkIcon } from './Icons'

const LABEL: Record<ActivityKind, string> = { walk: 'Walk', run: 'Run', bike: 'Bike', row: 'Row', stairs: 'Stairs', other: 'Other' }
const PICTURES = { walk: WalkIcon, run: RunIcon, bike: BikeIcon }

type Api = {
  add: typeof addActivity
  remove: typeof deleteActivity
}
const realApi: Api = { add: addActivity, remove: deleteActivity }

// Dev only: ?demo keeps everything in memory. import.meta.env.DEV is false in the build,
// so lib/demo.ts is never shipped.
const DEMO = import.meta.env.DEV && new URLSearchParams(location.search).has('demo')
async function getApi(): Promise<Api> {
  if (!DEMO) return realApi
  const m = await import('../lib/demo')
  return m.demoMove
}

type Props = {
  activity: ActivityLog[]
  steps: Record<string, number> // steps per day from Apple Health, last 42 days
  today: string
  onChange: (rows: ActivityLog[]) => void
  onToast: (text: string, action?: { label: string; run: () => void }) => void
}

// Digits (and one dot for km) only, so the number pad never leaves junk in the field.
const clean = (v: string, decimal: boolean) => {
  const t = v.replace(decimal ? /[^0-9.,]/g : /[^0-9]/g, '').replace(',', '.')
  return decimal ? t.replace(/^(\d*\.?\d*).*$/, '$1') : t
}

export function Move({ activity, steps, today, onChange, onToast }: Props) {
  const [kind, setKind] = useState<ActivityKind>('walk')
  const [mins, setMins] = useState(30)
  const [km, setKm] = useState('')
  const [busy, setBusy] = useState(false)
  const [viewed, setViewed] = useState(today)

  const day = viewed > today ? today : viewed
  const isToday = day === today
  const todays = activity.filter((a) => a.date === day)
  const oldest = addDays(today, -41)
  const dayLabel = isToday
    ? 'Today'
    : day === addDays(today, -1)
      ? 'Yesterday'
      : new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

  async function log() {
    if (busy) return
    setBusy(true)
    const distance = Number(km) > 0 ? Number(km) : null
    try {
      const api = await getApi()
      const saved = await saveOnce(
        `move|${day}|${kind}|${mins}|${distance}`,
        (id) => activity.some((r) => r.id === id),
        (id) => api.add({ date: day, time: localTime(), kind, minutes: mins, distance_km: distance }, id),
      )
      const rows = [...activity.filter((r) => r.id !== saved.id), saved]
      onChange(rows)
      setKm('')
      onToast(`${LABEL[kind]} ${mins} min logged`, {
        label: 'Undo',
        run: () => {
          onChange(rows.filter((r) => r.id !== saved.id))
          void api.remove(saved.id).catch(() => {
            onChange(rows)
            onToast('Could not undo. Check your connection.')
          })
        },
      })
    } catch {
      onToast('Not saved. Check your connection and tap again.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(a: ActivityLog) {
    onChange(activity.filter((r) => r.id !== a.id))
    try {
      await (await getApi()).remove(a.id)
    } catch {
      onChange(activity)
      onToast('Could not delete. Check your connection.')
    }
  }

  return (
    <section className="card move" aria-label="Move">
      <div className="move-days" role="group" aria-label="Day">
        <button className="move-chip" aria-label="Previous day" disabled={day <= oldest} onClick={() => setViewed(addDays(day, -1))}>
          ‹
        </button>
        <span className="move-day">{dayLabel}</span>
        <button className="move-chip" aria-label="Next day" disabled={isToday} onClick={() => setViewed(addDays(day, 1))}>
          ›
        </button>
      </div>
      <div className="move-pics" role="group" aria-label="Kind">
        {(['walk', 'run', 'bike'] as const).map((k) => {
          const Pic = PICTURES[k]
          return (
            <button key={k} aria-pressed={k === kind} onClick={() => setKind(k)}>
              <Pic />
              {LABEL[k]}
            </button>
          )
        })}
      </div>
      <div className="move-more" role="group" aria-label="Other kinds">
        {ACTIVITY_KINDS.filter((k) => !(k in PICTURES)).map((k) => (
          <button key={k} className="link-btn" aria-pressed={k === kind} onClick={() => setKind(k)}>
            {LABEL[k]}
          </button>
        ))}
      </div>
      <label className="share">
        <span className="line">
          <b>{LABEL[kind]}</b>
          <span>{mins} min</span>
        </span>
        <input type="range" className="slide" min={5} max={180} step={5} value={mins} aria-label="Minutes" aria-valuetext={`${mins} minutes`} onChange={(e) => setMins(Number(e.target.value))} style={{ '--at': `${((mins - 5) / 175) * 100}%` } as React.CSSProperties} />
      </label>
      <div className="move-row">
        <label className="move-field">
          <input
            aria-label="Kilometres, optional"
            inputMode="decimal"
            pattern="[0-9]*[.,]?[0-9]*"
            enterKeyHint="done"
            placeholder="0"
            value={km}
            onChange={(e) => setKm(clean(e.target.value, true))}
          />
          <small>km</small>
        </label>
        <button className="btn move-log" disabled={busy} onClick={log}>
          Log
        </button>
      </div>
      {todays.length === 0 && !isToday && <p className="small muted">Nothing logged this day.</p>}
      {todays.length > 0 && (
        <ul className="move-list">
          {todays.map((a) => (
            <li key={a.id}>
              <span className="move-what">{LABEL[a.kind]}</span>
              <span className="move-num">
                {a.minutes ?? 0} min{a.distance_km ? ` · ${a.distance_km} km` : ''}
              </span>
              <button className="move-x" aria-label={`Delete ${LABEL[a.kind]} ${a.minutes ?? 0} minutes`} onClick={() => void remove(a)}>
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
      {(steps[day] ?? 0) > 0 && <p className="small muted move-steps">Steps {isToday ? 'today' : 'that day'}: {steps[day].toLocaleString('en-GB')}</p>}
    </section>
  )
}
