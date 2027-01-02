import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { addDays, fmt, gramsLabel, mealName, type FoodLog } from '../lib/day'
import { loadLibrary, type Snap } from '../lib/capture'
import { place } from '../lib/labels'
import { foodsFromHistory, itemFromFood, itemFromRow, itemNumbers, part, plateTotals, search, type DraftRow, type Food, type MealRow, type PlateItem } from '../lib/plate'
import { askLine } from '../lib/words'
import { CheckIcon, ChevronRightIcon, CloseIcon, MicIcon, MinusIcon, PlusIcon } from './Icons'
import { NotListed } from './NewFood'
import { HoldButton, Ruler, SaveLabel, tickTime, type Saving } from './Moves'

export const shortName = (name: string) => name.split(',')[0]
export const about = (i: Pick<PlateItem, 'grams' | 'gramsGuess'>) => `${i.gramsGuess ? 'about ' : ''}${gramsLabel(i.grams)}`
const macros = (t: { protein: number; carb: number; fat: number }) => `${fmt(t.protein)} protein, ${fmt(t.carb)} carbs, ${fmt(t.fat)} fat`
export const mealLine = (t: { kcal: number; protein: number; carb: number; fat: number }) => `${fmt(t.kcal)} kcal, ${macros(t)}`
export { macros }

const MAX_LABELS = 5

// His photo with the foods written on it. Tap a label to change that food.
export function MealPhoto({ photo, rows, picked, onPick, top, bottom, className = 'meal-photo' }: {
  photo: string
  rows: MealRow[]
  picked?: string | null
  onPick: (id: string) => void
  top?: number
  bottom?: number
  className?: string
}) {
  const [size, setSize] = useState<{ photo: [number, number]; box: [number, number] } | null>(null)
  const items = rows.slice(0, MAX_LABELS).map(itemFromRow)
  const spots = size ? place(items.map((i) => i.at), size.photo, size.box, top, bottom) : []
  return (
    <div className={className}>
      <img
        src={photo}
        alt="Your meal"
        onLoad={(e) => {
          const el = e.currentTarget
          setSize({ photo: [el.naturalWidth || 4, el.naturalHeight || 3], box: [el.clientWidth, el.clientHeight] })
        }}
      />
      {spots.map(([x, y], n) => (
        <button key={items[n].key} className="food-label" aria-pressed={picked === undefined ? undefined : picked === items[n].key} style={{ left: `${x}%`, top: `${y}%`, '--i': n } as React.CSSProperties} onClick={() => onPick(items[n].key)}>
          <b>{shortName(items[n].name)}</b>
          {about(items[n])}
        </button>
      ))}
    </div>
  )
}

// Every picture of one meal, so he sees that nothing is missing. A tap shows one large.
export function Pictures({ photos, shown, onShow }: { photos: string[]; shown?: number; onShow?: (i: number) => void }) {
  return (
    // A tap or a slide here does not swipe the card below it.
    <div className="shots" onPointerDown={(e) => e.stopPropagation()}>
      {photos.map((p, i) => {
        const img = <img src={p} alt={onShow ? '' : 'Another picture of this meal'} draggable={false} />
        return onShow ? (
          <button key={p} aria-label={`Picture ${i + 1} of ${photos.length}`} aria-pressed={i === shown} onClick={() => onShow(i)}>
            {img}
          </button>
        ) : (
          <span key={p}>{img}</span>
        )
      })}
    </div>
  )
}

// ---------- One meal: what was it, and how much ----------

type MealViewProps = {
  title: string
  photos: string[] // the main one first: the foods are written on it
  rows: MealRow[]
  pick?: string | null // opens with this food ready to change
  draft?: boolean // not logged yet
  history: FoodLog[]
  onSave: (items: PlateItem[], removed: string[]) => Promise<() => void> // what to do after the tick
  onDelete?: () => void
  onClose: () => void
}

