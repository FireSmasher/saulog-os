// The picture he shares: his food photo with the flame and the number on it.
export async function shareStreak(streak: number, photo: string | undefined, flame: string) {
  const c = document.createElement('canvas')
  c.width = 1080
  c.height = 1350
  const g = c.getContext('2d')!
  g.fillStyle = '#14181a'
  g.fillRect(0, 0, 1080, 1350)
  const draw = async (src: string) => createImageBitmap(await (await fetch(src)).blob())
  if (photo) {
    const p = await draw(photo)
    const s = Math.max(1080 / p.width, 1350 / p.height)
    g.drawImage(p, (1080 - p.width * s) / 2, (1350 - p.height * s) / 2, p.width * s, p.height * s)
    const dark = g.createLinearGradient(0, 700, 0, 1350)
    dark.addColorStop(0, 'rgba(0,0,0,0)')
    dark.addColorStop(1, 'rgba(0,0,0,.8)')
    g.fillStyle = dark
    g.fillRect(0, 0, 1080, 1350)
  }
  g.drawImage(await draw(flame), 60, 960, 330, 330)
  g.fillStyle = '#fff'
  g.font = "700 190px 'Instrument Sans', sans-serif"
  g.fillText(String(streak), 420, 1190)
  g.font = "600 54px 'Instrument Sans', sans-serif"
  g.fillText(streak === 1 ? 'day' : 'days in a row', 428, 1262)
  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/jpeg', 0.92))
  const file = new File([blob], `streak-${streak}.jpg`, { type: 'image/jpeg' })
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = file.name
  a.click()
  URL.revokeObjectURL(a.href)
}
