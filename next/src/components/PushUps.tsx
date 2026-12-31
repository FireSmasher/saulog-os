import { useState } from 'react'
import '../styles/move.css'
import { setClock, type WSet } from '../lib/buhat'
import { CloseIcon } from './Icons'

type Props = {
  sets: WSet[] // today's, oldest first
  week: number // the last seven days together
  last: number // what he did last time, to start from
  onSave: (reps: number) => Promise<void>
  onRemove: (index: number) => Promise<void>
}

// Push-ups any time of the day, outside a workout (Edwin, 1 Jan 2027). Save stamps the time.
export function PushUps({ sets, week, last, onSave, onRemove }: Props) {
  const [text, setText] = useState(String(last))
  const [busy, setBusy] = useState(false)
  const n = Number(text)
  const ok = Number.isInteger(n) && n >= 1 && n <= 500
  const total = sets.reduce((t, s) => t + s.reps, 0)
  const step = (by: number) => setText(String(Math.max(1, Math.min(500, (ok ? n : last) + by))))
  async function run(work: Promise<void>) {
    setBusy(true)
    try {
      await work
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card move" aria-label="Push-ups">
      <div>
        <h2 className="list-title">Push-ups</h2>
        <p className="weight-now">
          {total} <small>today</small>
        </p>
        <p className="small muted weight-note">{week} in the last 7 days</p>
      </div>
      <div className="move-row">
        <button className="move-chip" aria-label="One less" onClick={() => step(-1)}>
          −
        </button>
        <label className="move-field">
          <input aria-label="How many push-ups" inputMode="numeric" pattern="[0-9]*" enterKeyHint="done" value={text} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value.replace(/\D/g, ''))} />
        </label>
        <button className="move-chip" aria-label="One more" onClick={() => step(1)}>
          +
        </button>
        <button className="btn move-log" disabled={busy || !ok} onClick={() => void run(onSave(n))}>
          Save
        </button>
      </div>
      {sets.length > 0 && (
        <ul className="move-list">
          {sets.map((s, i) => (
            <li key={s.id ?? i}>
              <span className="move-what">{s.reps}</span>
              <span className="move-num">{setClock(s)}</span>
              <button className="move-x" disabled={busy} aria-label={`Delete ${s.reps} push-ups${setClock(s) ? ` at ${setClock(s)}` : ''}`} onClick={() => void run(onRemove(i))}>
                <CloseIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
