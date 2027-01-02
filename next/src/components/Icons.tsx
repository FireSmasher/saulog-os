// Line icons drawn for this app (24px grid, 1.8 stroke), no icon library.
type IconProps = { className?: string }

const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

export function KainIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M6 3v6a2 2 0 0 0 4 0V3" />
      <path d="M8 9v12" />
      <path d="M16.5 21V3c-2 1.2-3 3.6-3 6.5 0 2.3 1.2 3.5 3 3.5" />
    </svg>
  )
}

export function BuhatIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M7.5 7.5l9 9" />
      <path d="M5 10l5-5" />
      <path d="M3.5 8.5l5-5" />
      <path d="M14 19l5-5" />
      <path d="M15.5 20.5l5-5" />
    </svg>
  )
}

export function PlusIcon({ className }: IconProps) {
  return (
    <svg {...base} strokeWidth={2.2} className={className}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

export function FlameIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className} width={16} height={16}>
      <path d="M12 21c3.9 0 6.5-2.6 6.5-6.2 0-3.4-2.4-5.6-4-8.3-.4 2-1.4 3.2-2.7 3.9C11.5 7.6 10.4 5 8.5 3c.3 3.6-3 5.8-3 11.4C5.5 18.3 8.1 21 12 21Z" />
    </svg>
  )
}

export function CameraIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h2.3l1.5-2h7.4l1.5 2h2.3A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5Z" />
      <circle cx="12" cy="13" r="3.2" />
    </svg>
  )
}

export function ChevronRightIcon({ className }: IconProps) {
  return (
    <svg {...base} strokeWidth={2} className={className}>
      <path d="M9.5 6l6 6-6 6" />
    </svg>
  )
}

export function CheckIcon({ className }: IconProps) {
  return (
    <svg {...base} strokeWidth={2.6} className={className}>
      <path d="M6 12.5l4 4 8-9" />
    </svg>
  )
}

export function MicIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
    </svg>
  )
}

export function BarcodeIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <path d="M8.5 8.5v7M12 8.5v7M15.5 8.5v7" />
    </svg>
  )
}

export function SearchIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4 4" />
    </svg>
  )
}

export function CloseIcon({ className }: IconProps) {
  return (
    <svg {...base} strokeWidth={2} className={className}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  )
}

export function MinusIcon({ className }: IconProps) {
  return (
    <svg {...base} strokeWidth={2.2} className={className}>
      <path d="M5 12h14" />
    </svg>
  )
}

export function SnowIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" />
      <path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5" />
    </svg>
  )
}

export function ClockIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  )
}

export function SwapIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" />
    </svg>
  )
}

export function PlayIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M8 5l11 7-11 7Z" />
    </svg>
  )
}

export function PictureIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M3.5 17l5-4.5 3.5 3 4-4.5 4.5 4.5" />
    </svg>
  )
}

export function TurnIcon({ className }: IconProps) {
  return (
    <svg {...base} strokeWidth={2} className={className}>
      <path d="M19 12a7 7 0 1 1-2.1-5M19 4v4h-4" />
    </svg>
  )
}

export function TypeIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 20l1-4L16 5l3 3L8 19Z" />
    </svg>
  )
}

export function BowlIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M3 11h18a9 9 0 0 1-5.5 8.3V21h-7v-1.7A9 9 0 0 1 3 11Z" />
      <path d="M9 7.5c0-1.5 1.5-1.5 1.5-3M14 7.5c0-1.5 1.5-1.5 1.5-3" />
    </svg>
  )
}

export function CalendarIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="4" y="5" width="16" height="15.5" rx="2.5" />
      <path d="M4 10h16M8.5 3v4M15.5 3v4" />
    </svg>
  )
}

export function WalkIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="13" cy="4" r="1.8" />
      <path d="M12.5 8.5 11 14l3 3 1 4.5M11 14l-1.5 4L7 21.5M12.5 8.5 9 10.5 8 14M12.5 8.5l2.5 3.5 3 1" />
    </svg>
  )
}

export function RunIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="15.5" cy="4" r="1.8" />
      <path d="M13.5 8 10.5 13.5l4 2.5-1 5.5M10.5 13.5 8.5 17H4M13.5 8 9 7.5 6.5 11M13.5 8l2.5 3.5 4-.5" />
    </svg>
  )
}

export function BikeIcon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="5.5" cy="16.5" r="3.7" />
      <circle cx="18.5" cy="16.5" r="3.7" />
      <path d="M5.5 16.5 9 9.5h6.5l3 7M9 9.5l3.5 7h-7M12.5 16.5l3-7L14.5 6H17M7.5 7h3" />
    </svg>
  )
}
