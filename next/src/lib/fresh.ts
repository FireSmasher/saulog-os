// Something saved while the page was loading is not in that answer: then it loads again.
export async function loadStill<T>(load: () => Promise<T>, changes: () => number): Promise<T> {
  for (;;) {
    const before = changes()
    const got = await load()
    if (changes() === before) return got
  }
}

// An update deletes the files of the app that is still open, so a screen it has not loaded yet is
// gone and the app would go blank. Then the new version opens instead, at most once a minute,
// and never while something is still being sent.
export async function orReload<T>(load: () => Promise<T>, busy: () => boolean, reload = () => location.reload(), waitMs = 1000): Promise<T> {
  try {
    return await load()
  } catch (e) {
    if (Date.now() - Number(sessionStorage.getItem('saulog-reload')) < 60_000) throw e
    while (busy()) await new Promise((r) => setTimeout(r, waitMs))
    sessionStorage.setItem('saulog-reload', String(Date.now()))
    reload()
    return new Promise<T>(() => {}) // the page is on its way out
  }
}
