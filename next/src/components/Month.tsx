import { useEffect, useMemo, useState } from 'react'
import { addDays, fmt, meals, totals, type FoodLog } from '../lib/day'
import { HISTORY_DAYS } from '../lib/food'
import type { KeptPhoto } from '../lib/capture'
import { dayName, mealLine } from './Meal'
import { Hold, MoodPic } from './Moves'
import { headline } from '../lib/words'
import { BowlIcon, ChevronRightIcon } from './Icons'

type Props = {
  today: string
  history: FoodLog[] // the last weeks, always up to date
  kcalTarget: number
  from: string // no month before this day's
  load: (from: string, to: string) => Promise<{ logs: FoodLog[]; photos: KeptPhoto[] }>
  onMeal: (logs: FoodLog[], photo?: KeptPhoto) => void
  onHold: (logs: FoodLog[], photo?: KeptPhoto) => void
  onClose: () => void
}

const pad = (n: number) => String(n).padStart(2, '0')
const move = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1, 12)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}

// Any day of any month: a dot under each day he logged, tap one to see its meals.
export function Month({ today, history, kcalTarget, from, load, onMeal, onHold, onClose }: Props) {
  const [ym, setYm] = useState(today.slice(0, 7))
  const [day, setDay] = useState<string | null>(null)
  const [got, setGot] = useState<{ ym: string; logs: FoodLog[]; photos: KeptPhoto[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [y, m] = ym.split('-').map(Number)
  const last = new Date(y, m, 0, 12).getDate()
  const blank = (new Date(y, m - 1, 1, 12).getDay() + 6) % 7

  useEffect(() => {
    let live = true
    setFailed(false)
    load(`${ym}-01`, `${ym}-${pad(last)}`).then((r) => live && setGot({ ym, ...r }), () => live && setFailed(true))
    return () => {
      live = false
    }
  }, [ym, last, load])

  const logs = useMemo(() => {
    const recent = addDays(today, -HISTORY_DAYS)
    return [...(got?.ym === ym ? got.logs.filter((l) => l.date < recent) : []), ...history.filter((l) => l.date >= recent && l.date.startsWith(ym))]
  }, [got, history, today, ym])
  const kcal = new Map<string, number>()
  for (const l of logs) kcal.set(l.date, (kcal.get(l.date) ?? 0) + l.kcal)
  const most = kcalTarget || Math.max(1, ...kcal.values())

  const go = (n: number) => {
    setYm(move(ym, n))
  }
  const title = new Date(y, m - 1, 1, 12).toLocaleDateString('en-GB', { month: 'long', ...(ym.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) })

  return (
    <>
      <div>
        <button className="icon-btn" data-back aria-label="Back to today" onClick={onClose}>
          <ChevronRightIcon className="flip" />
        </button>
        <header className="header">
          <h1 className="header-title" aria-live="polite">{title}</h1>
          <div className="row">
            <button className="icon-btn" aria-label="Month before" disabled={ym <= from.slice(0, 7)} onClick={() => go(-1)}>
              <ChevronRightIcon className="flip" />
            </button>
            <button className="icon-btn" aria-label="Month after" disabled={ym >= today.slice(0, 7)} onClick={() => go(1)}>
              <ChevronRightIcon />
            </button>
          </div>
        </header>
      </div>
      <section className="month" aria-label={title}>
        {'MTWTFSS'.split('').map((d, i) => (
          <b key={i} aria-hidden="true">
            {d}
          </b>
        ))}
        {Array.from({ length: last }, (_, i) => {
          const date = `${ym}-${pad(i + 1)}`
          return (
            <button key={date} className={(kcal.get(date) ?? 0) > most * 0.55 ? 'full' : undefined} style={{ ...(i ? {} : { gridColumnStart: blank + 1 }), '--full': `${Math.min(100, ((kcal.get(date) ?? 0) / most) * 100)}%` } as React.CSSProperties} disabled={date > today} aria-current={date === today ? 'date' : undefined} aria-label={`${dayName(date)}${kcal.has(date) ? `, ${fmt(kcal.get(date)!)} kcal` : ''}`} onClick={() => setDay(date)}>
              {i + 1}
            </button>
          )
        })}
      </section>
      <p className="small muted">{failed ? 'Could not load this month. Check your connection.' : got?.ym === ym ? 'The stronger the color, the more you ate.' : 'Loading'}</p>
      {got?.ym === ym && !logs.length && (
        <div className="empty-day">
          <MoodPic mood="off" size={150} />
          <h2 className="card-title">{headline('empty', ym)}</h2>
        </div>
      )}
      {day && <DaySheet day={day} today={today} logs={logs.filter((l) => l.date === day)} photos={got?.photos ?? []} kcalTarget={kcalTarget} onMeal={(l, p) => (setDay(null), onMeal(l, p))} onHold={(l, p) => (setDay(null), onHold(l, p))} onClose={() => setDay(null)} />}
    </>
  )
}

// One day, as a small page from below.
export function DaySheet({ day, today, logs, photos, kcalTarget, onMeal, onHold, onClose }: { day: string; today: string; logs: FoodLog[]; photos: KeptPhoto[]; kcalTarget: number; onMeal: Props['onMeal']; onHold: Props['onMeal']; onClose: () => void }) {
  const sum = totals(logs)
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section className="sheet day-sheet" role="dialog" aria-modal="true" aria-label={dayName(day)} onClick={(e) => e.stopPropagation()}>
        <span className="sheet-grip" />
        <h2 className="sheet-title">{day === today ? 'Today' : dayName(day)}</h2>
        <p className="sheet-sub">
          {logs.length ? `${fmt(sum.kcal)}${kcalTarget ? ` of ${fmt(kcalTarget)}` : ''} kcal${day === today ? ' so far' : ''}, ${fmt(sum.protein)} g protein` : headline('empty', day)}
        </p>
        <MealList logs={logs} photos={photos} onMeal={onMeal} onHold={onHold} />
        <button className="btn sheet-btn" data-back autoFocus onClick={onClose}>
          Done
        </button>
      </section>
    </div>
  )
}

// His meals of one day, newest first, each with its photo.
export function MealList({ logs, photos, onMeal, onHold }: { logs: FoodLog[]; photos: KeptPhoto[]; onMeal: Props['onMeal']; onHold: Props['onMeal'] }) {
  return (
    <ul className="list">
      {meals(logs).reverse().map((m) => {
        const pic = photos.find((p) => m.logs.some((l) => p.logs.includes(l.id)))
        return (
          <Hold as="li" key={m.id} onHold={() => onHold(m.logs, pic)}>
            <button className="list-row meal" disabled={m.logs.some((l) => l.id.startsWith('temp-'))} onClick={() => onMeal(m.logs, pic)}>
              <span className="thumb">{pic ? <img src={pic.photo} alt="" /> : <BowlIcon />}</span>
              <span className="list-main">
                <b>
                  {m.label}, {m.time}
                </b>
                <small>{mealLine(m.totals)}</small>
              </span>
            </button>
          </Hold>
        )
      })}
    </ul>
  )
}
