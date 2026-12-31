import { useEffect, useMemo, useState } from 'react'
import type { KeptPhoto } from '../lib/capture'
import { addDays, fmt, totals, type FoodLog } from '../lib/day'
import { ChevronRightIcon } from './Icons'
import { shortName } from './Meal'
import { Count, MoodPic } from './Moves'

const picsOf = (photos: KeptPhoto[], history: FoodLog[], from: string) => {
  const ids = new Set(history.filter((l) => l.date >= from).map((l) => l.id))
  return photos.filter((p) => p.logs.some((id) => ids.has(id))).map((p) => p.photo)
}

// His week, every Sunday: the photos and three numbers.
export function WeekPage({ today, history, photos, workoutDays, onClose }: { today: string; history: FoodLog[]; photos: KeptPhoto[]; workoutDays: string[]; onClose: () => void }) {
  const from = addDays(today, -6)
  const rows = history.filter((l) => l.date >= from && l.date <= today)
  const days = new Set(rows.map((l) => l.date)).size || 1
  const sum = totals(rows)
  const numbers: [number, string][] = [
    [Math.round(sum.kcal / days), 'kcal a day'],
    [Math.round(sum.protein / days), 'g protein a day'],
    [new Set(workoutDays.filter((d) => d >= from && d <= today)).size, 'days trained'],
  ]
  const pics = picsOf(photos, history, from).slice(0, 12)
  return (
    <div className="page" role="dialog" aria-modal="true" aria-label="Your week">
      <div className="page-body page-top">
        <button className="icon-btn" data-back aria-label="Back" autoFocus onClick={onClose}>
          <ChevronRightIcon className="flip" />
        </button>
        <h1 className="header-title">Your week</h1>
        <ul className="three">
          {numbers.map(([n, words]) => (
            <li key={words}>
              <b className="number">
                <Count value={n} from={0} />
              </b>
              <span className="muted">{words}</span>
            </li>
          ))}
        </ul>
        {pics.length ? (
          <div className="album">
            {pics.map((p, i) => (
              <img key={i} src={p} alt="" style={{ '--i': i } as React.CSSProperties} />
            ))}
          </div>
        ) : (
          <div className="streak-top">
            <MoodPic mood="annoyed" size={190} />
            <p className="muted">No photos this week. I had to imagine all of it.</p>
          </div>
        )}
      </div>
    </div>
  )
}

const SLIDE_MS = 4200

// Tap through full pages. With `auto` they also move on by themselves.
function Slides({ label, auto, slides, last, onClose }: { label: string; auto?: boolean; slides: React.ReactNode[]; last: string; onClose: () => void }) {
  const [at, setAt] = useState(0)
  const end = at === slides.length - 1
  useEffect(() => {
    if (!auto || end) return
    const t = window.setTimeout(() => setAt(at + 1), SLIDE_MS)
    return () => window.clearTimeout(t)
  }, [auto, at, end])
  return (
    <div className="page slides" role="dialog" aria-modal="true" aria-label={label}>
      <div className="slide-dots" aria-label={`${at + 1} of ${slides.length}`}>
        {slides.map((_, i) => (
          <i key={i} className={i < at ? 'was' : i === at ? (auto && !end ? 'now runs' : 'now') : undefined} />
        ))}
      </div>
      <div key={at} className="slide-in" aria-live="polite">
        {slides[at]}
      </div>
      <button className="btn btn-tall" autoFocus onClick={() => (end ? onClose() : setAt(at + 1))}>
        {end ? last : 'Next'}
      </button>
      {!end && (
        <button className="link-btn" data-back onClick={onClose}>
          Skip
        </button>
      )}
    </div>
  )
}

