/**
 * The ONLY place in the frontend that calls fetch().
 *
 * Pages and components call the helpers below (apiGet, apiPost, apiPatch,
 * apiDelete) with a relative path such as "/api/trips". In development Vite
 * forwards /api to the backend on http://127.0.0.1:8000 (see vite.config.ts).
 *
 * The request and response types come from schema.d.ts, which is generated
 * from backend/contracts/openapi.json by "npm run gen:api". Use the type
 * names exported at the bottom of this file, for example:
 *
 *   const trip = await apiGet<TripRead>(`/api/trips/${tripId}`)
 *
 * Every failure becomes an ApiError with a clear, human-readable message.
 */

import type { components } from './schema'

/** All schemas from the backend contract, e.g. Schemas['TripRead']. */
export type Schemas = components['schemas']

/** Every backend path starts with /api/. */
export type ApiPath = `/api/${string}`

/** What kind of problem happened, so pages can react to it. */
export type ApiErrorKind =
  | 'network' // the backend could not be reached
  | 'unauthorized' // 401: not logged in
  | 'forbidden' // 403: logged in, but not allowed to do this
  | 'not_found' // 404
  | 'validation' // 422: the request had invalid fields
  | 'server' // anything else (500, 503, ...)

/** Messages for one form, keyed by field name. "_form" is for the whole form. */
export type FieldErrors = Record<string, string[]>

/** The key used in FieldErrors for messages that belong to no single field. */
export const FORM_ERROR_KEY = '_form'

/** An error from the backend (or from failing to reach it). */
export class ApiError extends Error {
  /** HTTP status code, or 0 when the backend could not be reached. */
  readonly status: number
  readonly kind: ApiErrorKind
  /** For 422 errors: the validation messages for each field. */
  readonly fieldErrors: FieldErrors

  constructor(message: string, status: number, kind: ApiErrorKind, fieldErrors: FieldErrors = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.kind = kind
    this.fieldErrors = fieldErrors
  }
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/**
 * Turn FastAPI's 422 body into messages per field.
 *
 * FastAPI sends: {"detail": [{"loc": ["body", "budget"], "msg": "..."}]}.
 * The field name is the last part of "loc". Errors for the whole body
 * (for example "end_date must not be before start_date") go under "_form".
 */
export function parseValidationErrors(body: unknown): FieldErrors {
  const fieldErrors: FieldErrors = {}
  const detail = (body as Schemas['HTTPValidationError'] | null)?.detail
  if (!Array.isArray(detail)) {
    return fieldErrors
  }
  for (const item of detail) {
    const location = item.loc.filter((part) => part !== 'body' && part !== 'query' && part !== 'path')
    const lastPart = location[location.length - 1]
    // A list item such as ["interests", 0] belongs to the "interests" field.
    const field = typeof lastPart === 'number' ? String(location[0]) : lastPart
    const key = field === undefined ? FORM_ERROR_KEY : String(field)
    // Pydantic adds "Value error, " in front of custom messages; drop it.
    const message = item.msg.replace(/^Value error, /, '')
    fieldErrors[key] = [...(fieldErrors[key] ?? []), message]
  }
  return fieldErrors
}

/** Read the "detail" text FastAPI puts in most error responses, if any. */
function detailText(body: unknown): string | null {
  const detail = (body as { detail?: unknown } | null)?.detail
  return typeof detail === 'string' ? detail : null
}

/** Build the ApiError for a response that is not OK (status 400 or more). */
function errorFromResponse(status: number, body: unknown): ApiError {
  if (status === 401) {
    return new ApiError(
      'You are not signed in, or your session has ended. Please sign in again.',
      status,
      'unauthorized',
    )
  }
  if (status === 403) {
    return new ApiError(detailText(body) ?? 'You are not allowed to do this.', status, 'forbidden')
  }
  if (status === 404) {
    return new ApiError(detailText(body) ?? 'This item could not be found.', status, 'not_found')
  }
  if (status === 422) {
    const fieldErrors = parseValidationErrors(body)
    const messages = Object.entries(fieldErrors).map(([field, fieldMessages]) =>
      field === FORM_ERROR_KEY ? fieldMessages.join(' ') : `${field}: ${fieldMessages.join(' ')}`,
    )
    const message =
      messages.length > 0
        ? `Please check the form. ${messages.join('; ')}`
        : detailText(body) ?? 'Please check the form; some values are not valid.'
    return new ApiError(message, status, 'validation', fieldErrors)
  }
  const detail = detailText(body)
  return new ApiError(
    detail ?? `The server had a problem (HTTP ${status}). Please try again.`,
    status,
    'server',
  )
}

/** Send one request and return the parsed JSON body (or undefined for 204). */
async function request<TResponse>(method: HttpMethod, path: ApiPath, body?: unknown): Promise<TResponse> {
  let response: Response
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(
      'Could not reach the server. Is the backend running on http://127.0.0.1:8000?',
      0,
      'network',
    )
  }

