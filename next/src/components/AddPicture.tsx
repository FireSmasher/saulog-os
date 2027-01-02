// The pictures of one meal before they go off: turn one, add a close-up, say what it is.
import { useEffect, useRef, useState } from 'react'
import { MAX_PICTURES, type Taken } from '../lib/photo-time'
import { mealName } from '../lib/day'
import { turned } from '../lib/capture'
import { CloseIcon, PlusIcon, TurnIcon } from './Icons'

export type NewMeal = { id: string; files: File[]; at: Taken; ask: boolean } // ask: no time inside the picture

type Pic = { file: File; url: string; turn: number }
type Props = {
  meal: NewMeal
  today: string
  day: string // '' for today, else its name
  more: number // meals that come after this one
  onSend: (files: File[], at: Taken, about: string) => void
  onClose: () => void
  onBad: () => void
  onPics: (files: File[]) => void // a close-up came or went
}

export const aboutMeal = (what: string, place: string) =>
  [what.trim() && `It is ${what.trim()}.`, place.trim() && `It is from the restaurant ${place.trim()}.`].filter(Boolean).join(' ')

export function AddPicture({ meal, today, day, more, onSend, onClose, onBad, onPics }: Props) {
  const [pics, setPics] = useState<Pic[]>(() => meal.files.map((file) => ({ file, url: URL.createObjectURL(file), turn: 0 })))
  const [at, setAt] = useState(meal.at)
  const [what, setWhat] = useState('')
  const [place, setPlace] = useState('')
  const [busy, setBusy] = useState(false)
  const closeUp = useRef<HTMLInputElement>(null)
  const urls = useRef(new Set<string>())
  for (const p of pics) urls.current.add(p.url)
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])

  const first = useRef(true)
  useEffect(() => {
    if (!first.current) onPics(pics.map((p) => p.file))
    first.current = false
  }, [pics.length]) // eslint-disable-line

  const patch = (url: string, turn: number) => setPics((l) => l.map((p) => (p.url === url ? { ...p, turn } : p)))

  async function send() {
    setBusy(true)
    try {
      onSend(await Promise.all(pics.map((p) => (p.turn % 4 ? turned(p.file, p.turn % 4) : p.file))), at, aboutMeal(what, place))
    } catch {
      setBusy(false)
      onBad()
    }
  }

  return (
    <div className="sheet-backdrop">
      <section className="sheet" role="dialog" aria-modal="true" aria-label="Your meal">
        <span className="sheet-grip" />
        <h2 className="card-title">{meal.ask ? 'When was this?' : `${mealName(at.time)}, ${day ? `${day}, ` : ''}${at.time}`}</h2>
        <div className={`pics${pics.length === 1 ? ' pics-one' : ''}`}>
          {pics.map((p, i) => (
            <figure key={p.url} className="pic">
              <img src={p.url} alt={`Picture ${i + 1}`} style={{ transform: `rotate(${p.turn * 90}deg)` }} />
              <button className="pic-btn" aria-label={`Turn picture ${i + 1}`} onClick={() => patch(p.url, p.turn + 1)}>
                <TurnIcon />
              </button>
              {pics.length > 1 && (
                <button className="pic-btn pic-x" aria-label={`Remove picture ${i + 1}`} onClick={() => setPics((l) => l.filter((x) => x.url !== p.url))}>
                  <CloseIcon />
                </button>
              )}
            </figure>
          ))}
          {pics.length < MAX_PICTURES && (
            <button className="pic pic-add" onClick={() => closeUp.current?.click()}>
              <PlusIcon />
              Close-up
            </button>
          )}
        </div>
        <input
          ref={closeUp}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            setPics((l) => [...l, ...files.map((file) => ({ file, url: URL.createObjectURL(file), turn: 0 }))].slice(0, MAX_PICTURES))
          }}
        />
        {meal.ask && (
          <div className="pic-when">
            <label className="field sheet-field">
              Day
              <input type="date" value={at.date} max={today} onChange={(e) => e.target.value && setAt({ ...at, date: e.target.value })} />
            </label>
            <label className="field sheet-field">
              Time
              <input type="time" value={at.time} onChange={(e) => e.target.value && setAt({ ...at, time: e.target.value })} />
            </label>
          </div>
        )}
        <label className="field sheet-field">
          What is it? (optional)
          <input type="text" value={what} maxLength={200} autoComplete="off" onChange={(e) => setWhat(e.target.value)} />
        </label>
        <label className="field sheet-field">
          Restaurant (optional)
          <input type="text" value={place} maxLength={100} autoComplete="off" onChange={(e) => setPlace(e.target.value)} />
        </label>
        <button className="btn sheet-btn" disabled={busy} onClick={() => void send()}>
          {more ? `Send, ${more} more to go` : 'Send'}
        </button>
        <button className="sheet-undo" disabled={busy} onClick={onClose}>
          Do not add
        </button>
      </section>
    </div>
  )
}