// The very first time: three short pictures.
export function FirstOpen({ onClose }: { onClose: () => void }) {
  return (
    <Slides
      label="Welcome"
      last="Start"
      onClose={onClose}
      slides={[
        <>
          <MoodPic mood="happy" size={250} />
          <h1 className="header-title">Take a photo of your food</h1>
        </>,
        <>
          <span className="first-plate" aria-hidden="true">
            <b className="food-label">Rice, 250 g</b>
            <b className="food-label">Chicken, 200 g</b>
          </span>
          <h1 className="header-title">I tell you what is on it</h1>
        </>,
        <>
          <MoodPic mood="gold" size={250} />
          <h1 className="header-title">Do it every day and I stay this happy</h1>
        </>,
      ]}
    />
  )
}

type YearProps = { today: string; history: FoodLog[]; photos: KeptPhoto[]; workoutDays: string[]; best: number; load: (from: string, to: string) => Promise<{ logs: FoodLog[]; photos: KeptPhoto[] }>; onClose: () => void }

// His year in food, on 31 December: a story that moves by itself, his photos behind it.
export function YearStory({ today, history, photos, workoutDays, best, load, onClose }: YearProps) {
  const year = today.slice(5) < '01-08' ? String(Number(today.slice(0, 4)) - 1) : today.slice(0, 4)
  const [got, setGot] = useState<{ logs: FoodLog[]; photos: KeptPhoto[] } | null>(null)
  useEffect(() => {
    // Month by month: Supabase gives 1,000 rows a time.
    const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
    void Promise.all(months.map((m) => load(`${m}-01`, addDays(`${addDays(`${m}-28`, 4).slice(0, 7)}-01`, -1))))
      .then((r) => ({ logs: r.flatMap((x) => x.logs), photos: r.flatMap((x) => x.photos) }))
      .catch(() => ({ logs: [], photos: [] }))
      .then((r) => setGot(r.logs.length ? r : { logs: history.filter((l) => l.date.startsWith(year)), photos }))
  }, []) // eslint-disable-line
  const pics = useMemo(() => {
    const all = got ? picsOf(got.photos, got.logs, `${year}-01-01`) : []
    return all.filter((_, i) => i % Math.ceil(all.length / 5) === 0) // five, spread over the year
  }, [got, year])
  if (!got) return <div className="page slides" role="status" aria-label="Loading your year" />
  const y = yearOf(got.logs)
  const trained = new Set(workoutDays.filter((d) => d.startsWith(year))).size
  const slide = (i: number, big: React.ReactNode, words: string) => (
    <>
      {pics.length > 0 && <img className="story-photo" src={pics[i % pics.length]} alt="" />}
      <p className="big-number">{big}</p>
      <p className="card-title">{words}</p>
    </>
  )
  return (
    <Slides
      label={`Your ${year} in food`}
      auto
      last="Happy New Year"
      onClose={onClose}
      slides={[
        slide(0, year, 'Your year in food'),
        slide(1, <Count value={y.meals} from={0} />, 'meals logged'),
        ...(y.top ? [slide(2, <Count value={y.top.times} from={0} />, `times ${shortName(y.top.name)}. We need to talk.`)] : []),
        slide(3, <Count value={trained} from={0} />, 'days trained'),
        slide(4, <Count value={best} from={0} />, 'days in a row, your best'),
        <>
          <MoodPic mood="gold" size={260} />
          <p className="header-title">Thank you for feeding me</p>
          <p className="muted">{fmt(y.kcal)} kcal together.</p>
        </>,
      ]}
    />
  )
}

export function yearOf(logs: FoodLog[]) {
  const times = new Map<string, { name: string; times: number }>()
  for (const l of logs) {
    const k = l.name.toLowerCase().trim()
    times.set(k, { name: l.name, times: (times.get(k)?.times ?? 0) + 1 })
  }
  return {
    meals: new Set(logs.map((l) => `${l.date} ${l.time}`)).size,
    kcal: logs.reduce((n, l) => n + l.kcal, 0),
    top: [...times.values()].sort((a, b) => b.times - a.times)[0],
  }
}
