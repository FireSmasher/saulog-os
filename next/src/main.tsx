import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/moves.css'
import './styles/opening.css'
import App from './App'
import { startGestures } from './lib/gestures'
import { startOpening } from './lib/opening'
import { startTheme } from './lib/theme'

startTheme()
startGestures()
startOpening()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Load the other screens now: after an update their old files are gone.
window.addEventListener('load', () => {
  void import('./components/Buhat').catch(() => {})
  void import('./components/Capture').catch(() => {})
})

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(import.meta.env.BASE_URL + 'sw.js', { scope: import.meta.env.BASE_URL })
      .catch(() => {
        // The app still works without offline support.
      })
  })
}
