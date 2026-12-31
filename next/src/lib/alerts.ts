// The alerts to his phone (Edwin, 29 Dec 2026): two a day at most, half an hour before he usually
// eats or trains, silent once the day counts, nothing from 00:00 to 07:00. The words beg first,
// are offended next and end short and dry. The last chance pair (22:00 and just before midnight)
// comes on top, only on a night that would cost him the streak. Any other night without food or a
// photo gets one alert at 23:00 (Edwin, 1 Jan 2027). Pure: the clock comes in as `now`.
import { ALERTS, LOOK, type Kind } from './alert-messages.ts'
import { minutes } from './day.ts'
import { MEAL_GOALS, daysBetween, habitTimes, instantOf, trainingDays, weekday, workoutDue, zoned, type Goal, type LogRow, type SentPush } from './nudge.ts'
import type { WorkoutRow } from './buhat.ts'

export const ALERT_ID = 'day.' // notification_events.template_id starts with this
export const LEAD_MIN = 30
export const GIVE_UP_DAY = 5 // the fifth day in a row that he answers nothing: one goodbye, then silence
const QUIET_UNTIL = 7 * 60
const LAST = [22 * 60, 23 * 60 + 45] // the timer runs every 15 minutes, so 23:50 becomes 23:45
const LATE = ['last', 'nofood', 'photo'] // these do not use up the two a day
const NO_FOOD = 23 * 60
const GAP_MS = 60 * 60_000

export type Day = {
  tz: string
  logs: LogRow[]
  pushUps?: LogRow[] // an answer to an alert, but not a gym session
  photo?: boolean // he sent a meal photo today, logged or not
  resting?: boolean // a rest day of his plan, or one he marked: no gym alert
  workouts: WorkoutRow[]
  sends: SentPush[]
  counts: boolean // today counts for the streak
  streak: number
  frozeYesterday: boolean
  bigDay: number | null // the big day that comes tomorrow
}
export type Alert = { id: string; goal: Goal; title: string; body: string; url: string; face: string; late: boolean }

function look(d: Day, now: Date) {
  const { date, minute } = zoned(now, d.tz)
  const sends = d.sends.map((s) => ({ ...s, at: Date.parse(s.sent_at) })).filter((s) => s.at <= now.getTime())
  const today = sends.filter((s) => zoned(s.at, d.tz).date === date)
  const sent = (kind: string) => today.some((s) => s.template_id.startsWith(`${ALERT_ID}${kind}.`))
  const lastLog = Math.max(-Infinity, ...[...d.logs, ...(d.pushUps ?? [])].map((l) => instantOf(l.date, l.time, d.tz)).filter((t) => t <= now.getTime()))
  const ignored = sends.filter((s) => s.at > lastLog && s.goal !== 'friend')
  const first = Math.min(...ignored.map((s) => s.at))
  return {
    date,
    minute,
    sent,
    gaveUp: ignored.some((s) => s.template_id.startsWith(`${ALERT_ID}giveup.`)),
    ignoredDays: ignored.length ? daysBetween(zoned(first, d.tz).date, date) + 1 : 0,
    n: today.length,
    full: today.filter((s) => !LATE.some((k) => s.template_id.startsWith(`${ALERT_ID}${k}`))).length >= 2,
    tooSoon: sends.some((s) => now.getTime() - s.at < GAP_MS),
  }
}

export function dailyAlert(d: Day, now: Date): Alert | null {
  const { date, minute, sent, gaveUp, ignoredDays, n, full, tooSoon } = look(d, now)
  if (minute < QUIET_UNTIL || tooSoon || gaveUp) return null
  const say = (kind: Kind, goal: Goal, vars: Record<string, string> = {}, url = './', tone = Math.min(n, 2)): Alert => {
    const lines = ALERTS[kind][Math.min(tone, ALERTS[kind].length - 1)]
    const i = daysBetween('2026-01-01', date) % lines.length // another joke every day
    const fill = (s: string) => s.replace(/\{(\w+)\}/g, (all, k: string) => vars[k] ?? all)
    return { id: `${ALERT_ID}${kind}.${tone}.${i}`, goal, title: `${LOOK[kind][0]} ${fill(lines[i][0])}`, body: fill(lines[i][1]), url, face: LOOK[kind][1], late: LATE.some((k) => kind.startsWith(k)) }
  }
  const streak = { streak: d.streak === 1 ? '1 day' : `${d.streak} days` }

  if (!d.counts && ignoredDays >= GIVE_UP_DAY) return minute >= 12 * 60 ? say('giveup', 'backoff') : null
  const ate = d.logs.some((l) => l.date === date && l.goal !== 'workout' && l.goal !== 'walk')
  if (!d.counts && d.photo && (minute < LAST[1] || !d.streak)) {
    // Opening the app logs it. The last call below still comes: a photo without food saves nothing.
    if (minute >= LAST[0]) return sent('photo') ? null : say('photo', 'streak_saver', {}, './', 0)
  } else if (!d.counts && d.streak > 0) {
    if (minute >= LAST[1]) return sent('last2') ? null : say('last2', 'streak_saver', streak)
    if (minute >= LAST[0]) return sent('last1') ? null : say('last1', 'streak_saver', streak)
  }
  // On top of the two a day, like the last chance pair, and never together with it.
  if (minute >= NO_FOOD && !ate && !d.photo && !sent('last1') && !sent('nofood')) return say('nofood', 'streak_saver', {}, './', 0)
  if (full || minute >= LAST[0]) return null

  if (d.frozeYesterday && minute >= 9 * 60 && minute < 12 * 60 && !sent('freeze')) return say('freeze', 'streak_saver', streak)
  if (d.bigDay && minute >= 17 * 60 && !sent('big')) return say('big', 'streak_saver', { big: String(d.bigDay) })
  if (weekday(date) === 6 && minute >= 18 * 60 && !sent('week') && d.logs.some((l) => l.goal !== 'workout' && l.goal !== 'walk' && daysBetween(l.date, date) < 7)) return say('week', 'streak_saver', {}, './?week')

  const habits = habitTimes(d.logs, date)
  const due = (g: 'workout' | (typeof MEAL_GOALS)[number]) => {
    const at = minutes(habits[g].time) - LEAD_MIN
    return minute >= at && minute < at + 90
  }
  const had = new Set(d.logs.filter((l) => l.date === date).map((l) => l.goal))
  if (!d.resting && !had.has('workout') && !sent('gym') && due('workout') && workoutDue(trainingDays(d.workouts, date), date)) return say('gym', 'workout')
  if (d.counts) return null
  // A meal he hardly ever eats gets no alert.
  const foodDays = new Set(d.logs.filter((l) => (MEAL_GOALS as readonly string[]).includes(l.goal)).map((l) => l.date)).size
  const meal = MEAL_GOALS.find((m) => due(m) && !(foodDays >= 10 && habits[m].days < 3) && !sends(d, date, m))
  return meal ? say('meal', meal, { meal, Meal: meal[0].toUpperCase() + meal.slice(1) }) : null
}

const sends = (d: Day, date: string, goal: string) => d.sends.some((s) => s.goal === goal && zoned(Date.parse(s.sent_at), d.tz).date === date)

// News about friends shares the same two a day, and stops too when he answers nothing.
export function friendNewsOk(d: Day, now: Date): boolean {
  const { minute, gaveUp, ignoredDays, full, tooSoon } = look(d, now)
  return minute >= QUIET_UNTIL && minute < LAST[0] && !full && !tooSoon && !gaveUp && ignoredDays < GIVE_UP_DAY
}