  // 204 No Content (for example after DELETE) has no body to read.
  const text = response.status === 204 ? '' : await response.text()
  let data: unknown = undefined
  if (text !== '') {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  if (!response.ok) {
    throw errorFromResponse(response.status, data)
  }
  return data as TResponse
}

/** GET a resource, e.g. apiGet<TripRead[]>('/api/trips'). */
export function apiGet<TResponse>(path: ApiPath): Promise<TResponse> {
  return request<TResponse>('GET', path)
}

/** POST a new resource, e.g. apiPost<TripRead, TripCreate>('/api/trips', body). */
export function apiPost<TResponse, TBody = unknown>(path: ApiPath, body: TBody): Promise<TResponse> {
  return request<TResponse>('POST', path, body)
}

/** PUT (replace or atomically save) a resource. */
export function apiPut<TResponse, TBody = unknown>(path: ApiPath, body: TBody): Promise<TResponse> {
  return request<TResponse>('PUT', path, body)
}

/** PATCH (change some fields of) a resource. */
export function apiPatch<TResponse, TBody = unknown>(path: ApiPath, body: TBody): Promise<TResponse> {
  return request<TResponse>('PATCH', path, body)
}

/** DELETE a resource. Resolves with nothing (204), or with the response body when the endpoint returns one. */
export function apiDelete<TResponse = void>(path: ApiPath): Promise<TResponse> {
  return request<TResponse>('DELETE', path)
}

// ---------- Type names from the backend contract ----------
// Add an alias here when your module needs another schema.

export type UserRead = Schemas['UserRead']

export type TripRead = Schemas['TripRead']
export type TripCreate = Schemas['TripCreate']
export type TripUpdate = Schemas['TripUpdate']

export type AnalyzeRequest = Schemas['AnalyzeRequest']
export type AnalyzeResponse = Schemas['AnalyzeResponse']
export type DestinationSummary = Schemas['DestinationSummary']
export type FactorResult = Schemas['FactorResult']
export type NewsItem = Schemas['NewsItem']
export type WeatherSummary = Schemas['WeatherSummary']

export type BudgetEstimate = Schemas['BudgetEstimate']
export type EstimateRequest = Schemas['EstimateRequest']
export type BudgetEstimateSnapshot = Schemas['BudgetEstimateSnapshot']
export type BudgetSummary = Schemas['BudgetSummary']

export type Itinerary = Schemas['ItinerarySnapshot']
export type ItineraryDay = Schemas['ItineraryDaySnapshot']
export type ItineraryItem = Schemas['ItineraryItemSnapshot']
export type ItemUpdate = Schemas['ItemSnapshotUpdate']
export type ItemCreate = Schemas['ItemSnapshotCreate']
export type GenerateItineraryRequest = Schemas['GenerateSnapshotRequest']
export type ReplanItineraryRequest = Schemas['ReplanSnapshotRequest']
export type AttractionPage = Schemas['AttractionPage']
export type Attraction = Schemas['AttractionSnapshot']
export type ItineraryVersionPage = Schemas['ItineraryVersionPage']
export type ItineraryVersionSummary = Schemas['ItineraryVersionSummary']
export type Conflict = Schemas['Conflict']
export type CustomPlaceRead = Schemas['CustomPlaceRead']
export type CustomPlaceCreate = Schemas['CustomPlaceCreate']
export type CustomPlaceUpdate = Schemas['CustomPlaceUpdate']
export type CustomPlaceMutationResponse = Schemas['CustomPlaceMutationResponse']
export type CustomPlaceGeocodeRequest = Schemas['CustomPlaceGeocodeRequest']
export type CustomPlaceGeocodeResponse = Schemas['CustomPlaceGeocodeResponse']
export type ScheduleSaveRequest = Schemas['ScheduleSaveRequest']
export type ScheduleDayInput = Schemas['ScheduleDayInput']
export type ScheduleItemInput = Schemas['ScheduleItemInput']

export type JournalRead = Schemas['JournalRead']
export type EntryRead = Schemas['EntryRead']

export type DataSourceRead = Schemas['DataSourceRead']
export type DataSourceUpdate = Schemas['DataSourceUpdate']
export type ProviderOption = Schemas['ProviderOption']
export type ConnectionTestResult = Schemas['ConnectionTestResult']
