import { useEffect, useMemo, useRef, useState } from 'react'
import '../styles/capture.css'
import { FileInput } from './FileInput'
import { NotListed } from './NewFood'
import { SaveLabel, tickTime, type Saving } from './Moves'
import { localDate, localTime, fmt, gramsLabel, habits, SLOTS, slotOf, type FoodLog, type Usual } from '../lib/day'
import {
  findBarcode,
  foodsFromHistory,
  itemFromEstimate,
  itemFromFood,
  itemFromRow,
  itemFromSaid,
  itemNumbers,
  parseSpoken,
  retype,
  addRead,
  byHand,
  plateTotals,
  search,
  type Food,
  type PlateItem,
} from '../lib/plate'
import { askAi, estimate, loadLibrary, lookupBarcodeLive, preparePhoto, whyNot, type Photo, type SaveMeal, type Snap } from '../lib/capture'
import { BarcodeIcon, CameraIcon, CloseIcon, MicIcon, SearchIcon, TypeIcon } from './Icons'

export type CaptureMode = 'photo' | 'voice' | 'scan' | 'search' | 'plate'

type Props = {
  mode: CaptureMode
  snap?: Snap // a photo meal he is correcting: keeps its own time
  backdrop?: string // his newest meal photo, behind Take a photo
  onSnap: (file: File) => void // a photo on its own: send it and close
  history: FoodLog[]
  usual: Usual[]
  onUsual: (u: Usual) => void
  onClose: () => void
  onLogged: (rows: FoodLog[]) => void
  saveRows: SaveMeal
}

