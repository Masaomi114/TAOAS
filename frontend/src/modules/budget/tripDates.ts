/** Return inclusive calendar-day duration for a trip. */
export function inclusiveTripDays(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`)
  const end = Date.parse(`${endDate}T00:00:00Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1
  return Math.floor((end - start) / 86_400_000) + 1
}

/** Calculate a return date using an inclusive trip duration. */
export function calculateReturnDate(startDate: string, duration: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isSafeInteger(duration) || duration < 1) return ''
  const startMillis = Date.parse(`${startDate}T00:00:00Z`)
  if (!Number.isFinite(startMillis) || new Date(startMillis).toISOString().slice(0, 10) !== startDate) return ''
  const returnMillis = startMillis + (duration - 1) * 86_400_000
  if (!Number.isFinite(returnMillis) || Math.abs(returnMillis) > 8.64e15) return ''
  return new Date(returnMillis).toISOString().slice(0, 10)
}
