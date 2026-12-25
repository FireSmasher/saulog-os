import { LIFT_GROUPS, LIFTS, type LiftName } from '../lib/lifts'
import { CheckIcon, ChevronRightIcon, ClockIcon, SwapIcon } from './Icons'

export const planId = (name: LiftName) => `plan-${name.replace(' ', '-')}`

// Read only: the whole plan of each workout. Logging stays on Today.
export function WorkoutPlans({ open, onOpen }: { open: LiftName | null; onOpen: (name: LiftName | null) => void }) {
  return LIFT_GROUPS.map((g) => (
    <section key={g.title} aria-label={`${g.title} plans`}>
      <h2 className="list-title">{g.title}</h2>
      {g.names.map((name) => {
        const plan = LIFTS[name]
        const isOpen = open === name
        return (
          <div key={name}>
            <button id={planId(name)} className="list-row plan-head" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? null : name)}>
              <span className="list-main">
                <b>{name}</b>
                <small>{plan.exercises.length} exercises</small>
              </span>
              <ChevronRightIcon className="turn" />
            </button>
            {isOpen && (
              <div className="plan-body">
                <p className="plan-note">{plan.note}</p>
                <ol className="list">
                  {plan.exercises.map((e) => (
                    <li key={e.ex} className="plan-ex">
                      <div className="plan-ex-top">
                        <h3>{e.ex}</h3>
                        <b>{e.sets.replace(/ x /g, ' × ')}</b>
                      </div>
                      <p className="detail">
                        <ClockIcon />
                        Rest {e.rest}
                      </p>
                      <p className="detail">
                        <CheckIcon />
                        {e.cue}
                      </p>
                      {e.alt && (
                        <p className="detail">
                          <SwapIcon />
                          Or {e.alt}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )
      })}
    </section>
  ))
}
