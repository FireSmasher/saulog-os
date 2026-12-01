// Display only (Edwin, 1 Dec 2026: "Do not like the year month day set up, make it full").
// Storage stays YYYY-MM-DD. Noon UTC keeps the calendar day the same in Berlin.
export function fullDate(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return ymd
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' })
}
