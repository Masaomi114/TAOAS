/**
 * Turn trip details from elsewhere (the assistant's trip_info, or an older
 * page's `prefill` hand-over) into trip-draft text values.
 *
 * Only the TripCreate fields are read, and each is checked at run time:
 * anything else (id, user_id, created_at, nationality_country, the whole
 * conversation...) is dropped, and a value of the wrong type or shape is left
 * out rather than guessed. The destination stays as text; the review page
 * asks the user to confirm it against the Malaysian list.
 */
import type { DraftValues } from './tripDraft'

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function date(value: unknown): string | undefined {
  if (typeof value !== 'string' || !DATE_ONLY.test(value)) return undefined
  const parsed = new Date(`${value}T00:00:00Z`)
  // Rejects impossible dates such as 2026-02-31.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value) ? value : undefined
}

export function tripInfoToDraftValues(info: unknown): Partial<DraftValues> {
  if (typeof info !== 'object' || info === null || Array.isArray(info)) return {}
  const source = info as Record<string, unknown>
  const values: Partial<DraftValues> = {}

  const origin = text(source.origin)
  if (origin) values.origin = origin
  const destination = text(source.destination)
  if (destination) values.destination = destination
  const start = date(source.start_date)
  if (start) values.start_date = start
  const end = date(source.end_date)
  if (end) values.end_date = end
  if (typeof source.travellers === 'number' && Number.isInteger(source.travellers) && source.travellers >= 1) {
    values.travellers = String(source.travellers)
  }
  if (typeof source.budget === 'number' && Number.isFinite(source.budget) && source.budget >= 0) {
    values.budget = String(source.budget)
  }
  if (typeof source.currency === 'string' && /^[A-Za-z]{3}$/.test(source.currency.trim())) {
    values.currency = source.currency.trim().toUpperCase()
  }
  if (Array.isArray(source.interests)) {
    const interests = source.interests.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    if (interests.length > 0) values.interests = interests.map((item) => item.trim()).join(', ')
  }
  const request = text(source.request_text)
  if (request) values.request_text = request
  return values
}
