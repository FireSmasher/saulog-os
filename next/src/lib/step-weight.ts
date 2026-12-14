// The plus and minus next to kg. Below zero is help from an assisted machine (2.5 kg a step);
// one tap stops at 0 instead of jumping from help to added weight or back.
export function stepWeight(weight: number, dir: -1 | 1, assisted: boolean): number {
  const a = Math.abs(weight)
  const step = assisted ? 2.5 : a >= 40 ? 2.5 : a < 10 ? 0.5 : 1
  const v = Math.round((weight + dir * step) * 10) / 10
  if (weight * v < 0) return 0
  return Math.max(assisted ? -500 : 0, v)
}
