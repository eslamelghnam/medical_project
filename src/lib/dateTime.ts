const dateOnlyPattern = /^\d{4}-\d{2}-\d{2}$/
const arabicGregorian = 'ar-SA-u-ca-gregory-nu-latn'

function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

/** An invalid IANA zone must never break the UI; fall back to the browser only when needed. */
function effectiveTimeZone(zone?: string | null): string {
  if (!zone) return browserTimeZone()
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone }).format(new Date())
    return zone
  } catch {
    return browserTimeZone()
  }
}

export function isDateOnly(value: string): boolean {
  return dateOnlyPattern.test(value)
}

/** Calendar day in the tenant timezone, independent of the browser's offset. */
export function tenantToday(zone?: string | null, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: effectiveTimeZone(zone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? ''
  return `${read('year')}-${read('month')}-${read('day')}`
}

/**
 * Date-only values are calendar dates, not midnight timestamps. Formatting them in a
 * non-UTC zone would shift them to the previous day, so they are anchored to UTC.
 */
export function formatDateTime(value: string | null | undefined, zone?: string | null): string {
  if (!value) return '—'
  const dateOnly = isDateOnly(value)
  const date = new Date(dateOnly ? `${value}T00:00:00.000Z` : value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(arabicGregorian, {
    dateStyle: 'medium',
    ...(dateOnly ? {} : { timeStyle: 'short' as const }),
    timeZone: dateOnly ? 'UTC' : effectiveTimeZone(zone),
  }).format(date)
}
