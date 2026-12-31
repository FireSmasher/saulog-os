import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { rememberedEmail, saveGoal, supabase } from './lib/supabase'
import { clearCache, deleteLog, deleteLogs, loadKain, logAgain, markRestDay, readCache, writeCache } from './lib/food'
import { confirmSnap, dropSnap, logsBetween, mealPhotos, openSnaps, saveMeal, snapMeal, unsendSnap } from './lib/capture'
import { orReload } from './lib/fresh'
import { TabBar, type Tab } from './components/TabBar'
import { hasUnsent, Kain, type KainApi, type ToastAction } from './components/Kain'
import type { BuhatApi } from './components/Buhat'
// Buhat (and its body map) loads when the tab is first opened.
const Buhat = lazy(() => orReload(() => import('./components/Buhat'), hasUnsent).then((m) => ({ default: m.Buhat })))
import { CheckIcon } from './components/Icons'
import { Settings } from './components/Settings'
import { workoutRunning } from './lib/workout-running'
import { Weight, type WeightApi } from './components/Weight'
import { loadWeights, saveWeight } from './lib/weight-sync'
import { saveSession, setDb } from './lib/workouts'
import { createSetQueue } from './lib/set-queue'
import { adoptOldKeys, storedSession } from './lib/user-store'
import { keepTimeZone } from './lib/push'

// Dev only: http://localhost:5173/saulog-os/next/?demo shows made-up data, no sign-in.
// import.meta.env.DEV is false in the build, so this branch and lib/demo.ts are dropped.
const DEMO = import.meta.env.DEV && new URLSearchParams(location.search).has('demo')

const kept = () => storedSession<Session>(localStorage)

function Header({ title }: { title: string }) {
  return (
    <header className="header">
      <h1 className="header-title">{title}</h1>
    </header>
  )
}

function SignIn() {
  const [email, setEmail] = useState(rememberedEmail)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) setError(error.message)
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2 className="card-title">Sign in</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Same email and password as the old app.
      </p>
      <label className="field">
        Email
        <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label className="field">
        Password
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      {error && <p className="small" style={{ margin: 0, color: 'var(--ink)' }}>{error}</p>}
      <button className="btn btn-tall" type="submit" disabled={busy}>
        {busy ? 'Signing in' : 'Sign in'}
      </button>
    </form>
  )
}

function useLiveApi(userId: string | undefined): KainApi | null {
  return useMemo(
    () =>
      userId
        ? {
            load: loadKain,
            logAgain,
            deleteLog,
            readCache: () => readCache(userId),
            writeCache: (d) => writeCache(userId, d),
            saveMeal,
            snaps: { send: snapMeal, unsend: unsendSnap, open: openSnaps, yes: confirmSnap, no: dropSnap, kept: mealPhotos },
            logsBetween,
            deleteLogs,
            markRestDay,
            saveGoal,
          }
        : null,
    [userId],
  )
}

function useBuhatApi(userId: string | undefined): BuhatApi | null {
  return useMemo(
    () =>
      userId
        ? {
            uid: userId,
            sets: createSetQueue(userId, setDb(userId), localStorage),
            saveSession: (s) => saveSession(userId, s),
            readKain: () => readCache(userId),
            writeKain: (d) => writeCache(userId, d),
            loadKain,
          }
        : null,
    [userId],
  )
}

function useWeightApi(userId: string | undefined): WeightApi | null {
  return useMemo(() => (userId ? { uid: userId, load: () => loadWeights(userId), save: (w) => saveWeight(userId, w) } : null), [userId])
}

// The signed-in account. What the phone kept before the keys had an account moves over first,
// before any card reads it.
function useUserId(session: Session | null | undefined): string | undefined {
  const userId = session?.user.id
  useMemo(() => userId && adoptOldKeys(userId, localStorage), [userId])
  return userId
}

let demoWeights: { date: string; time: string; kg: number; source: string | null }[] = [
  { date: '2026-11-20', time: '08:10', kg: 93.4, source: 'app' },
  { date: '2026-11-26', time: '08:05', kg: 93.0, source: 'app' },
  { date: '2026-11-30', time: '07:55', kg: 92.6, source: 'app' },
]
const demoWeight: WeightApi = {
  uid: 'demo',
  load: async () => demoWeights,
  save: async (w) => {
    demoWeights = [...demoWeights.filter((x) => x.date !== w.date || x.time !== w.time), w]
  },
}

type Toast = { text: string; action?: ToastAction }

const GO = new URLSearchParams(location.search).get('go') // from a widget: food, gym or streak

