// Rewards (phase 4): streak with automatic freezes, XP and levels, milestones. Pure and
// worked out again from his rows every time, so nothing extra has to be stored and the
// numbers can never drift from what he actually logged.
//
// Rules (flow-nudge study, Edwin's picks 31 Oct 2026):
// - One meal or one workout keeps a day (Edwin, 30 Dec 2026). A marked rest or sick day, a
//   walk, run or ride, and a rest day of his gym plan count too.
// - Freezes come only out of the box on a big day (MILESTONES). A missed day with a freeze
//   held uses it by itself and the streak carries on. No freeze: the streak starts again.
// - Win back: a workout the day after a miss brings the old streak back.
// - Gold flame: 7 days in a row that counted without a freeze.
// - Today not logged yet never breaks anything until it is over.
// - XP per day: each meal logged is 10 XP plus 1 per food (up to 5); protein target hit
//   +10; workout day +15; move day (Move card) max(minutes / 2, steps / 500), floored,
//   at most 30. An activity day counts for the streak like a food or workout day. Streak milestones: +50 at every 7 days, +150 at 30, +500 at
//   100, +2000 at 365.
// - Level L costs 125 x L XP to finish (L1 125, L2 250, L3 375, L4 500, ...).
// - Never red, never loss copy: a broken streak just starts again.
import { FRESH_START, plannedRest } from './buhat.ts'
import { addDays, slotOf, type FoodLog, type SlotId } from './day.ts'

export type DaySummary = { date: string; slots: Partial<Record<SlotId, number>>; protein: number }

