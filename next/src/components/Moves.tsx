import { useEffect, useRef, useState, type HTMLAttributes, type PointerEvent, type ReactNode, type SyntheticEvent } from 'react'
import { fmt } from '../lib/day'
import { calm } from '../lib/gestures'
import type { Mood } from '../lib/mood'
import { CheckIcon } from './Icons'

const ART = import.meta.glob<string>('../assets/sushi/*.webp', { eager: true, import: 'default', query: '?url' })
export const moodArt = (m: Mood) => ART[`../assets/sushi/${m}.webp`]
export const MoodPic = ({ mood, size }: { mood: Mood; size: number }) => <img key={mood} className={`mood mood-${mood}`} src={moodArt(mood)} width={size} height={size} alt="" />

// A number that counts to its new value.
export function Count({ value, from }: { value: number; from?: number }) {
  const [n, setN] = useState(from ?? value)
  const now = useRef(n)
  useEffect(() => {
    const start = now.current
    if (start === value || calm()) return void setN((now.current = value))
    const t0 = performance.now()
    let id = requestAnimationFrame(function step(t) {
      const p = Math.min(1, Math.max(0, (t - t0) / 600))
      now.current = p === 1 ? value : start + (value - start) * (1 - (1 - p) ** 3)
      setN(now.current)
      if (p < 1) id = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(id)
  }, [value])
  return <>{fmt(n)}</>
}

// Hold until it fills. A keyboard or a screen reader presses it once: those cannot slip.
export function HoldButton({ onDone, children }: { onDone: () => void; children: ReactNode }) {
  const [on, setOn] = useState(false)
  const t = useRef<number | undefined>(undefined)
  const stop = () => {
    clearTimeout(t.current)
    setOn(false)
  }
  useEffect(() => () => clearTimeout(t.current), [])
  return (
    <button
      className={on ? 'btn btn-out hold is-held' : 'btn btn-out hold'}
      onPointerDown={() => {
        setOn(true)
        t.current = window.setTimeout(() => {
          setOn(false)
          onDone()
        }, 700)
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => e.detail === 0 && onDone()}
    >
      <span>{children}</span>
    </button>
  )
}

// Hold a meal and its small menu opens. The tap that follows the hold does nothing.
export function Hold({ as: Tag, onHold, ...rest }: { as: 'li' | 'section'; onHold: () => void } & HTMLAttributes<HTMLElement>) {
  const t = useRef<number | undefined>(undefined)
  const held = useRef(false)
  const at = useRef([0, 0])
  const stop = () => clearTimeout(t.current)
  useEffect(() => stop, [])
  const open = () => {
    stop()
    if (held.current) return
    held.current = true
    onHold()
  }
  const on = {
    onPointerDown: (e: PointerEvent) => {
      held.current = false
      at.current = [e.clientX, e.clientY]
      stop()
      t.current = window.setTimeout(open, 450)
    },
    onPointerMove: (e: PointerEvent) => Math.hypot(e.clientX - at.current[0], e.clientY - at.current[1]) > 10 && stop(),
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    onContextMenu: (e: SyntheticEvent) => (e.preventDefault(), open()),
    onClickCapture: (e: SyntheticEvent) => {
      if (held.current) e.stopPropagation()
      held.current = false
    },
  }
  return <Tag {...rest} {...on} />
}

// A save button: its words, then Saving, then a tick for a moment before the page goes.
export type Saving = false | 'busy' | 'done'
export const tickTime = () => new Promise((r) => setTimeout(r, 450))
export function SaveLabel({ saving, children }: { saving: Saving; children: ReactNode }) {
  if (saving === 'done') return (
    <span className="saved" role="img" aria-label="Saved">
      <CheckIcon className="tick" />
    </span>
  )
  return <>{saving ? 'Saving' : children}</>
}

const MARK = 9 // px between two marks

// The ruler he pulls for a weight. The number above it can be typed, so this one is extra.
export function Ruler({ value, step = 5, max = 1500, onChange }: { value: number; step?: number; max?: number; onChange: (n: number) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const mine = useRef(false) // he is pulling: do not move it under his finger
  useEffect(() => {
    if (!mine.current && el.current) el.current.scrollLeft = (value / step) * MARK
  }, [value, step])
  return (
    <div
      ref={el}
      className="ruler"
      aria-hidden="true"
      data-pull="no"
      onPointerDown={() => (mine.current = true)}
      onWheel={() => (mine.current = true)}
      onScroll={(e) => {
        const n = Math.max(step, Math.min(max, Math.round(e.currentTarget.scrollLeft / MARK) * step))
        if (mine.current && n !== value) onChange(n)
      }}
      onScrollEnd={() => (mine.current = false)}
    >
      <i style={{ width: (max / step) * MARK }} />
    </div>
  )
}

const ROW = 44

// The wheel, like the iPhone's clock.
export function Wheel({ values, value, label, show = String, onChange }: { values: number[]; value: number; label: string; show?: (n: number) => string; onChange: (n: number) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const mine = useRef(false)
  const at = values.reduce((best, v, i) => (Math.abs(v - value) < Math.abs(values[best] - value) ? i : best), 0)
  useEffect(() => {
    if (!mine.current && el.current) el.current.scrollTop = at * ROW
  }, [at])
  const go = (n: number) => onChange(values[Math.max(0, Math.min(values.length - 1, at + n))])
  return (
    <div className="wheel" data-pull="no">
      <div
        ref={el}
        role="spinbutton"
        tabIndex={0}
        aria-label={label}
        aria-valuenow={value}
        aria-valuetext={show(value)}
        onPointerDown={() => (mine.current = true)}
        onWheel={() => (mine.current = true)}
        onKeyDown={(e) => {
          const d = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key]
          if (!d) return
          e.preventDefault()
          go(d)
        }}
        onScroll={(e) => {
          const v = values[Math.round(e.currentTarget.scrollTop / ROW)]
          if (mine.current && v !== undefined && v !== value) onChange(v)
        }}
        onScrollEnd={() => (mine.current = false)}
      >
        {values.map((v, i) => (
          <span key={v} className={i === at ? 'on' : undefined}>
            {show(v)}
          </span>
        ))}
      </div>
    </div>
  )
}
