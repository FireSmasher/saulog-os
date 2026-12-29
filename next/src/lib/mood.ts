// The sushi's mood, the same rule in the app and on the widget: calm while there is time, more
// and more offended until today counts (Edwin, 30 Dec 2026).
export const MOODS = ['off', 'happy', 'proud', 'wait', 'annoyed', 'offended', 'furious', 'sleepy', 'frozen', 'gold'] as const
export type Mood = (typeof MOODS)[number]

export function moodOf(s: { counts: boolean; hour: number; streak: number; gold?: boolean; bigDay?: boolean; frozenYesterday?: boolean }): Mood {
  if (s.counts) return s.bigDay ? 'proud' : s.gold ? 'gold' : 'happy'
  if (s.hour < 7) return 'sleepy'
  if (s.frozenYesterday && s.hour < 12) return 'frozen'
  if (s.streak === 0) return s.hour < 15 ? 'off' : 'wait'
  if (s.hour < 12) return 'wait'
  if (s.hour < 17) return 'annoyed'
  if (s.hour < 21) return 'offended'
  return 'furious'
}

export const MOOD_LINES: Record<Mood, string[]> = {
  off: ['One photo and I am awake.', 'I run on dinner. Yours.', 'We start again. No speeches.'],
  happy: ['Today counts. I love you again.', 'Fed and safe. You may go.', 'See? We can be normal.'],
  proud: ['I told everybody about us.', 'Remember me when you are famous.', 'I would like a parade.'],
  wait: ['I am not hungry. I am just looking at you.', 'One photo. That is all I ask.', 'My bowl is empty. No pressure.'],
  annoyed: ['You ate. I know you ate.', 'So we are ignoring me today?', 'The camera is right there.'],
  offended: ['I am not looking at you.', 'Fine. I will find another human.', 'Do not talk to me until I am fed.'],
  furious: ['Tick. Tock.', 'I have your whole streak in my hands.', 'One photo or I scream.'],
  sleepy: ['Shhh. Rice is resting.', 'Come back when the sun is up.', 'Dreaming about breakfast.'],
  frozen: ['A freeze saved us. I am still cold.', 'I froze for you. Remember that.', 'Melting. Feed me something warm.'],
  gold: ['A whole week without a miss. Look at me.', 'Solid gold. Do not touch.', 'I only talk to winners now.'],
}

// The same seed gives the same line, so it does not change while he looks at it.
export const pickLine = (list: string[], seed: string) => list[[...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % list.length]
