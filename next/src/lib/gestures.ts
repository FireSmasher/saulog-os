// Edwin's round 2 answers that hold on every page: swipe from the left edge to go back, pull a
// small page down to close it, light that spreads from the finger, tab bar that shrinks on scroll.
// It clicks the button that is already on the page, so no page needs its own code.
const EDGE = 26
const FAR = 80

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function startGestures() {
  let x = 0
  let y = 0
  let back: HTMLElement | null = null
  let sheet: HTMLElement | null = null

  const last = (q: string) => [...document.querySelectorAll<HTMLElement>(q)].at(-1) ?? null
  addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches[0]
      const el = e.target as HTMLElement
      x = t.clientX
      y = t.clientY
      back = x < EDGE ? last('[data-back]') : null
      sheet = back || el.closest('[data-pull="no"]') ? null : el.closest<HTMLElement>('.sheet')
      if (sheet && sheet.scrollTop > 0) sheet = null
    },
    { passive: true },
  )
  addEventListener(
    'touchmove',
    (e) => {
      const dy = e.touches[0].clientY - y
      if (sheet) sheet.style.transform = dy > 0 ? `translateY(${dy}px)` : ''
    },
    { passive: true },
  )
  const end = (e: TouchEvent) => {
    const t = e.changedTouches[0]
    const dx = t.clientX - x
    const dy = t.clientY - y
    if (back && e.type === 'touchend' && dx > FAR && Math.abs(dy) < FAR) back.click()
    if (sheet) {
      sheet.style.transform = ''
      if (e.type === 'touchend' && dy > FAR) (sheet.parentElement as HTMLElement).click()
    }
    back = sheet = null
  }
  addEventListener('touchend', end)
  addEventListener('touchcancel', end)

  addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.btn')
    if (!b) return
    const r = b.getBoundingClientRect()
    b.style.setProperty('--px', `${e.clientX - r.left}px`)
    b.style.setProperty('--py', `${e.clientY - r.top}px`)
  })

  let was = 0
  addEventListener(
    'scroll',
    () => {
      if (Math.abs(scrollY - was) < 8) return
      document.documentElement.toggleAttribute('data-scrolled', scrollY > was && scrollY > 60)
      was = scrollY
    },
    { passive: true },
  )
}
