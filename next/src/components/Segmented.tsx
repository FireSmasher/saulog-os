import type { CSSProperties } from 'react'

type Props<T extends string> = {
  label: string
  items: readonly { id: T; label: string; count?: number }[]
  value: T
  onChange: (id: T) => void
}

// A switch with a pill that slides to the chosen option.
export function Segmented<T extends string>({ label, items, value, onChange }: Props<T>) {
  return (
    <div className="seg" role="group" aria-label={label} style={{ '--n': items.length, '--i': items.findIndex((x) => x.id === value) } as CSSProperties}>
      {items.map((x) => (
        <button key={x.id} aria-pressed={x.id === value} onClick={() => onChange(x.id)}>
          {x.label}
          {!!x.count && <span>{x.count}</span>}
        </button>
      ))}
    </div>
  )
}
