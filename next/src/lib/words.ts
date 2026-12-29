// The question over a photo his Mac found (Edwin, 29 Dec 2026: "as random as possible, casual and
// super funny and witty"). MEAL becomes breakfast, lunch, dinner or snack.
const LINES = [
  'This your MEAL?',
  'Be honest. You ate this?',
  'Your MEAL, or a stranger’s?',
  'Did it make it to your mouth?',
  'Exhibit A. Your MEAL?',
  'Guilty?',
  'The camera ate first. Then you?',
  'So this is what we call MEAL?',
  'Caught on camera. MEAL?',
  'Did you eat it or just flirt with it?',
  'Is this in your belly now?',
  'Did this MEAL survive you?',
  'Yours, or are we just admiring it?',
  'Nobody is judging. You ate this?',
  'MEAL, or modelling?',
  'Did you two end up together?',
  'Looks innocent. Was it your MEAL?',
  'Suspect found. Did you eat it?',
  'Did you lick the plate too?',
  'Tell me this was yours.',
  'All of it? Really?',
  'Your MEAL, or someone else’s problem?',
  'Did the fork do its job?',
  'Any witnesses, or did you eat it alone?',
]

// The same photo always gets the same line, so it does not change while he looks at it.
export function askLine(id: string, meal: string): string {
  const n = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % LINES.length
  const s = LINES[n].replace('MEAL', meal)
  return s.replace(/(^|\. )([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase())
}

const HEADLINES = {
  logged: ['MEAL went down well.', 'MEAL. No survivors.', 'That MEAL never stood a chance.', 'MEAL, meet belly.', 'Gone. All of it.', 'The plate is still in shock.', 'MEAL logged. Chef cries.', 'A fine MEAL. Rest in peace.', 'You and MEAL had a moment.', 'Evidence of MEAL secured.'],
  empty: ['Your fork is lonely.', 'Nothing yet. Suspicious.', 'Did you eat, or just think about it?', 'An empty plate and big dreams.', 'The day is young. The bowl is empty.', 'Even the fridge is asking.'],
  over: ['The goal was a suggestion, right?', 'Legendary appetite today.', 'You passed the goal and waved.', 'Bold. Very bold.', 'Tomorrow is a new plate.'],
  nofood: ['I see a photo. I see no food.', 'Lovely picture. Can you eat it?', 'That is either art or a table.', 'I looked twice. No snack.'],
}
export function headline(kind: keyof typeof HEADLINES, seed: string, meal = ''): string {
  const l = HEADLINES[kind]
  const s = l[[...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % l.length].replace('MEAL', meal.toLowerCase())
  return s[0].toUpperCase() + s.slice(1)
}
