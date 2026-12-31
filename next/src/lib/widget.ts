// What the widget script gets: plain numbers and words, worked out here so the script only draws.
import { addDays, meals, totals, week, type FoodLog } from './day.ts'
import { MOOD_LINES, MOODS, moodOf, pickLine } from './mood.ts'
import { plannedRest, todaySplit, workedToday, FRESH_START, GUIDE, PUSHUPS, type WorkoutRow } from './buhat.ts'
import { streakOf } from './rewards.ts'

export const BOARD_DAYS = 168
const MEAL_LINES = { none: ['Your plate is lonely.', 'I smell nothing. Worrying.'], some: ['Plate: destroyed.', 'More. I mean, for you.'] }
const GYM_LINES = { open: ['The weights asked about you.', 'No excuses. I checked.'], done: ['Done. Now carry me.', 'I felt that from here.'], rest: ['Rest day. Lie down. Professionally.'] }
// One line over the clock has room for a few words.
const SHORT = { off: 'Feed me.', happy: 'We are fine.', proud: 'Look at us.', wait: 'Just looking.', annoyed: 'Hello?', offended: 'Wow. Okay.', furious: 'FEED ME.', sleepy: 'Shhh.', frozen: 'Brr.', gold: 'Solid gold.' }

type Input = {
  plan: boolean // hasPlan(account)
  today: string
  food: Set<string>
  workouts: Set<string>
  activity: Set<string>
  rest: Set<string>
  foodRows: Pick<FoodLog, 'date' | 'time' | 'kcal' | 'protein'>[] // last 7 days or more
  workoutRows: WorkoutRow[] // last 35 days or more
  kcalTarget: number
  proteinTarget: number
}

export function widgetData(p: Input) {
  const { today } = p
  const moved = new Set([...p.workouts, ...p.activity])
  const s = streakOf({ plan: p.plan, loggedDays: p.food, workoutDays: moved, restDays: p.rest, today })
  const counted = (d: string) => p.food.has(d) || moved.has(d) || p.rest.has(d) || s.rested.has(d)
  const rowsOn = (d: string) => p.foodRows.filter((r) => r.date === d) as FoodLog[]
  const now = totals(rowsOn(today))
  const days = week(new Set(), today)
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const eaten = last7.map((d) => Math.round(totals(rowsOn(d)).kcal))
  const eatenDays = eaten.filter(Boolean).length || 1
  const gym = p.workoutRows.filter((r) => r.split !== PUSHUPS) // push-ups alone are not a gym session
  const trained = gym.some((r) => r.date === today)
  const resting = (p.plan && plannedRest(today)) || p.rest.has(today)
  const split = todaySplit(p.workoutRows, today)
  const weekRows = gym.filter((r) => r.date >= days[0].date && r.date <= today)
  const muscles = (names: string[]) => {
    const w = workedToday(names)
    return { main: [...w.main] }
  }
  // One mood an hour, so the face goes on changing when the phone has no internet.
  const moods = (counts: boolean) =>
    Array.from({ length: 24 }, (_, hour) => moodOf({ counts, hour, streak: s.streak, gold: s.gold, frozenYesterday: s.frozen.has(addDays(today, -1)) }))
  const gymLines = trained ? GYM_LINES.done : resting ? GYM_LINES.rest : GYM_LINES.open
  return {
    moods: moods(s.todayCounts),
    moodsOpen: moods(false),
    short: SHORT,
    lines: {
      ...Object.fromEntries(MOODS.map((m) => [m, pickLine(MOOD_LINES[m], today + m)])),
      meals: pickLine(now.kcal ? MEAL_LINES.some : MEAL_LINES.none, today),
      gym: pickLine(gymLines, today),
    } as Record<string, string>,
    streak: s.streak,
    best: s.best,
    doneToday: s.todayCounts,
    gold: s.gold,
    freezes: s.freezes,
    today,
    kcal: Math.round(now.kcal),
    protein: Math.round(now.protein),
    kcalTarget: p.kcalTarget,
    proteinTarget: p.proteinTarget,
    meals: meals(rowsOn(today)).map((m) => ({ label: m.label, kcal: Math.round(m.totals.kcal) })),
    eaten: last7.map((d, i) => ({ letter: 'SMTWTFS'[new Date(`${d}T12:00`).getDay()], kcal: eaten[i] })),
    kcalADay: Math.round(eaten.reduce((a, b) => a + b, 0) / eatenDays),
    proteinADay: Math.round(last7.reduce((n, d) => n + totals(rowsOn(d)).protein, 0) / eatenDays),
    mealsThisWeek: days.reduce((n, d) => n + meals(rowsOn(d.date)).length, 0),
    gym: trained ? 'Done' : resting ? 'Rest day' : split,
    gymDone: trained,
    exercises: trained ? new Set(gym.filter((r) => r.date === today).map((r) => r.exercise)).size : GUIDE[split].length,
    gymMuscles: muscles(trained ? gym.filter((r) => r.date === today).map((r) => r.exercise) : GUIDE[split].map((g) => g.ex)),
    weekMuscles: muscles(weekRows.map((r) => r.exercise)),
    gymThisWeek: new Set(weekRows.map((r) => r.date)).size,
    gymThisMonth: new Set(gym.map((r) => r.date).filter((d) => d.slice(0, 7) === today.slice(0, 7))).size,
    setsThisWeek: weekRows.reduce((n, r) => n + r.sets.length, 0),
    week: days.map(({ letter, date }) => ({ letter, streak: counted(date), ice: s.frozen.has(date), food: p.food.has(date), gym: moved.has(date), today: date === today })),
    // One letter a day, oldest first: 1 counted, f saved by a freeze, 0 missed.
    board: Array.from({ length: BOARD_DAYS }, (_, i) => addDays(today, i - BOARD_DAYS + 1)).map((d) => (p.plan && d < FRESH_START ? '0' : counted(d) ? '1' : s.frozen.has(d) ? 'f' : '0')).join(''),
  }
}
export type WidgetData = ReturnType<typeof widgetData>
