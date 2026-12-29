// Not used since 30 Dec 2026: alerts.ts took over.
// The five evening alerts (Edwin, 25 Dec 2026: "5, from 18:30 to 23:30", "One streak, both needed").
// A day counts when he moved AND posted a reel. While one is missing, an alert goes out at each
// time below, each more urgent; it stops when both are there. The hub on his Mac writes the day
// into table streak_days. No row in the last days = the rule is off and the old streak saver runs.
// Pure: no network, the clock comes in as `now`.
import { minutes } from './day.ts'
import { zoned, type SentPush } from './nudge.ts'
import type { IsoDate } from './types-social.ts'

export const EVENING_TIMES = ['18:30', '19:45', '21:00', '22:15', '23:30']
export const EVENING_LATE_MIN = 45 // a missed run may still send this long after its time
export const EVENING_ID = 'evening.' // notification_events.template_id starts with this

export type StreakDay = { date: IsoDate; moved: boolean; reel: boolean; free: number | null; days: number }
export type EveningPush = { id: string; title: string; body: string }

const TODO = { both: 'move and post a reel', move: 'move a little', reel: 'post your reel' }
const EASY = {
  both: '20 pushups count, and a reel is ready on your shelf.',
  move: '20 pushups or a short walk count.',
  reel: 'One is ready on your shelf.',
}
const Up = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function eveningPush(day: Omit<StreakDay, 'date' | 'days'>, sends: SentPush[], now: Date, tz: string): EveningPush | null {
  if (day.moved && day.reel) return null
  const { date, minute } = zoned(now, tz)
  const n = EVENING_TIMES.findLastIndex((t) => minutes(t) <= minute)
  if (n < 0 || minute > minutes(EVENING_TIMES[n]) + EVENING_LATE_MIN) return null
  const sent = sends.some((s) => {
    const at = zoned(Date.parse(s.sent_at), tz)
    return s.template_id.startsWith(EVENING_ID) && at.date === date && at.minute >= minutes(EVENING_TIMES[n])
  })
  if (sent) return null
  const what = day.moved ? 'reel' : day.reel ? 'move' : 'both'
  const half = day.moved ? 'You moved, well done. ' : day.reel ? 'Your reel is up, well done. ' : ''
  const end = day.free === null ? 'Then today counts.' : day.free > 0 ? 'Or today uses a free day.' : 'No free days left this month.'
  const lines: [string, string][] = [
    ['Your evening is still open', `${half}Left for today: ${TODO[what]}. ${EASY[what]}`],
    ['Your streak is waiting', `${half}Still to do: ${TODO[what]}. ${EASY[what]}`],
    ['3 hours left for your streak', `${Up(TODO[what])} before midnight. ${EASY[what]}`],
    ['Under 2 hours left', `${Up(TODO[what])} now. ${EASY[what]} ${end}`],
    ['Last call: 30 minutes', `${Up(TODO[what])} right now. ${EASY[what]} ${end}`],
  ]
  return { id: `${EVENING_ID}${n + 1}.${what}`, title: lines[n][0], body: lines[n][1] }
}
