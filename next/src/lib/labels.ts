// Where the food labels sit on a meal photo, in percent of the picture box.
type XY = [number, number]
const SPREAD: XY[] = [[26, 34], [66, 60], [70, 28], [28, 68], [50, 48]]

// `at` is measured on the whole photo; the box cuts its sides off (object-fit: cover), so it is
// moved along first. Then labels that would cover each other step up or down.
export function place(at: (XY | undefined)[], photo: XY, box: XY, top = 12, bottom = 88): XY[] {
  const scale = Math.max(box[0] / photo[0], box[1] / photo[1])
  const inBox = (p: XY): XY => [0, 1].map((i) => 50 + ((p[i] - 50) * photo[i] * scale) / box[i]) as XY
  const step = (50 / box[1]) * 100
  const halfW = (62 / box[0]) * 100
  const out: XY[] = []
  at.forEach((p, i) => {
    const [x, y] = p ? inBox(p) : SPREAD[i % SPREAD.length]
    const cx = Math.min(100 - halfW - 2, Math.max(halfW + 2, x))
    const cy = Math.min(bottom, Math.max(top, y))
    const free = (v: number) => v >= top && v <= bottom && out.every(([a, b]) => Math.abs(a - cx) >= halfW * 2 || Math.abs(b - v) >= step)
    const shift = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5].find((n) => free(cy + (n * step) / 2)) ?? 0
    out.push([cx, cy + (shift * step) / 2])
  })
  return out
}