export function summarise(rows: Pick<FoodLog, 'date' | 'time' | 'protein'>[]): DaySummary[] {
  const map = new Map<string, DaySummary>()
  for (const r of rows) {
    const d = map.get(r.date) ?? { date: r.date, slots: {}, protein: 0 }
    const s = slotOf(r.time)
    d.slots[s] = (d.slots[s] ?? 0) + 1
    d.protein += r.protein
    map.set(r.date, d)
  }
  return [...map.values()]
    .map((d) => ({ ...d, protein: Math.round(d.protein) }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

export function dayXp(d: DaySummary | undefined, proteinTarget: number, workout: boolean): number {
  let xp = 0
  if (d) {
    for (const n of Object.values(d.slots)) xp += 10 + Math.min(n ?? 0, 5)
    if (proteinTarget > 0 && d.protein >= proteinTarget) xp += 10
  }
  if (workout) xp += 15
  return xp
}

export type MoveDay = { minutes: number; steps: number }
export const MOVE_XP_CAP = 30

export function moveXp(m: MoveDay | undefined): number {
  if (!m) return 0
  return Math.min(MOVE_XP_CAP, Math.max(0, Math.floor(Math.max(m.minutes / 2, m.steps / 500))))
}

export const MILESTONES = [7, 14, 30, 50, 100, 200, 365, 500]
export const nextBigDay = (streak: number) => MILESTONES.find((m) => m > streak) ?? (Math.floor(streak / 500) + 1) * 500

export function milestoneXp(streakDay: number): number {
  let xp = 0
  if (streakDay > 0 && streakDay % 7 === 0) xp += 50
  if (streakDay === 30) xp += 150
  if (streakDay === 100) xp += 500
  if (streakDay === 365) xp += 2000
  return xp
}

export type Level = { level: number; into: number; cost: number }

export function levelFor(xp: number): Level {
  let level = 1
  let left = Math.max(0, Math.floor(xp))
  while (left >= 125 * level) {
    left -= 125 * level
    level++
  }
  return { level, into: left, cost: 125 * level }
}

export type Rewards = {
  streak: number
  best: number
  freezes: number // held now
  frozen: Set<string> // days a freeze covered
  rested: Set<string> // rest days of the plan that kept the streak
  xp: number
  level: Level
  todayCounts: boolean
  gold: boolean // the last 7 days all counted without a freeze
  winBack: number | null // yesterday broke a streak this long: a workout today brings it back
}

type Input = {
  plan?: boolean // hasPlan(account): the rest days of the gym plan count, and all of it starts on FRESH_START
  extraXp?: number // +25 per best set in Buhat
  days: DaySummary[]
  workoutDays?: Set<string>
  restDays?: Set<string>
  activity?: Map<string, MoveDay> // days with an activity row, with minutes and steps
  steps?: Map<string, number> // Apple Health steps per day: XP only, never keeps a streak alone
  today: string
  proteinTarget: number
}

type StreakInput = { plan: boolean; counted: (date: string) => boolean; worked: (date: string) => boolean; first: string; today: string }
type Streak = Pick<Rewards, 'streak' | 'best' | 'freezes' | 'frozen' | 'rested' | 'todayCounts' | 'gold' | 'winBack'>

// Walks every day from the first one. The app, the alerts and the widget all use this.
function walk({ plan, counted, worked, first, today }: StreakInput, onDay?: (date: string, streak: number) => void): Streak {
  let streak = 0
  let best = 0
  let freezes = 0
  let clean = 0
  let lost: { day: string; streak: number } | null = null
  let todayCounts = false
  const frozen = new Set<string>()
  const rested = new Set<string>()
  const yesterday = addDays(today, -1)
  for (let day = plan && first < FRESH_START ? FRESH_START : first; day <= today; day = addDays(day, 1)) {
    const back: number = lost && lost.day === addDays(day, -1) && worked(day) ? lost.streak : 0
    if (counted(day) || (plan && streak > 0 && plannedRest(day))) {
      streak = back ? back + 1 : streak + 1
      if (back) lost = null
      clean++
      if (!counted(day)) rested.add(day)
      best = Math.max(best, streak)
      if (MILESTONES.includes(streak)) freezes++
      if (day === today) todayCounts = true
      onDay?.(day, streak)
    } else if (day === today) {
      // not over yet
    } else if (freezes > 0 && streak > 0) {
      freezes--
      clean = 0
      frozen.add(day)
    } else {
      if (streak > 0) lost = { day, streak }
      streak = 0
      clean = 0
    }
  }
  return { streak, best, freezes, frozen, rested, todayCounts, gold: clean >= 7, winBack: lost?.day === yesterday ? lost.streak : null }
}

// The widget: dates only. A workout day here is a workout or any activity.
export function streakOf({ plan = false, loggedDays, workoutDays, restDays, today }: { plan?: boolean; loggedDays: Set<string>; workoutDays: Set<string>; restDays: Set<string>; today: string }): Streak {
  const first = [...loggedDays, ...workoutDays, ...restDays].filter((d) => d <= today).sort()[0] ?? today
  return walk({ plan, counted: (d) => loggedDays.has(d) || workoutDays.has(d) || restDays.has(d), worked: (d) => workoutDays.has(d), first, today })
}

export function rewards({ plan = false, days, workoutDays = new Set(), restDays = new Set(), activity = new Map(), steps = new Map(), today, proteinTarget, extraXp = 0 }: Input): Rewards {
  const byDate = new Map(days.map((d) => [d.date, d]))
  const worked = (date: string) => workoutDays.has(date) || activity.has(date)
  const counted = (date: string) => byDate.has(date) || restDays.has(date) || worked(date)
  const first = [...byDate.keys(), ...workoutDays, ...restDays, ...activity.keys()].filter((d) => d <= today).sort()[0]
  if (!first) return { streak: 0, best: 0, freezes: 0, frozen: new Set(), rested: new Set(), xp: 0, level: levelFor(0), todayCounts: false, gold: false, winBack: null }

  let xp = extraXp
  const s = walk({ plan, counted, worked, first, today }, (day, streak) => {
    xp += dayXp(byDate.get(day), proteinTarget, workoutDays.has(day)) + moveXp({ minutes: activity.get(day)?.minutes ?? 0, steps: Math.max(activity.get(day)?.steps ?? 0, steps.get(day) ?? 0) }) + milestoneXp(streak)
  })
  return { ...s, xp, level: levelFor(xp) }
}

// What one save changed, for the just-logged sheet.
export type Gain = {
  xp: number
  levelUp: number | null // the new level, if he reached one
  dayNowSafe: boolean // this save made today count
  streak: number
  milestone: number | null // the big day this save reached
  freezeEarned: boolean
  gold: boolean
}

export function gain(before: Rewards, after: Rewards): Gain {
  const milestone = after.streak !== before.streak && MILESTONES.includes(after.streak) ? after.streak : null
  return {
    xp: Math.max(0, after.xp - before.xp),
    levelUp: after.level.level > before.level.level ? after.level.level : null,
    dayNowSafe: !before.todayCounts && after.todayCounts,
    streak: after.streak,
    milestone,
    freezeEarned: after.freezes > before.freezes,
    gold: after.gold,
  }
}
