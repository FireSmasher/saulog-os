import { useEffect, useState } from 'react'
import { Switch } from './Settings'
import { disablePush, enablePush, pushState, type PushState } from '../lib/push'

// Smart reminders (Edge Function nudge): sent near his usual meal and gym times. This card only turns them on and off.
export function Reminder() {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    void pushState().then(setState).catch(() => setState('unsupported'))
  }, [])

  async function turnOn() {
    setBusy(true)
    setNote('')
    try {
      setState(await enablePush())
    } catch {
      setNote('The server part is not set up yet. It starts working once the setup paste is done.')
    } finally {
      setBusy(false)
    }
  }

  async function turnOff() {
    setBusy(true)
    try {
      await disablePush()
      setState('off')
    } finally {
      setBusy(false)
    }
  }

  if (!state || state === 'unsupported') return null
  return (
    <section className="card reminder" aria-label="Daily reminder">
      {state === 'needs-home-screen' && (
        <p className="small muted">To get a reminder, open this page in Safari, tap Share, then Add to Home Screen, and open it from there.</p>
      )}
      {state === 'blocked' && <p className="small muted">Notifications are off. Turn them on in iPhone Settings, Notifications, Saulog OS.</p>}
      {(state === 'off' || state === 'on') && (
        <>
          <p className="small muted">Two a day at most, half an hour before you usually eat or train. Silent once the day is done. If your streak is about to end, one more at 22:00 and one just before midnight.</p>
          <Switch label="Alerts" on={state === 'on'} disabled={busy} onChange={(on) => void (on ? turnOn() : turnOff())} />
        </>
      )}
      {note && <p className="small muted">{note}</p>}
    </section>
  )
}

// Asked once, after his first logged meal.
export function AskAlerts() {
  const KEY = 'saulog-asked-alerts'
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (localStorage.getItem(KEY)) return
    void pushState().then((s) => setShow(s === 'off'), () => {})
  }, [])
  const done = () => {
    localStorage.setItem(KEY, '1')
    setShow(false)
  }
  if (!show) return null
  return (
    <section className="card" aria-label="Alerts">
      <h2 className="card-title">May I remind you?</h2>
      <p className="small muted">Two a day at most. Nothing at night.</p>
      <div className="answers">
        <button className="btn btn-out" onClick={done}>
          No
        </button>
        <button className="btn" onClick={() => void enablePush().catch(() => {}).finally(done)}>
          Yes
        </button>
      </div>
    </section>
  )
}
