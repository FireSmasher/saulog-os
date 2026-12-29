import { useEffect, useState, type ReactNode } from 'react'
import '../styles/rewards.css'
import type { KeptPhoto } from '../lib/capture'
import { addDays, type FoodLog, type WeekDot } from '../lib/day'
import { MOOD_LINES, pickLine, type Mood } from '../lib/mood'
import { nextBigDay, type Rewards } from '../lib/rewards'
import { shareStreak } from '../lib/share'
import { CheckIcon, ChevronRightIcon, FlameIcon, SnowIcon } from './Icons'
import { Count, moodArt, MoodPic } from './Moves'
import { Bar } from './Rewards'

export const flameClass = (r: Rewards) => (!r.todayCounts ? 'flame-off' : r.gold ? 'flame-gold' : 'flame-on')

// Every day of the year as one dot.
function Year({ today, dates, frozen }: { today: string; dates: Set<string>; frozen: Set<string> }) {
  const year = today.slice(0, 4)
  const days: string[] = []
  for (let d = `${year}-01-01`; d.startsWith(year); d = addDays(d, 1)) days.push(d)
  const done = days.filter((d) => dates.has(d)).length
  return (
    <section>
      <h2 className="card-title">{year}</h2>
      <p className="small muted">{done} {done === 1 ? 'day' : 'days'} counted</p>
      <svg className="year" viewBox="0 0 330 126" role="img" aria-label={`${done} days counted in ${year}`}>
        {days.map((d) => {
          const [, m, n] = d.split('-').map(Number)
          return <circle key={d} cx={14 + n * 10} cy={m * 10 - 2} r="3.6" className={d === today ? 'now' : dates.has(d) ? 'done' : frozen.has(d) ? 'ice' : undefined} />
        })}
        {'JFMAMJJASOND'.split('').map((l, i) => (
          <text key={i} x="2" y={(i + 1) * 10 + 1}>
            {l}
          </text>
        ))}
      </svg>
    </section>
  )
}

type Props = {
  rewards: Rewards
  mood: Mood
  today: string
  week: WeekDot[]
  dates: Set<string>
  history: FoodLog[]
  photos: KeptPhoto[]
  canRest: boolean
  onRest: () => void
  onDay: (date: string) => void
  onClose: () => void
  onToast: (text: string) => void
  settings?: ReactNode
}

// Behind the flame: the whole streak, and Settings at the end.
export function StreakPage({ rewards: r, mood, today, week, dates, history, photos, canRest, onRest, onDay, onClose, onToast, settings }: Props) {
  const goal = nextBigDay(r.streak)
  const left = goal - r.streak
  const proteinOf = (p: KeptPhoto) => history.reduce((n, l) => n + (p.logs.includes(l.id) ? l.protein : 0), 0)
  // His best plate: the one with the most protein.
  const best = [...photos].sort((a, b) => proteinOf(b) - proteinOf(a))[0]
  const photoOf = (date: string) => photos.find((p) => history.some((l) => l.date === date && p.logs.includes(l.id)))?.photo
  return (
    <div className="page streak-page" role="dialog" aria-modal="true" aria-label="Your streak">
      <div className="page-body page-top">
        <button className="icon-btn" data-back aria-label="Back" autoFocus onClick={onClose}>
          <ChevronRightIcon className="flip" />
        </button>
        <div className="streak-top">
          <MoodPic mood={mood} size={210} />
          <h1 className={`streak-number ${flameClass(r)}`}>
            <FlameIcon />
            {r.streak}
          </h1>
          <p className="card-title">{r.streak === 1 ? 'day' : 'days'} in a row</p>
          <p className="muted">{r.winBack ? `Do a workout today and your ${r.winBack} days come back.` : pickLine(MOOD_LINES[mood], today + mood)}</p>
        </div>
        <ul className="week-photos">
          {week.map((d) => {
            const photo = photoOf(d.date)
            return (
              <li key={d.date}>
                <button className={`week-day dot-${d.state}${d.isToday ? ' is-today' : ''}`} disabled={d.date > today} aria-label={`${d.date}, ${d.state === 'done' ? 'counted' : d.state === 'frozen' ? 'saved by a freeze' : 'open'}`} onClick={() => onDay(d.date)}>
                  <span>{photo ? <img src={photo} alt="" /> : d.state === 'done' ? <CheckIcon /> : d.state === 'frozen' ? <SnowIcon /> : null}</span>
                  {d.letter}
                </button>
              </li>
            )
          })}
        </ul>
        <section>
          <div className="line">
            <h2 className="card-title">
              {left} {left === 1 ? 'day' : 'days'} to {goal}
            </h2>
            <span className="muted">Best: {r.best}</span>
          </div>
          <Bar value={r.streak} target={goal} />
          <p className="small muted ice-line">
            <SnowIcon />
            {r.freezes ? `${r.freezes} ${r.freezes === 1 ? 'freeze' : 'freezes'} ready. One saves a missed day by itself.` : `No freeze yet. There is one in the box on day ${goal}.`}
          </p>
        </section>
        <Year today={today} dates={dates} frozen={r.frozen} />
        <section>
          <div className="bar-row">
            <b>Level {r.level.level}</b>
            <span className="muted">
              {r.level.into} of {r.level.cost} XP
            </span>
          </div>
          <Bar value={r.level.into} target={r.level.cost} />
        </section>
        <button
          className="btn btn-tall"
          disabled={r.streak === 0}
          onClick={() => void shareStreak(r.streak, best?.photo, moodArt(mood)).catch((e: Error) => e.name !== 'AbortError' && onToast('No picture this time. Try again.'))}
        >
          {r.streak ? 'Share my streak' : 'Nothing to share yet'}
        </button>
        {canRest && (
          <button className="btn btn-out btn-tall" onClick={onRest}>
            Rest or sick today? Keep the streak
          </button>
        )}
        {settings}
      </div>
    </div>
  )
}