// Web Speech API (Safari ships it as webkitSpeechRecognition).
type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
  start: () => void
  stop: () => void
}
type RecognitionCtor = new () => Recognition
const SpeechCtor: RecognitionCtor | undefined =
  (window as unknown as { SpeechRecognition?: RecognitionCtor }).SpeechRecognition ??
  (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition

const WHEN = [
  { id: 'now', label: 'Now' },
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
] as const
type When = (typeof WHEN)[number]['id']

function Tags({ i }: { i: PlateItem }) {
  const tags: string[] = []
  if (i.unmatched) tags.push('Pick a food')
  else {
    if (i.source === 'said' && !i.gramsGuess) tags.push('Said')
    if (i.source === 'photo') tags.push('Estimated weight')
    if (i.source === 'barcode') tags.push('Barcode')
    if (i.gramsGuess && i.source !== 'photo') tags.push('Estimated weight')
    if (i.nutritionGuess) tags.push('Estimated calories')
  }
  return (
    <span className="tags">
      {tags.map((t) => (
        <span key={t} className={t === 'Said' || t === 'Barcode' ? 'tag tag-sure' : 'tag'}>
          {t}
        </span>
      ))}
    </span>
  )
}

// Shows the grams; a tap makes it a number to type.
function Grams({ value, onChange }: { value: number; onChange: (g: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  if (text === null)
    return (
      <button className="grams" aria-label={`${gramsLabel(value)}. Change`} onClick={() => setText(String(value))}>
        {gramsLabel(value)}
      </button>
    )
  return (
    <input
      className="grams"
      inputMode="decimal"
      aria-label="Grams"
      autoFocus
      onFocus={(e) => e.target.select()}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const g = parseFloat(text.replace(',', '.'))
        if (g > 0) onChange(Math.round(g))
        setText(null)
      }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

export function Capture({ mode, snap, backdrop, onSnap, history, usual, onUsual, onClose, onLogged, saveRows }: Props) {
  const [library, setLibrary] = useState<Food[]>([])
  const mine = useMemo(() => foodsFromHistory(history), [history])
  const foods = useMemo(() => [...mine, ...library], [mine, library])

  const [items, setItems] = useState<PlateItem[]>(() => (snap?.rows ?? []).map(itemFromRow))
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [transcript, setTranscript] = useState('')
  const [heard, setHeard] = useState('')
  const [listening, setListening] = useState(false)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [replacing, setReplacing] = useState<string | null>(null)
  const [scanning, setScanning] = useState(mode === 'scan')
  const [when, setWhen] = useState<When>('now')
  const [saving, setSaving] = useState<Saving>(false)
  const [typing, setTyping] = useState(mode === 'voice' && !SpeechCtor)

  const fileRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const recRef = useRef<Recognition | null>(null)
  const heardRef = useRef('')
  const drafted = useRef('') // the text the plate was made from
  const now = useRef(items) // the newest plate, for work that waited on something
  now.current = items
  const gone = useRef<string[]>([]) // said foods he took off, or that the photo calls something else
  const asked = useRef(new Set<string>()) // foods his Mac is looking up

  useEffect(() => {
    let live = true
    void loadLibrary().then((l) => live && setLibrary(l))
    return () => {
      live = false
    }
  }, [])

  // Open straight into what he tapped. (A photo arrives already taken: iOS only opens
  // the camera from inside a tap.)
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    const devSaid = import.meta.env.DEV ? new URLSearchParams(location.search).get('said') : null
    if (devSaid) {
      setTranscript(devSaid)
      void draft(devSaid, null)
    }
    if (mode === 'search') searchRef.current?.focus()
  }, [mode]) // eslint-disable-line

  useEffect(() => {
    if (!photo) return
    return () => URL.revokeObjectURL(photo.preview)
  }, [photo])

  const update = (key: string, patch: Partial<PlateItem>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)))
  function remove({ key, said }: PlateItem) {
    setStatus((s) => (s.includes('Still on your plate') ? '' : s))
    if (said) gone.current.push(said)
    setItems((list) => list.filter((i) => i.key !== key))
  }

  // Said foods go on the plate at once from his library; his Mac is asked only when there is a
  // photo (it reads the whole meal) or a food in no list (it estimates that one food).
  async function draft(nextTranscript: string, nextPhoto: Photo | null) {
    drafted.current = nextTranscript
    const all = [...mine, ...(await loadLibrary())]
    const { items: plate, gone: still, back } = retype(now.current, gone.current, parseSpoken(nextTranscript).map((s) => itemFromSaid(all, s)))
    gone.current = still
    setItems(plate)
    const note = back.length ? `Still on your plate: ${back.map((i) => i.name).join(', ')}. Not eaten? Take it off.` : ''
    if (!nextPhoto) return lookUp(plate.filter((i) => i.unmatched && !asked.current.has(i.key)), note)
    setBusy(true)
    setStatus('Reading your photo')
    const res = await askAi(all, nextPhoto, nextTranscript, plate.filter(byHand).map((i) => `${i.name} ${i.grams} g`))
    setBusy(false)
    if ('error' in res) {
      return setStatus(`${whyNot(res.error)} ${note || 'Say or type the foods and grams.'}`)
    }
    if (!res.items.length) return setStatus('No food found. Say or type it.')
    const { items: next, left } = addRead(now.current, res.items)
    setStatus(left.length ? `The photo took the place of ${left.map((i) => i.name).join(', ')}. Missing? Search it below.` : '')
    gone.current.push(...left.flatMap((i) => i.said ?? []))
    setItems(next)
  }

  // One after the other: his Mac reads one at a time. What he fixed or removed meanwhile stays.
  async function lookUp(unknown: PlateItem[], note: string) {
    if (!unknown.length) return asked.current.size ? undefined : setStatus(note)
    for (const u of unknown) asked.current.add(u.key)
    setBusy(true)
    setStatus('Looking up foods')
    let error = ''
    for (const u of unknown) {
      const f = await estimate(u.name)
      asked.current.delete(u.key)
      if ('error' in f) {
        error = f.error
        continue
      }
      setItems((list) => list.map((i) => (i.key === u.key && i.unmatched ? itemFromEstimate(i, f) : i)))
    }
    if (asked.current.size) return // a later one is still at it
    setBusy(false)
    setStatus(error ? 'Could not look up every food. Tap its name to fill it in.' : note)
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return
    setStatus('Getting the photo ready')
    try {
      const p = await preparePhoto(file)
      setPhoto(p)
      await draft(transcript, p)
    } catch {
      setStatus('Could not open that photo.')
    }
  }

  function startTalk() {
    if (!SpeechCtor) {
      setTyping(true)
      setStatus('Tap the mic on your keyboard and say the foods and grams.')
      return
    }
    try {
      const rec = new SpeechCtor()
      rec.lang = 'en-US'
      rec.continuous = true
      rec.interimResults = true
      let finalText = ''
      rec.onresult = (e) => {
        let interim = ''
        finalText = ''
        for (let i = 0; i < e.results.length; i++) {
          const r = e.results[i]
          if (r.isFinal) finalText += r[0].transcript + ' '
          else interim += r[0].transcript
        }
        heardRef.current = (finalText + interim).trim()
        setHeard(heardRef.current)
      }
      rec.onerror = () => setStatus('The mic stopped. Type or try again.')
      rec.onend = () => {
        setListening(false)
        recRef.current = null
        const said = heardRef.current.trim()
        heardRef.current = ''
        setHeard('')
        if (said) {
          const next = (transcript ? transcript + ', ' : '') + said
          setTranscript(next)
          void draft(next, photo)
        }
      }
      rec.start()
      recRef.current = rec
      setListening(true)
      setStatus('')
    } catch {
      setTyping(true)
    }
  }

  const stopTalk = () => recRef.current?.stop()

  async function onCode(code: string) {
    setScanning(false)
    const clean = code.replace(/\D/g, '')
    if (!clean) return
    let food = findBarcode(foods, clean)
    if (!food) {
      setStatus('Looking up the barcode')
      food = await lookupBarcodeLive(clean)
    }
    if (!food) {
      setStatus(`Barcode ${clean} not found. Search for it instead.`)
      setQuery('')
      searchRef.current?.focus()
      return
    }
    setStatus('')
    setItems((list) => [...list, { ...itemFromFood(food!, food!.lastGrams ?? 100, 'barcode', !food!.lastGrams), barcode: clean }])
  }

  function pick(f: Food) {
    if (replacing) {
      update(replacing, {
        name: f.name,
        per100: { kcal: f.kcal, protein: f.protein, carb: f.carb, fat: f.fat },
        unmatched: false,
        nutritionGuess: !!f.guess,
        barcode: f.barcode || undefined,
        fixed: true,
      })
      setReplacing(null)
    } else {
      setItems((list) => [...list, itemFromFood(f, f.lastGrams ?? 100, 'search', !f.lastGrams || !!f.guess)])
    }
    setQuery('')
  }

  const results = useMemo(() => (query.trim().length >= 2 ? search(foods, query, 8) : []), [foods, query])
  const total = plateTotals(items)
  const blocked = items.some((i) => i.unmatched)

  function timeFor(w: When): string {
    if (w === 'now') return localTime()
    return habits(history, localDate()).find((h) => h.id === w)!.usual
  }

  async function log() {
    if (!items.length || blocked || saving) return
    setSaving('busy')
    try {
      const rows = await saveRows(items, snap?.date ?? localDate(), snap?.time ?? timeFor(when), photo)
      setSaving('done')
      await tickTime()
      onLogged(rows)
    } catch {
      setStatus('Not saved. Check your connection and tap Log again.')
      setSaving(false)
    }
  }

  const plate = items.length > 0 && (
      <section className="plate" aria-label="Your plate">
        {items.map((i) => {
          const n = itemNumbers(i)
          return (
            <div key={i.key} className="plate-row">
              <div className="plate-main">
                <button
                  className="plate-name"
                  onClick={() => {
                    setReplacing(i.key)
                    setQuery(i.name)
                    searchRef.current?.focus()
                  }}
                >
                  {i.name}
                </button>
                <Tags i={i} />
                <span className="food-sub">
                  {i.unmatched ? 'Tap the name to pick it' : `${fmt(n.kcal)} kcal, ${fmt(n.protein)} g protein`}
                </span>
              </div>
              <Grams value={i.grams} onChange={(g) => update(i.key, { grams: g, gramsGuess: false, fixed: true })} />
              <button className="plate-x" aria-label={`Remove ${i.name}`} onClick={() => remove(i)}>
                <CloseIcon />
              </button>
            </div>
          )
        })}
      </section>
    )

  return (
    <div className="capture" role="dialog" aria-label={snap ? 'What was it?' : 'Log a meal'} data-pull={items.length || transcript || photo || saving ? 'no' : undefined}>
      <div className="capture-scroll">
        {snap && (
          <div className="hero">
            {snap.photo ? <img src={snap.photo} alt="Your meal" className="hero-photo" /> : <div className="hero-photo" />}
            <button className="round-close" data-back aria-label="Close" onClick={() => saving || onClose()}>
              <CloseIcon />
            </button>
          </div>
        )}
        <header className="capture-head">
          <h1 className="header-title">{snap ? 'What was it?' : 'Log a meal'}</h1>
          {snap ? (
            items.length > 0 && <b className="plate-total">{fmt(total.kcal)} kcal</b>
          ) : (
            <button className="icon-btn" data-back aria-label="Close" onClick={() => saving || onClose()}>
              <CloseIcon />
            </button>
          )}
        </header>

        {!snap &&
          (photo || backdrop ? (
            <div className="shot">
              <img src={photo?.preview ?? backdrop} alt={photo ? 'Your meal' : ''} />
              <button className="btn" onClick={() => fileRef.current?.click()}>
                <CameraIcon />
                {photo ? 'New photo' : 'Take a photo'}
              </button>
            </div>
          ) : (
            <button className="btn btn-tall" onClick={() => fileRef.current?.click()}>
              <CameraIcon />
              Take a photo
            </button>
          ))}

        {snap && plate}

        <div className="capture-ways">
          <button
            data-pull="no"
            className={listening ? 'btn btn-out capture-talk on' : 'btn btn-out capture-talk'}
            onPointerDown={(e) => {
              e.preventDefault()
              startTalk()
            }}
            onPointerUp={stopTalk}
            onPointerLeave={() => listening && stopTalk()}
            onContextMenu={(e) => e.preventDefault()}
          >
            <MicIcon />
            <span aria-label={listening ? undefined : 'Hold to talk'}>{listening ? 'Listening' : 'Talk'}</span>
          </button>
          <button className="btn btn-out" onClick={() => setTyping(true)}>
            <TypeIcon />
            Type
          </button>
          <button className="btn btn-out" onClick={() => setScanning(true)}>
            <BarcodeIcon />
            Scan
          </button>
        </div>
        <FileInput ref={fileRef} camera onFiles={([file]) => (!items.length && !transcript ? onSnap(file) : void onPhoto(file))} />

        {(listening || heard) && <p className="heard">{heard || 'Say the foods and the grams'}</p>}

        {(typing || transcript) && <label className="said-box">
          <span className="section-label">What you ate</span>
          <textarea
            autoFocus={typing}
            rows={2}
            placeholder="200 g chicken breast, 250 g rice, 1 tbsp oil"
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            onBlur={() => transcript.trim() && transcript !== drafted.current && void draft(transcript, photo)}
          />
        </label>}

        {status && (
          <p className={busy ? 'capture-status busy' : 'capture-status'} role="status">
            {status}
          </p>
        )}

        <div className="search-box">
          <SearchIcon />
          <input
            ref={searchRef}
            type="search"
            placeholder={replacing ? 'Pick the right food' : 'Search foods'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {results.length > 0 && (
          <ul className="results">
            {results.map((f, n) => (
              <li key={f.name + n}>
                <button onClick={() => pick(f)}>
                  <span className="food-name">{f.name}</span>
                  <span className="food-sub">
                    {fmt(f.kcal)} kcal · {fmt(f.protein)} g protein per 100 g{f.mine ? ' · yours' : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {query.trim().length > 1 && <NotListed key={query.trim()} name={query.trim()} found={results.length > 0} onUse={pick} />}

        {!snap && plate}

        {!snap && items.length === 0 && !busy && usual.length > 0 && (
          <section aria-label="Usual foods">
            <h2 className="card-title">Your usual foods</h2>
            <ul className="list">
              {usual.map((u) => (
                <li key={u.key} className="list-row">
                  <span className="list-main">
                    <b>{u.name.split(',')[0]}</b>
                    <small>
                      {gramsLabel(u.grams)}, {fmt(u.template.kcal)} kcal
                    </small>
                  </span>
                  <button className="btn btn-out" onClick={() => onUsual(u)} aria-label={`Log ${u.name}, ${gramsLabel(u.grams)}`}>
                    Log
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {(snap || items.length > 0) && <footer className="capture-foot">
        {!snap && (
          <div className="when" role="group" aria-label="When">
            {WHEN.map((w) => (
              <button key={w.id} className={when === w.id ? 'when-chip on' : 'when-chip'} onClick={() => setWhen(w.id)}>
                {w.label}
              </button>
            ))}
          </div>
        )}
        <button className="btn btn-tall" disabled={!items.length || blocked || !!saving || busy} onClick={log}>
          <SaveLabel saving={saving}>
            {!items.length
              ? 'Add a food first'
              : blocked
                ? 'Pick the food first'
                : snap
                  ? `Log this ${SLOTS.find((x) => x.id === slotOf(snap.time))!.label.toLowerCase()}`
                  : `Log ${items.length} ${items.length === 1 ? 'food' : 'foods'}, ${fmt(total.kcal)} kcal`}
          </SaveLabel>
        </button>
      </footer>}

      {scanning && <Scanner onCode={onCode} onClose={() => setScanning(false)} />}
    </div>
  )
}

// ---------- Barcode scanner ----------

function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const [found, setFound] = useState(false)
  const done = useRef(false)
  const onCodeRef = useRef(onCode)
  onCodeRef.current = onCode

  useEffect(() => {
    let scanner: { stop: () => Promise<void>; isScanning: boolean } | null = null
    let cancelled = false
    void (async () => {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats: F } = await import('html5-qrcode')
        if (cancelled) return
        const s = new Html5Qrcode('scan-view', {
          verbose: false,
          formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E],
          experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        })
        scanner = s
        await s.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 260, height: 130 } },
          (text) => {
            if (done.current) return
            done.current = true
            setFound(true)
            setTimeout(() => !cancelled && onCodeRef.current(text), 380) // the frame closes first
          },
          () => {},
        )
      } catch {
        setError('The camera did not open. Type the numbers under the barcode.')
      }
    })()
    return () => {
      cancelled = true
      if (scanner?.isScanning) void scanner.stop().catch(() => {})
    }
  }, [])

  return (
    <div className="scanner" role="dialog" aria-label="Scan a barcode">
      <div className="scanner-top">
        <span>Point at the barcode</span>
        <button className="icon-btn light" data-back aria-label="Close scanner" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="scan-box">
        <div id="scan-view" className="scan-view" />
        {!error && <span className={found ? 'scan-frame is-found' : 'scan-frame'} />}
      </div>
      {error && <p className="scanner-error">{error}</p>}
      <form
        className="scanner-type"
        onSubmit={(e) => {
          e.preventDefault()
          if (typed.trim()) onCode(typed)
        }}
      >
        <input inputMode="numeric" placeholder="Or type the numbers" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button className="btn" type="submit">
          Add
        </button>
      </form>
    </div>
  )
}