export default function App() {
  // Opens straight on Buhat while a workout is running (Edwin, 1 Dec 2026), Kain otherwise.
  const [tab, setTab] = useState<Tab>(() => (GO === 'gym' || (!GO && workoutRunning()) ? 'buhat' : 'kain'))
  const [session, setSession] = useState<Session | null | undefined>(() => kept() ?? undefined)
  const [demoApi, setDemoApi] = useState<KainApi | null>(null)
  const [demoBuhat, setDemoBuhat] = useState<BuhatApi | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [shot, setShot] = useState<File | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const userId = useUserId(session)
  const liveApi = useLiveApi(userId)
  const liveBuhat = useBuhatApi(userId)
  const weightApi = useWeightApi(userId)

  useEffect(() => {
    if (DEMO) {
      void import('./lib/demo').then((m) => {
        setDemoApi(m.demoApi)
        setDemoBuhat(m.demoBuhat)
        if (new URLSearchParams(location.search).get('tab') === 'buhat') setTab('buhat')
      })
      return
    }
    // Null also means "no internet, so not renewed": as long as the phone keeps the sign-in, he is in.
    const seen = (next: Session | null) => setSession(next ?? kept())
    supabase.auth.getSession().then(({ data }) => seen(data.session), () => seen(null))
    const { data } = supabase.auth.onAuthStateChange((_event, next) => seen(next))
    return () => data.subscription.unsubscribe()
  }, [])

  // He tapped an alert while the app was open: the food page, or the week.
  const [tapped, setTapped] = useState(0)
  useEffect(() => {
    const open = (e: MessageEvent) => {
      if (e.data?.type !== 'saulog-open') return
      history.replaceState(null, '', new URL(e.data.url, location.href).search || location.pathname)
      setTab('kain')
      setTapped((n) => n + 1)
    }
    navigator.serviceWorker?.addEventListener('message', open)
    return () => navigator.serviceWorker?.removeEventListener('message', open)
  }, [])

  // Sets waiting on the phone go up from any tab: on opening, on unlock, back online, every 30 s.
  useEffect(() => {
    if (!liveBuhat) return
    const send = () => void liveBuhat.sets.send()
    const onVisible = () => document.visibilityState === 'visible' && send()
    send()
    const t = window.setInterval(send, 30_000)
    window.addEventListener('online', send)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(t)
      window.removeEventListener('online', send)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [liveBuhat])

  // On opening and on every return to the app: he may have landed in another time zone.
  useEffect(() => {
    if (!userId) return
    const keep = () => void (document.visibilityState === 'visible' && keepTimeZone().catch(() => {}))
    keep()
    document.addEventListener('visibilitychange', keep)
    return () => document.removeEventListener('visibilitychange', keep)
  }, [userId])

  function showToast(text: string, action?: ToastAction) {
    setToast({ text, action })
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), action ? 4500 : 2600)
  }

  function onPhoto(file: File) {
    setTab('kain')
    setShot(file)
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut()
    if (error && kept()) return showToast('Not signed out. Check your internet.')
    if (session) clearCache(session.user.id)
  }

  const api = DEMO ? demoApi : liveApi
  const buhatApi = DEMO ? demoBuhat : liveBuhat

  return (
    <>
      <main key={tab} className={`screen from-${tab}`}>
        {tab === 'kain' ? (
          api ? (
            <Kain
              key={`${DEMO ? 'demo' : session?.user.id}${tapped}`}
              api={api}
              onToast={showToast}
              shot={shot}
              onShot={() => setShot(null)}
              onCamera={() => camera.current?.click()}
              footer={
                <Settings email={session?.user.email} onSignOut={signOut} />
              }
            />
          ) : (
            <>
              <Header title="Food" />
              {session === undefined && <section className="card small muted">Checking sign-in</section>}
              {session === null && <SignIn />}
            </>
          )
        ) : (
          buhatApi ? (
            <Suspense fallback={<Header title="Gym" />}>
              <Buhat
                key={DEMO ? 'demo' : session?.user.id}
                api={buhatApi}
                onToast={showToast}
                weight={<Weight key={DEMO ? 'demo-w' : session?.user.id} api={DEMO ? demoWeight : weightApi!} onToast={showToast} />}
              />
            </Suspense>
          ) : (
            <>
              <Header title="Gym" />
              {session === undefined && <section className="card small muted">Checking sign-in</section>}
              {session === null && <SignIn />}
            </>
          )
        )}
      </main>
      {toast && (
        <div className="toast" role="status">
          <span>
            {/^(?!Not ).*\b(saved|logged)\b/i.test(toast.text) && <CheckIcon className="tick" />}
            {toast.text}
          </span>
          {toast.action && (
            <button
              className="toast-action"
              onClick={() => {
                toast.action!.run()
                setToast(null)
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
      <TabBar tab={tab} onTab={setTab} onPhoto={onPhoto} camera={camera} />
    </>
  )
}
