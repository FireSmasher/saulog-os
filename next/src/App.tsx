import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { myId, rememberedEmail, saveGoal, supabase } from './lib/supabase'
import { clearCache, foodDb, inHistory, loadKain, markRestDay, readCache, usualRow, writeCache, type KainData } from './lib/food'
import { confirmSnap, dropSnap, joinSnap, learnDouble, logsBetween, mealPhotos, openSnaps, saveThumb, snapMeal } from './lib/capture'
import { createFoodQueue } from './lib/food-queue'
import { createPhotoQueue, hasUnsent, phoneDisk } from './lib/photo-queue'
import { toRow } from './lib/plate'
import { orReload } from './lib/fresh'
import { TabBar, type Tab } from './components/TabBar'
import { Kain, type KainApi, type ToastAction } from './components/Kain'
import type { BuhatApi } from './components/Buhat'
// Buhat (and its body map) loads when the tab is first opened.
const Buhat = lazy(() => orReload(() => import('./components/Buhat'), hasUnsent).then((m) => ({ default: m.Buhat })))
import { CheckIcon } from './components/Icons'
import { NoInternet } from './components/NoInternet'
import { Settings } from './components/Settings'
import { opening, openingReady } from './lib/opening'
import { workoutRunning } from './lib/workout-running'
import { Weight, type WeightApi } from './components/Weight'
import { sendWaitingWeights, waitingWeights } from './lib/weight-queue'
import { loadWeights, saveWeight } from './lib/weight-sync'
import { saveSession, setDb } from './lib/workouts'
import { createSetQueue } from './lib/set-queue'
import { adoptOldKeys, storedSession } from './lib/user-store'
import { keepTimeZone } from './lib/push'

// Dev only: http://localhost:5173/saulog-os/next/?demo shows made-up data, no sign-in.
// import.meta.env.DEV is false in the build, so this branch and lib/demo.ts are dropped.
const DEMO = import.meta.env.DEV && new URLSearchParams(location.search).has('demo')

const kept = () => storedSession<Session>(localStorage)

