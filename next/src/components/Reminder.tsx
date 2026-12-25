import { useEffect, useState } from 'react'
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
    <section className="glass card reminder" aria-label="Daily reminder">
      <h2 className="card-title">Daily reminder</h2>
      {state === 'needs-home-screen' && (
        <p className="small muted">To get a reminder, open this page in Safari, tap Share, then Add to Home Screen, and open it from there.</p>
      )}
      {state === 'blocked' && <p className="small muted">Notifications are off. Turn them on in iPhone Settings, Notifications, Saulog OS.</p>}
      {(state === 'off' || state === 'on') && (
        <>
          <p className="small muted">{state === 'on' ? 'On. ' : ''}Nudges come near your usual meal and gym times, only when nothing is logged yet.</p>
          <div className="reminder-row">
            {state === 'on' ? (
              <button className="btn btn-quiet" disabled={busy} onClick={turnOff}>
                Turn off
              </button>
            ) : (
              <button className="btn" disabled={busy} onClick={() => void turnOn()}>
                Turn on
              </button>
            )}
          </div>
        </>
      )}
      {note && <p className="small muted">{note}</p>}
    </section>
  )
}
