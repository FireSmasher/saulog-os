// Every call to Supabase goes through here.
// Without internet the sign-in cannot renew itself, and the library then asks as a stranger: the
// server answers "nothing there" or "0 rows deleted", which looks like a success. Such a call fails
// here instead. A call that hangs gives up after 20 s, or the page would wait for it for ever.
// Photos and their reading may take longer: nine times as long.
export const guardFetch =
  (key: string, go: typeof fetch = (...a) => fetch(...a), waitMs = 20_000): typeof fetch =>
  async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname
    const signIn = path.startsWith('/auth/')
    const token = new Headers(init?.headers).get('Authorization')
    if (!signIn && (!token || token === `Bearer ${key}`)) throw new TypeError('No sign-in right now')
    const quick = signIn || path.startsWith('/rest/')
    if (init?.signal) return go(input, init)
    const signal = AbortSignal.timeout(quick ? waitMs : 9 * waitMs)
    try {
      return await go(input, { ...init, signal })
    } catch (e) {
      // By this name the library knows it is over. Else it asks 3 times more, 20 s each.
      throw signal.aborted ? new DOMException('No answer in time', 'AbortError') : e
    }
  }

// The table is not set up (Postgres class 42, PostgREST group 2). No internet, a busy database or a
// sign-in that ran out is something else: that passes, so it may not count as "nothing there".
export const notSetUp = (e: unknown) => /^(PGRST2\d\d|42[0-9A-Z]{3})$/.test(String((e as { code?: unknown } | null)?.code ?? ''))