// `navigator.onLine` also says yes on a wifi without internet, so ask for a real file. The service
// worker answers from the phone for files it knows, never for this one.
const reachable = () => fetch(`./manifest.webmanifest?now=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false)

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

// His food as the food page and the gym page read it, with what still waits on the phone in it.
function useFood(userId: string | undefined) {
  return useMemo(() => {
    if (!userId) return null
    const queue = createFoodQueue(userId, foodDb(userId), localStorage)
    const sets = createSetQueue(userId, setDb(userId), localStorage)
    const photos = createPhotoQueue(phoneDisk(userId), async (file, date, time, id, _logIds, extra) => {
      if ((await myId()) !== userId) throw new Error('Another account')
      return snapMeal(file, date, time, id, extra)
    })
    // The pictures of meals he typed or said wait the same way.
    const thumbs = createPhotoQueue(phoneDisk(`${userId}:thumbs`), async (file, date, time, id, logIds) => {
      if ((await myId()) !== userId) throw new Error('Another account')
      return saveThumb(file, date, time, id, logIds)
    })
    const withWaiting = (d: KainData, over: typeof queue.over): KainData => ({
      ...d,
      history: inHistory(over(d.history), d.today),
      ahead: over(d.ahead ?? []).filter((r) => r.date > d.today),
      workoutDays: sets.days(d.workoutDays),
    })
    return {
      queue,
      sets,
      photos,
      thumbs,
      load: (today: string) => queue.load(() => loadKain(today), withWaiting),
      readCache: () => {
        const d = readCache(userId)
        return d && withWaiting(d, queue.over)
      },
      writeCache: (d: KainData) => writeCache(userId, d),
    }
  }, [userId])
}
type Food = ReturnType<typeof useFood>

function useLiveApi(food: Food): KainApi | null {
  return useMemo(() => {
    if (!food) return null
    const { queue, photos, thumbs, load, readCache, writeCache } = food
    return {
      load,
      readCache,
      writeCache,
      photos,
      waiting: { get: queue.waiting, refused: queue.refused, subscribe: queue.subscribe },
      logAgain: async (template, today, id, time) => (await queue.put([usualRow(template, today, id, time)]))[0],
      saveMeal: async (items, date, time, photo) => {
        const rows = await queue.put(items.map((i) => toRow(i, date, time)))
        if (photo) void thumbs.add(new File([photo.thumb], 'meal.jpg', { type: 'image/jpeg' }), date, time, rows.map((r) => r.id))
        return rows
      },
      deleteLogs: (ids, pics) => {
        for (const t of thumbs.get()) if (t.logIds?.every((id) => ids.includes(id))) thumbs.forget(t.id)
        return queue.del(ids, pics)
      },
      unsend: queue.unsend,
      snaps: { open: openSnaps, yes: confirmSnap, no: dropSnap, join: joinSnap, learn: learnDouble, kept: mealPhotos },
      logsBetween: (from, to) => queue.load(() => logsBetween(from, to), (rows, over) => over(rows).filter((r) => r.date >= from && r.date <= to)),
      markRestDay,
      saveGoal,
    }
  }, [food])
}

function useBuhatApi(userId: string | undefined, food: Food): BuhatApi | null {
  return useMemo(
    () =>
      userId && food
        ? {
            uid: userId,
            sets: food.sets,
            saveSession: (s) => saveSession(userId, s),
            readKain: food.readCache,
            writeKain: food.writeCache,
            loadKain: food.load,
          }
        : null,
    [userId, food],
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
  const food = useFood(userId)
  const liveApi = useLiveApi(food)
  const liveBuhat = useBuhatApi(userId, food)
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

  // Sets, food, weights and photos waiting on the phone go up from any tab: on opening, on unlock, back
  // online, every 30 s.
  useEffect(() => {
    if (!liveBuhat || !food || !weightApi) return
    const send = (soon = false) => {
      void liveBuhat.sets.send()
      void food.queue.send()
      void sendWaitingWeights(weightApi.uid, weightApi.save)
      for (const q of [food.photos, food.thumbs]) void q.restore().then(() => q.sendAll(soon))
    }
    const online = () => send(true)
    const onVisible = () => document.visibilityState === 'visible' && send()
    send()
    const t = window.setInterval(send, 30_000)
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(t)
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [liveBuhat, food, weightApi])

  // On opening, on every return to the app and back online: he may have landed in another time zone.
  useEffect(() => {
    if (!userId) return
    const keep = () => void (document.visibilityState === 'visible' && keepTimeZone().catch(() => {}))
    keep()
    document.addEventListener('visibilitychange', keep)
    window.addEventListener('online', keep)
    return () => {
      document.removeEventListener('visibilitychange', keep)
      window.removeEventListener('online', keep)
    }
  }, [userId])

  // The gym and the sign-in have nothing to load; the food page says itself when it is there.
  useEffect(() => {
    if (tab !== 'kain' || session === null) openingReady()
  }, [tab, session])

  // Opened without internet: he gets a page that says so and what still works. Not while he trains.
  const isOpening = useSyncExternalStore(opening.subscribe, opening.get)
  const [noNet, setNoNet] = useState(() => (!navigator.onLine && !workoutRunning()) || (DEMO && location.search.includes('offline')))
  // Wifi without internet: only while the loading page is up, never over a page he is reading.
  useEffect(() => {
    if (!DEMO && !workoutRunning()) void reachable().then((ok) => !ok && opening.get() && setNoNet(true))
  }, [])
  const back = async () => {
    if (await reachable()) {
      setNoNet(false)
      setTapped((n) => n + 1) // the food page loads again
    }
  }
  useEffect(() => {
    if (!noNet) return
    const online = () => void back()
    window.addEventListener('online', online)
    const t = DEMO ? 0 : window.setInterval(online, 15_000) // the phone does not always say it is back
    return () => {
      window.clearInterval(t)
      window.removeEventListener('online', online)
    }
  }, [noNet])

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
      {noNet && !isOpening && (
        <NoInternet
          signedIn={!!api}
          saved={!!api?.readCache()}
          waiting={(food?.queue.waiting() ?? 0) + (food?.photos.get().length ?? 0) + (liveBuhat?.sets.waiting() ?? 0) + (weightApi ? waitingWeights(weightApi.uid) : 0)}
          onGo={() => setNoNet(false)}
          onRetry={back}
        />
      )}
    </>
  )
}
