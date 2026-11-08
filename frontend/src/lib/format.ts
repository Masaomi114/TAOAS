/**
 * Shared formatting helpers for dates, times and numbers.
 * Use these so every page shows values the same way.
 */

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const SHORT_DATE_FORMAT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

const WEEKDAY_DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})

const DATE_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/**
 * Turn "2026-11-01" into a local Date.
 * (new Date("2026-11-01") would use UTC and can show the previous day.)
 */
export function parseDateOnly(isoDate: string): Date {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** "2026-11-01" → "1 Nov 2026" */
export function formatDate(isoDate: string): string {
  return DATE_FORMAT.format(parseDateOnly(isoDate))
}

/** "2026-11-01" → "Sun, 1 Nov" */
export function formatWeekdayDate(isoDate: string): string {
  return WEEKDAY_DATE_FORMAT.format(parseDateOnly(isoDate))
}

/** Two ISO dates → "1 – 3 Nov 2026", or one date when they are equal. */
export function formatDateRange(startDate: string, endDate: string): string {
  if (startDate === endDate) {
    return formatDate(startDate)
  }
  const start = parseDateOnly(startDate)
  const end = parseDateOnly(endDate)
  const startText =
    start.getFullYear() === end.getFullYear() ? SHORT_DATE_FORMAT.format(start) : DATE_FORMAT.format(start)
  return `${startText} – ${DATE_FORMAT.format(end)}`
}

/** An ISO date-time ("2026-10-30T08:00:00Z") → "30 Oct 2026, 08:00" in local time. */
export function formatDateTime(isoDateTime: string): string {
  const date = new Date(isoDateTime)
  if (Number.isNaN(date.getTime())) {
    return isoDateTime
  }
  return DATE_TIME_FORMAT.format(date)
}

/** "09:30:00" → "09:30" */
export function formatTime(isoTime: string): string {
  return isoTime.slice(0, 5)
}

/** Number of days from start to end, counting both, e.g. 1–3 Nov → 3. */
export function countTripDays(startDate: string, endDate: string): number {
  const millisecondsPerDay = 24 * 60 * 60 * 1000
  const difference = parseDateOnly(endDate).getTime() - parseDateOnly(startDate).getTime()
  return Math.round(difference / millisecondsPerDay) + 1
}

/** 1 → "1 traveller", 3 → "3 travellers" */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}

/** 0.82 → "82%" (for scores between 0 and 1). */
export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`
}

/** Format an amount like "MYR 1,234.50". Unknown currency codes still work. */
export function formatMoney(amount: number, currency = 'MYR', showPlusSign = false): string {
  try {
    return new Intl.NumberFormat('en-MY', {
      style: 'currency',
      currency,
      currencyDisplay: 'code',
      signDisplay: showPlusSign ? 'exceptZero' : 'auto',
    }).format(amount)
  } catch {
    // Intl throws for codes it does not know, e.g. "ABC".
    const sign = showPlusSign && amount > 0 ? '+' : ''
    return `${currency} ${sign}${amount.toFixed(2)}`
  }
}
