// The loading page (index.html, opening.css). It is there before the app is, and leaves once the
// app has something to show: a short show on the first opening of the day, then out of the way.
import { localDate } from './day'
import { shared } from './shared'

const LINES = [
  'Running from the chopsticks',
  'Combing my rice',
  'Putting on my fish',
  'Counting every grain. Twice.',
  'Looking for the soy sauce',
  'Asking your dinner how it went',
  'Practising my surprised face',
  'Hiding the wasabi',
]
const FIRST_MS = 2200
const AGAIN_MS = 700
const LATEST_MS = 9000 // whatever happens, the app is his by then
const KEY = 'saulog-next-opened'

export const opening = shared(true) // the loading page is up
let ready = () => {}
export const openingReady = () => ready()

export function startOpening() {
  const el = document.getElementById('opening')
  if (!el) return opening.set(false)
  let first = false
  try {
    first = localStorage.getItem(KEY) !== localDate()
    localStorage.setItem(KEY, localDate())
  } catch {
    // no storage: the short one
  }
  const line = el.querySelector('p')!
  let i = Math.floor(Math.random() * LINES.length)
  line.textContent = LINES[i]
  const next = window.setInterval(() => (line.textContent = LINES[++i % LINES.length]), 2400)
  const leave = () => {
    if (!opening.get()) return
    window.clearInterval(next)
    window.clearTimeout(latest)
    opening.set(false)
    el.classList.add('is-leaving')
    window.setTimeout(() => el.remove(), 260)
  }
  const latest = window.setTimeout(leave, LATEST_MS)
  // Counted from the tap on the app, not from here: a slow phone does not wait twice.
  ready = () => window.setTimeout(leave, Math.max(0, (first ? FIRST_MS : AGAIN_MS) - performance.now()))
  el.addEventListener('click', leave)
}