// Today counts: the whole screen, the flame lights, the number rolls.
export function DayMoment({ streak, gold, saved, onDone }: { streak: number; gold: boolean; saved: boolean; onDone: () => void }) {
  const [warm, setWarm] = useState(!saved)
  useEffect(() => {
    navigator.vibrate?.(20)
    const melt = window.setTimeout(() => setWarm(true), 1200)
    const t = window.setTimeout(onDone, saved ? 4200 : 2800)
    return () => {
      clearTimeout(melt)
      clearTimeout(t)
    }
  }, []) // eslint-disable-line
  return (
    <button className="moment" aria-label={`Day ${streak} counts. Close`} autoFocus onClick={onDone}>
      <MoodPic mood={!warm ? 'frozen' : gold ? 'gold' : 'happy'} size={260} />
      <b className={`streak-number ${gold ? 'flame-gold' : 'flame-on'}`}>
        <FlameIcon />
        <Count value={streak} from={Math.max(0, streak - 1)} />
      </b>
      <span className="card-title">{!warm ? 'A freeze saved your streak' : 'Today counts'}</span>
    </button>
  )
}

// A big day: his food photos fly in, and the box holds a freeze.
export function BigDay({ days, photos, freezeEarned, onDone }: { days: number; photos: string[]; freezeEarned: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    navigator.vibrate?.([20, 60, 20])
  }, [])
  return (
    <div className="milestone big-day" role="dialog" aria-modal="true" aria-label={`${days} days`}>
      <div className="fly" aria-hidden="true">
        {photos.slice(0, 9).map((p, i) => (
          <img key={i} src={p} alt="" style={{ '--i': i } as React.CSSProperties} />
        ))}
      </div>
      <div className="milestone-body">
        <MoodPic mood="proud" size={230} />
        <h1 className="big-number">
          <Count value={days} from={0} />
        </h1>
        <p className="card-title">days in a row</p>
        {freezeEarned && (
          <button className={open ? 'box is-open' : 'box'} disabled={open} onClick={() => setOpen(true)}>
            <span className="box-lid" />
            <span className="box-body" />
            {open && <SnowIcon />}
            <b role="status">{open ? 'One extra freeze. It saves a missed day.' : 'Tap the box'}</b>
          </button>
        )}
      </div>
      <button className="btn milestone-btn" onClick={onDone}>
        Keep going
      </button>
    </div>
  )
}
