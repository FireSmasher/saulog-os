import { useEffect } from 'react'
import '../styles/rewards.css'
import { fmt, type Totals } from '../lib/day'
import type { Gain } from '../lib/rewards'
import { CheckIcon, FlameIcon } from './Icons'

type Targets = { kcal: number; protein: number } | null

export function Bar({ value, target }: { value: number; target: number }) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0
  return (
    <div className="bar">
      <div className="bar-fill" style={{ width: `${pct}%` }} />
    </div>
  )
}

type JustLoggedProps = {
  title: string
  count: number
  added: Totals
  eaten: Totals
  targets: Targets
  gain: Gain
  next: { title: string; detail: string } | null
  onDone: () => void
  onUndo: () => void
}

// "Lunch logged" (Figma 14:85): one-second feedback, then out of the way.
export function JustLogged({ title, count, added, eaten, targets, gain, next, onDone, onUndo }: JustLoggedProps) {
  useEffect(() => {
    navigator.vibrate?.(12)
  }, [])
  const kT = targets?.kcal ?? 0
  const pT = targets?.protein ?? 0
  return (
    <div className="sheet-backdrop" onClick={onDone}>
      <section className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <span className="sheet-grip" />
        <span className="done-badge">
          <CheckIcon />
        </span>
        <h2 className="sheet-title">{title}</h2>
        <p className="sheet-sub">
          {count} {count === 1 ? 'food' : 'foods'}, {fmt(added.kcal)} kcal, {fmt(added.protein)} g protein
        </p>
        <div className="sheet-pills">
          {gain.xp > 0 && <span className="pill pill-accent">+{gain.xp} XP</span>}
          {gain.dayNowSafe && gain.streak > 0 && (
            <span className="pill pill-reward">
              <FlameIcon /> Day {gain.streak} is safe
            </span>
          )}
          {gain.levelUp && <span className="pill pill-reward">Level {gain.levelUp}</span>}
        </div>
        {targets && (
          <div className="sheet-bars">
            <div className="bar-row">
              <span>Calories</span>
              <span className="muted">
                {fmt(eaten.kcal)} of {fmt(kT)} kcal
              </span>
            </div>
            <Bar value={eaten.kcal} target={kT} />
            <div className="bar-row">
              <span>Protein</span>
              <span className="muted">
                {fmt(eaten.protein)} of {fmt(pT)} g
              </span>
            </div>
            <Bar value={eaten.protein} target={pT} />
          </div>
        )}
        {next && (
          <div className="sheet-next">
            <strong>{next.title}</strong>
            <span>{next.detail}</span>
          </div>
        )}
        <button className="btn sheet-btn" onClick={onDone} autoFocus>
          Done
        </button>
        <button className="link-btn sheet-undo" onClick={onUndo}>
          Undo
        </button>
      </section>
    </div>
  )
}
