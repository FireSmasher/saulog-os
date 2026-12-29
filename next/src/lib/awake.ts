import { useEffect, useState } from 'react'

// While he trains the phone stays on, but goes darker after half a minute without a touch.
export function useAwake(on: boolean): boolean {
  const [dim, setDim] = useState(false)
  useEffect(() => {
    if (!on) return setDim(false)
    let lock: { release: () => Promise<void> } | undefined
    let over = false
    let t = 0
    const hold = () => {
      if (document.visibilityState !== 'visible') return
      void navigator.wakeLock?.request('screen').then((l) => (over ? void l.release() : (lock = l))).catch(() => {}) // battery saver says no: fine
    }
    const touch = () => {
      setDim(false)
      clearTimeout(t)
      t = window.setTimeout(() => setDim(true), 30_000)
    }
    hold()
    touch()
    document.addEventListener('visibilitychange', hold)
    addEventListener('pointerdown', touch)
    return () => {
      over = true
      clearTimeout(t)
      void lock?.release()
      document.removeEventListener('visibilitychange', hold)
      removeEventListener('pointerdown', touch)
    }
  }, [on])
  return dim
}
