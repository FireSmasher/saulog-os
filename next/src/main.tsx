import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/moves.css'
import App from './App'
import { startGestures } from './lib/gestures'
import { startTheme } from './lib/theme'

// An update replaces the files of the app that is still open, so a page it has not loaded yet is
// gone and the screen would go blank. Open the new version instead; at most once a minute.
window.addEventListener('vite:preloadError', (e) => {
  const last = Number(sessionStorage.getItem('saulog-reload'))
  if (Date.now() - last < 60_000) return
  sessionStorage.setItem('saulog-reload', String(Date.now()))
  e.preventDefault()
  location.reload()
})

startTheme()
startGestures()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(import.meta.env.BASE_URL + 'sw.js', { scope: import.meta.env.BASE_URL })
      .catch(() => {
        // The app still works without offline support.
      })
  })
}