export function MealView({ title, photos, rows, pick, draft, history, onSave, onDelete, onClose }: MealViewProps) {
  const [items, setItems] = useState(() => rows.map(itemFromRow))
  const [shown, setShown] = useState(0)
  const photo = photos[shown] ?? photos[0]
  const [picked, setPicked] = useState<string | null>(pick ?? null)
  const [finding, setFinding] = useState<string | null>(null) // key of the food to swap, or 'new'
  const [query, setQuery] = useState('')
  const [library, setLibrary] = useState<Food[]>([])
  const [saving, setSaving] = useState<Saving>(false)
  const [failed, setFailed] = useState(false)
  const foods = useMemo(() => [...foodsFromHistory(history), ...library], [history, library])
  const hits = query.trim() ? search(foods, query) : foods.filter((f) => f.mine).sort((a, b) => b.mine! - a.mine!).slice(0, 8)
  const start = useRef(items)
  const changed = items !== start.current
  const guess = items.some((i) => i.gramsGuess)

  useEffect(() => {
    void loadLibrary().then(setLibrary)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, []) // eslint-disable-line

  // How much of the plate he ate. Every weight moves with it.
  const [share, setShare] = useState(100)
  const whole = useRef<{ share: number; items: PlateItem[] } | null>(null)
  function eat(n: number) {
    const { share: from, items: all } = (whole.current ??= { share, items })
    setShare(n)
    setItems((l) => l.map((i) => part(all.find((a) => a.key === i.key) ?? i, n / from)))
  }

  const update = (key: string, patch: Partial<PlateItem>) => {
    whole.current = null
    setItems((l) => l.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  }

  function choose(f: Food) {
    whole.current = null
    if (finding === 'new') {
      const item = itemFromFood(f, f.lastGrams ?? 100, 'search')
      setItems((l) => [...l, item])
      setPicked(item.key)
    } else if (finding) {
      const { kcal, protein, carb, fat } = f
      update(finding, { name: f.name, per100: { kcal, protein, carb, fat }, barcode: f.barcode, nutritionGuess: !!f.guess })
    }
    setFinding(null)
    setQuery('')
  }

  // Saving is his OK: every weight is his from here on.
  async function save() {
    if (!changed && !guess && !draft) return onClose()
    setSaving('busy')
    setFailed(false)
    try {
      const close = await onSave(items.map((i) => ({ ...i, gramsGuess: false })), rows.map((r) => r.id).filter((id) => !items.some((i) => i.key === id)))
      setSaving('done')
      await tickTime()
      close()
    } catch {
      setFailed(true)
      setSaving(false)
    }
  }

  const name = title.split(',')[0].toLowerCase()
  return (
    <div className="page" role="dialog" aria-modal="true" aria-label={title} data-pull={changed || saving ? 'no' : undefined}>
      <button className="page-close" data-back aria-label="Back" autoFocus onClick={() => saving || onClose()}>
        <ChevronRightIcon className="flip" />
      </button>
      {photo && <MealPhoto photo={photo} rows={(photo === photos[0] ? items : []).map((i) => ({ id: i.key, name: i.name, grams: i.grams, ...itemNumbers(i), item_id: null, notes: `${i.gramsGuess ? 'grams guessed' : ''}${i.at ? ` | at ${i.at.join(' ')}` : ''}` }))} picked={picked} onPick={setPicked} top={16} bottom={90} />}
      <div className="page-body">
        {photos.length > 1 && <Pictures photos={photos} shown={shown} onShow={setShown} />}
        <div className={photo ? undefined : 'page-top'}>
          <h1 className="header-title">{title}</h1>
          <p className="muted">{mealLine(plateTotals(items))}</p>
        </div>
        <ul className="list">
          {items.map((i) => (
            <li key={i.key}>
              <button className="list-row" onClick={() => setPicked(i.key)}>
                <b className="list-main">{shortName(i.name)}</b>
                <span>{about(i)}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="line">
          <button className="link-btn" onClick={() => setFinding('new')}>
            Add a food
          </button>
        </div>
        <label className="share">
          <span className="line">
            <b>I ate</b>
            <span>{share === 100 ? 'all of it' : `${share} percent`}</span>
          </span>
          <input type="range" className="slide" min={10} max={100} step={5} value={share} aria-valuetext={`${share} percent`} onChange={(e) => eat(Number(e.target.value))} style={{ '--at': `${((share - 10) / 90) * 100}%` } as React.CSSProperties} />
        </label>
        {onDelete && <HoldButton onDone={onDelete}>Delete</HoldButton>}
        {failed && <p role="alert">Not saved. Check your connection and tap again.</p>}
      </div>
      <div className="page-foot">
        <button className="btn btn-tall" disabled={!!saving || !items.length} onClick={() => void save()}>
          <SaveLabel saving={saving}>{!items.length ? 'Add a food first' : draft ? `Log this ${name}` : changed ? 'Save' : guess ? 'OK, that is right' : 'Done'}</SaveLabel>
        </button>
      </div>
      {items.filter((i) => i.key === picked && !finding).map((i) => (
        <div key={i.key} className="sheet-backdrop see-through" onClick={() => setPicked(null)}>
          <section className="sheet" role="dialog" aria-label={shortName(i.name)} onClick={(e) => e.stopPropagation()}>
            <span className="sheet-grip" />
            <div className="line fix-top">
              <h2 className="card-title">{shortName(i.name)}</h2>
              <span className="muted">{fmt(itemNumbers(i).kcal)} kcal</span>
            </div>
            <GramsSlide key={i.name} grams={i.grams} name={shortName(i.name)} onChange={(grams) => update(i.key, { grams, gramsGuess: false })} />
            <div className="line fix-top">
              <button className="link-btn" onClick={() => setFinding(i.key)}>
                It was something else
              </button>
              <button className="link-btn" onClick={() => (setPicked(null), (whole.current = null), setItems((l) => l.filter((x) => x.key !== i.key)))}>
                Remove
              </button>
            </div>
            <button className="btn sheet-btn" onClick={() => setPicked(null)}>
              Done
            </button>
          </section>
        </div>
      ))}
      {finding && (
        <div className="page" role="dialog" aria-modal="true" aria-label="Find a food">
          <div className="page-body page-top">
            <div className="header">
              <h1 className="header-title">What was it?</h1>
              <button className="icon-btn" data-back aria-label="Close" onClick={() => setFinding(null)}>
                <CloseIcon />
              </button>
            </div>
            <div className="field">
              <input type="search" autoFocus aria-label="Food" placeholder="Tofu, rice, skyr" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <SayIt onWords={setQuery} />
            <ul className="list">
              {hits.map((f) => (
                <li key={f.name + (f.barcode ?? '')}>
                  <button className="list-row" onClick={() => choose(f)}>
                    <b className="list-main">{f.name}</b>
                    <span className="muted">{fmt(f.kcal)} kcal in 100 g</span>
                  </button>
                </li>
              ))}
            </ul>
            {query.trim().length > 1 && <NotListed key={query.trim()} name={query.trim()} found={hits.length > 0} onUse={choose} />}
          </div>
        </div>
      )}
    </div>
  )
}

// Type first, say it second. Nothing shows on a phone that cannot listen.
function SayIt({ onWords }: { onWords: (text: string) => void }) {
  const [on, setOn] = useState(false)
  const w = window as unknown as Record<string, (new () => { lang: string; interimResults: boolean; start: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void }) | undefined>
  const Listen = w.SpeechRecognition ?? w.webkitSpeechRecognition
  if (!Listen) return null
  return (
    <button
      className="link-btn say-it"
      disabled={on}
      onClick={() => {
        const l = new Listen()
        l.lang = 'en-US'
        l.interimResults = true
        l.onresult = (e) => onWords(Array.from(e.results, (x) => x[0].transcript).join(' '))
        l.onend = () => setOn(false)
        l.start()
        setOn(true)
      }}
    >
      <MicIcon />
      {on ? 'Listening' : 'Or say it'}
    </button>
  )
}

// Pull the ruler for the weight, tap the number to type it, less and more for the last few grams.
function GramsSlide({ grams, name, onChange }: { grams: number; name: string; onChange: (g: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  const set = (g: number) => onChange(Math.max(1, Math.min(3000, Math.round(g))))
  return (
    <>
      <div className="grams-line">
        <button className="icon-btn" aria-label={`5 grams less ${name}`} onClick={() => set(grams - 5)}>
          <MinusIcon />
        </button>
        <label className="number">
          <input
            inputMode="numeric"
            aria-label={`Grams of ${name}`}
            style={{ width: `${Math.max(2, (text ?? String(grams)).length)}ch` }}
            value={text ?? String(grams)}
            onFocus={(e) => {
              setText(String(grams))
              e.currentTarget.select()
            }}
            onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 4))}
            onBlur={() => {
              if (Number(text) > 0) set(Number(text))
              setText(null)
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          g
        </label>
        <button className="icon-btn" aria-label={`5 grams more ${name}`} onClick={() => set(grams + 5)}>
          <PlusIcon />
        </button>
      </div>
      <Ruler value={grams} onChange={set} />
    </>
  )
}

// ---------- Photos his Mac found: swipe right for yes, left for no ----------

type CheckProps = {
  snaps: (Snap & { rows: DraftRow[] })[]
  today: string
  onAnswer: (snap: Snap, yes: boolean) => Promise<boolean>
  onChange: (snap: Snap) => void
  onClose: () => void
}

export function CheckMeals({ snaps, today, onAnswer, onChange, onClose }: CheckProps) {
  const [total] = useState(snaps.length)
  const [x, setX] = useState(0)
  const [busy, setBusy] = useState(false)
  const [went, setWent] = useState<'yes' | 'no' | null>(null)
  const [shown, setShown] = useState(0)
  const from = useRef<number | null>(null)
  const s = snaps[0]
  if (!s) return null
  const photos = [s.photo, ...(s.more ?? [])].filter(Boolean)
  const items = s.rows.map(itemFromRow)
  const meal = mealName(s.time)
  const day = s.date === today ? '' : s.date === addDays(today, -1) ? ' yesterday' : `, ${dayName(s.date)}`

  async function answer(yes: boolean) {
    if (busy) return
    setBusy(true)
    setWent(yes ? 'yes' : 'no')
    setX(yes ? 0 : -500)
    await onAnswer(s, yes)
    setX(0)
    setShown(0)
    setWent(null)
    setBusy(false)
  }
  const drop = () => {
    if (from.current === null) return
    from.current = null
    if (Math.abs(x) > 90) void answer(x > 0)
    else setX(0)
  }
  const drag = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (busy) return
      from.current = e.clientX
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent) => from.current !== null && setX(e.clientX - from.current),
    onPointerUp: drop,
    onPointerCancel: () => {
      from.current = null
      setX(0)
    },
  }
  return (
    <div className="page check" role="dialog" aria-modal="true" aria-label="Meals to check">
      <button className="icon-btn check-close" data-back aria-label="Close" autoFocus onClick={onClose}>
        <CloseIcon />
      </button>
      <h1 className="header-title">{askLine(s.id, meal.toLowerCase())}</h1>
      <p className="muted">
        {total - snaps.length + 1} of {total}
      </p>
      <div className="deck">
        {snaps.length > 1 && <div className="deck-next" />}
        <article key={s.id} className={from.current === null ? 'deck-card settle' : 'deck-card'} style={{ transform: went === 'yes' ? 'translateY(-46vh) scale(0.08)' : `translateX(${x}px) rotate(${x / 24}deg)` }} {...drag}>
          {photos[0] && <img src={photos[shown] ?? photos[0]} alt="The meal your Mac found" draggable={false} />}
          {photos.length > 1 && <Pictures photos={photos} shown={shown} onShow={setShown} />}
          <div className="deck-text">
            <div className="line">
              <h2 className="card-title">
                {meal}
                {day}, {s.time}
              </h2>
              <b>{fmt(plateTotals(items).kcal)} kcal</b>
            </div>
            <ul>
              {items.slice(0, 4).map((i) => (
                <li key={i.key} className="line">
                  <span>{shortName(i.name)}</span>
                  <span>{about(i)}</span>
                </li>
              ))}
              {items.length > 4 && <li>and {items.length - 4} more</li>}
            </ul>
          </div>
        </article>
      </div>
      <div className="deck-buttons">
        <button className="btn btn-out" disabled={busy} onClick={() => void answer(false)}>
          No
        </button>
        <button className="link-btn" disabled={busy} onClick={() => onChange(s)}>
          Change
        </button>
        <button className="btn" disabled={busy} onClick={() => void answer(true)}>
          <CheckIcon />
          Yes
        </button>
      </div>
    </div>
  )
}

const noon = (date: string) => new Date(`${date}T12:00:00`)
export const dayName = (date: string) => noon(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric' })
