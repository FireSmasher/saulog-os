import { useState } from 'react'
import { estimate } from '../lib/capture'
import { ownFood, type Food } from '../lib/plate'

const NUMBERS = [['kcal', 'Calories'], ['protein', 'Protein, g'], ['carb', 'Carbs, g'], ['fat', 'Fat, g']] as const

// Below a long list it would open out of sight.
const show = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' })

// Under the search results. Give it `key={name}`, so the numbers of one food never stay for the next.
export function NotListed({ name, found, onUse }: { name: string; found: boolean; onUse: (food: Food) => void }) {
  const [none, setNone] = useState(false)
  if (none || !found) return <NewFood name={name} onUse={onUse} />
  return (
    <button className="link-btn" onClick={() => setNone(true)}>
      None of these
    </button>
  )
}

// What he typed is in no list: his Mac estimates it, or he copies the numbers from the packet.
function NewFood({ name, onUse }: { name: string; onUse: (food: Food) => void }) {
  const [typed, setTyped] = useState({ kcal: '', protein: '', carb: '', fat: '' })
  const [guess, setGuess] = useState<Food | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const food = ownFood(name, typed, guess)

  async function ask() {
    setBusy(true)
    setStatus('Your Mac is working it out')
    const res = await estimate(name)
    setBusy(false)
    if ('error' in res) return setStatus(res.error)
    setStatus('An estimate. Change what you know better.')
    setGuess(res)
    setTyped({ kcal: String(res.kcal), protein: String(res.protein), carb: String(res.carb), fat: String(res.fat) })
  }

  return (
    <section ref={show} className="new-food" aria-label="A new food">
      <h2 className="card-title">{name} is new</h2>
      <button className="btn btn-out" disabled={busy} onClick={() => void ask()}>
        Estimate it for me
      </button>
      {status && (
        <p className="muted" role="status">
          {status}
        </p>
      )}
      <p className="muted">Or copy it from the packet, per 100 g. Left empty counts as 0.</p>
      <div className="new-numbers">
        {NUMBERS.map(([k, label]) => (
          <label key={k} className="field">
            {label}
            <input inputMode="decimal" autoComplete="off" value={typed[k]} onChange={(e) => setTyped({ ...typed, [k]: e.target.value })} />
          </label>
        ))}
      </div>
      <button className="btn" disabled={!food || busy} onClick={() => food && onUse(food)}>
        {food || !typed.kcal.trim() ? 'Use this food' : 'Check the numbers'}
      </button>
    </section>
  )
}
