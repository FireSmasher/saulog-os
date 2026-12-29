import { useState, type RefObject } from 'react'
import { BuhatIcon, CameraIcon, KainIcon } from './Icons'

export type Tab = 'kain' | 'buhat'

type Props = {
  tab: Tab
  onTab: (tab: Tab) => void
  onPhoto: (file: File) => void
  camera: RefObject<HTMLInputElement | null> // the empty day opens it too
}

// Food, the camera, Gym. The camera has to open inside the tap itself (iOS rule), so the round
// button clicks a file input here.
export function TabBar({ tab, onTab, onPhoto, camera }: Props) {
  const [grow, setGrow] = useState(false)
  return (
    <nav className="tabbar" aria-label="Main">
      <button className="tab" aria-current={tab === 'kain' ? 'page' : undefined} onClick={() => onTab('kain')}>
        <KainIcon />
        Food
      </button>
      <button
        className={grow ? 'plus is-growing' : 'plus'}
        aria-label="Take a photo of your meal"
        onAnimationEnd={() => setGrow(false)}
        onClick={() => {
          setGrow(true)
          camera.current?.click()
        }}
      >
        <CameraIcon />
      </button>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onPhoto(file)
        }}
      />
      <button className="tab" aria-current={tab === 'buhat' ? 'page' : undefined} onClick={() => onTab('buhat')}>
        <BuhatIcon />
        Gym
      </button>
    </nav>
  )
}
