// Waits for an Undo, then runs. Runs at once when the app goes to the back: the phone may never wake
// it again, and then what he was told would not be true. Returns the Undo, false when it is too late.
type Page = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>

export function afterUndo(run: (left: boolean) => void, ms: number, page: Page = document): () => boolean {
  let over = false
  const end = () => {
    if (over) return false
    over = true
    clearTimeout(t)
    page.removeEventListener('visibilitychange', hidden)
    return true
  }
  const hidden = () => void (page.visibilityState === 'hidden' && end() && run(true))
  const t = setTimeout(() => void (end() && run(false)), ms)
  page.addEventListener('visibilitychange', hidden)
  return end
}
