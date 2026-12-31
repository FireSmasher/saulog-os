import { useRef, useState } from 'react'
import { fmt, type Usual } from '../lib/day'
import { calm } from '../lib/gestures'
import { ChevronRightIcon, PlusIcon } from './Icons'
import { shortName } from './Meal'

type Props = { title: string; around?: string; foods: Usual[]; onLog: (u: Usual) => void }

// After a tap the next food slides under his finger: a double tap must not log that one too.
// Outside the component: the next meal of the day mounts it anew.
let tapped = 0

// The foods he usually has at this meal, one card each to swipe. One tap logs it
// (option B, Edwin 1 Jan 2027).
export function UsualCards({ title, around, foods, onLog }: Props) {
  const box = useRef<HTMLUListElement>(null)
  const [at, setAt] = useState(0)
  function log(u: Usual) {
    if (Date.now() - tapped < 600) return
    tapped = Date.now()
    onLog(u)
  }
  const now = Math.min(at, foods.length - 1)
  const card = (i: number) => box.current?.children[i] as HTMLElement | undefined
  const go = (i: number) => box.current?.scrollTo({ left: card(i)!.offsetLeft - card(0)!.offsetLeft, behavior: calm() ? 'auto' : 'smooth' })
  function scrolled() {
    const el = box.current!
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4
    const step = foods.length > 1 ? card(1)!.offsetLeft - card(0)!.offsetLeft : 1
    setAt(end ? foods.length - 1 : Math.round(el.scrollLeft / step))
  }
  return (
    <section className="swipe" aria-label={title}>
      <div className="row">
        <div>
          <h2 className="list-title">{title}</h2>
          {foods.length > 1 && (
            <p className="small muted">
              {now + 1} of {foods.length}
            </p>
          )}
        </div>
        {foods.length > 1 && (
          <div className="swipe-go">
            <button aria-label="Food before" disabled={now === 0} onClick={() => go(now - 1)}>
              <ChevronRightIcon className="flip" />
            </button>
            <button aria-label="Next food" disabled={now === foods.length - 1} onClick={() => go(now + 1)}>
              <ChevronRightIcon />
            </button>
          </div>
        )}
      </div>
      <ul ref={box} className={foods.length === 1 ? 'swipe-row one' : 'swipe-row'} onScroll={scrolled}>
        {foods.map((u, i) => (
          <li key={u.key} onFocus={() => i !== now && go(i)}>
            {around && <p className="small muted">Around {around}</p>}
            <h3 className="card-title">{shortName(u.name)}</h3>
            <p className="muted">
              {fmt(u.grams)} g, {fmt(u.template.kcal)} kcal
            </p>
            <div>
              <span className="small muted">1 tap</span>
              <button className="btn" aria-label={`Log ${shortName(u.name)}, ${fmt(u.grams)} g`} onClick={() => log(u)}>
                <PlusIcon />
                Log it
              </button>
            </div>
          </li>
        ))}
      </ul>
      {foods.length > 1 && (
        <div className="swipe-dots" aria-hidden="true">
          {foods.map((u, i) => (
            <i key={u.key} className={i === now ? 'on' : undefined} />
          ))}
        </div>
      )}
    </section>
  )
}
