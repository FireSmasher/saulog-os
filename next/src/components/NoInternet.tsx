import { useEffect, useState } from 'react'
import { BuhatIcon, CameraIcon, ClockIcon } from './Icons'
import { MoodPic } from './Moves'

const JOKES = ['The internet left. I stayed.', 'I checked behind the fridge. No internet.', 'I can hold my breath until it is back.', 'More time for us two.', 'I am the only thing that loads now.']

// Shown when the app opens without internet. `saved`: a day of his is on the phone.
export function NoInternet({ saved, signedIn, waiting, onGo, onRetry }: { saved: boolean; signedIn: boolean; waiting: number; onGo: () => void; onRetry: () => Promise<void> }) {
  const [joke, setJoke] = useState(0)
  const [trying, setTrying] = useState(false)
  useEffect(() => {
    if (!trying) return
    let here = true
    // Long enough to see that it did something.
    void Promise.all([onRetry(), new Promise((r) => setTimeout(r, 700))]).then(() => here && setTrying(false))
    return () => void (here = false)
  }, [trying]) // eslint-disable-line
  const again = (
    <button className={signedIn ? 'btn btn-out btn-tall' : 'btn btn-tall'} disabled={trying} onClick={() => setTrying(true)}>
      {trying ? 'Looking for internet' : 'Try again'}
    </button>
  )
  return (
    <div className="no-net" role="dialog" aria-modal="true" aria-labelledby="no-net-title">
      <button className="no-net-face" aria-label="Another joke" onClick={() => setJoke((j) => j + 1)}>
        <MoodPic key={joke} mood={joke % 2 ? 'annoyed' : 'frozen'} size={170} />
      </button>
      <h1 id="no-net-title">No internet</h1>
      <p className="no-net-line muted" aria-live="polite">{JOKES[joke % JOKES.length]}</p>
      {signedIn ? (
        <ul>
          <li><CameraIcon /> Food and photos still save</li>
          <li><BuhatIcon /> Sets and push-ups still save</li>
          <li><ClockIcon /> {waiting ? `${waiting} ${waiting === 1 ? 'thing waits' : 'things wait'} here for internet` : 'All of it sends itself later'}</li>
        </ul>
      ) : (
        <p>You need internet once, to sign in.</p>
      )}
      {signedIn && (
        <button className="btn btn-tall" onClick={onGo}>
          {saved ? 'Open my last saved day' : 'Open the app anyway'}
        </button>
      )}
      {again}
    </div>
  )
}
