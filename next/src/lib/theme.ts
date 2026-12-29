// Light or dark: follows the phone or Mac, or his own choice in Settings.
export const THEMES = ['Auto', 'Light', 'Dark'] as const
export type Theme = (typeof THEMES)[number]
const KEY = 'saulog.theme'
const system = matchMedia('(prefers-color-scheme: dark)')

export function readTheme(): Theme {
  const t = localStorage.getItem(KEY) as Theme
  return THEMES.includes(t) ? t : 'Auto'
}

function apply() {
  const t = readTheme()
  const dark = t === 'Dark' || (t === 'Auto' && system.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f1314' : '#ffffff')
}

export function setTheme(t: Theme) {
  localStorage.setItem(KEY, t)
  apply()
}

export function startTheme() {
  apply()
  system.addEventListener('change', apply)
}
