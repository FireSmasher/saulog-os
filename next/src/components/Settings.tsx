import { useState } from 'react'
import { readTheme, setTheme, THEMES } from '../lib/theme'
import { restSound, setRestSound } from '../lib/sound'
import { Reminder } from './Reminder'
import { Segmented } from './Segmented'
import { WidgetToken } from './WidgetToken'

const LOOKS = THEMES.map((id) => ({ id, label: id }))

export function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button className="switch-row" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}>
      {label}
      <i />
    </button>
  )
}

// Everything he sets once, at the end of the streak page: food, gym, app.
export function Settings({ email, onSignOut }: { email?: string; onSignOut: () => void }) {
  const [look, setLook] = useState(readTheme)
  const [sound, setSound] = useState(restSound)
  return (
    <section className="settings-body" aria-label="Settings">
      <h1 className="header-title">Settings</h1>
      <h2 className="card-title">Food</h2>
      <Reminder />
      <h2 className="card-title">Gym</h2>
      <Switch
        label="Sound when rest is over"
        on={sound}
        onChange={(on) => {
          setRestSound(on)
          setSound(on)
        }}
      />
      <h2 className="card-title">App</h2>
      <Segmented
        label="Look"
        items={LOOKS}
        value={look}
        onChange={(t) => {
          setTheme(t)
          setLook(t)
        }}
      />
      <WidgetToken />
      <div>
        <div className="footer-line small muted">
          <span>{email}</span>
          <button className="link-btn" onClick={onSignOut}>
            Sign out
          </button>
        </div>
        <a className="link-btn" href="../?old=1">
          Quarters and old app
        </a>
      </div>
    </section>
  )
}
