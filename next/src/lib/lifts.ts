// The full workouts, to read. lifts.json is a copy of Nippard/02_TRAINING/LIFTS.json (his file,
// never edited here); lifts.test.ts fails when the two differ. The tracker uses GUIDE in buhat.ts.
import data from './lifts.json' with { type: 'json' }

export type Lift = { ex: string; alt: string; sets: string; rest: string; cue: string }
export type LiftPlan = { note: string; exercises: Lift[] }
export type LiftName = keyof typeof data.lifts

export const LIFTS: Record<LiftName, LiftPlan> = data.lifts

// January 2027 uses only these three (Edwin, 26 Dec 2026).
export const LIFT_GROUPS: { title: string; names: LiftName[] }[] = [
  { title: 'January', names: ['Lower', 'Full Body', 'Upper'] },
  { title: 'Other workouts', names: ['Push', 'Pull', 'Legs', 'Calisthenics'] },
]
