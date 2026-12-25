import { useState } from 'react'
import { readTheme, setTheme, THEMES } from '../lib/theme'
import { ChevronRightIcon } from './Icons'
import { Reminder } from './Reminder'
import { Segmented } from './Segmented'
import { WidgetToken } from './WidgetToken'

const LOOKS = THEMES.map((id) => ({ id, label: id }))

// Everything he sets once, folded under one quiet row at the end of Kain.
export function Settings({ email, onSignOut }: { email?: string; onSignOut: () => void }) {
  const [look, setLook] = useState(readTheme)
  return (
    <details className="settings">
      <summary className="list-row">
        <b className="list-main">Settings</b>
        <ChevronRightIcon />
      </summary>
      <div className="settings-body">
        <section className="glass card">
          <h2 className="card-title">Look</h2>
          <Segmented
            label="Look"
            items={LOOKS}
            value={look}
            onChange={(t) => {
              setTheme(t)
              setLook(t)
            }}
          />
        </section>
        <Reminder />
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
      </div>
    </details>
  )
}
