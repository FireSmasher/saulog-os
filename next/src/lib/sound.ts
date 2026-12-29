// The only sound in the app: rest is over (Edwin, 30 Dec 2026).
const KEY = 'saulog.rest-sound'
export const restSound = () => localStorage.getItem(KEY) !== 'off'
export const setRestSound = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off')

let ctx: AudioContext | undefined
// iPhones only play sound after a tap: called when he taps a set done.
export function wakeSound() {
  if (!restSound()) return
  ctx ??= new AudioContext()
  void ctx.resume()
}

export function playRestOver() {
  if (!ctx || !restSound()) return
  for (const [at, hz] of [[0, 660], [0.16, 880]]) {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    const t = ctx.currentTime + at
    o.frequency.value = hz
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3)
    o.connect(g).connect(ctx.destination)
    o.start(t)
    o.stop(t + 0.32)
  }
}
