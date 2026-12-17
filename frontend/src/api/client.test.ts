import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, FORM_ERROR_KEY, apiDelete, apiGet, apiPatch, apiPost, parseValidationErrors } from './client'

/** Make fetch return one response with this status and JSON body. */
function mockFetchResponse(status: number, body?: unknown) {
  const fetchMock = vi.fn(async () =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** Run a call that should fail and return the ApiError it threw. */
async function catchApiError(call: Promise<unknown>): Promise<ApiError> {
  try {
    await call
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError)
    return error as ApiError
  }
  throw new Error('Expected the call to fail')
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('api client: successful requests', () => {
  it('GETs a relative /api path and returns the JSON', async () => {
    const fetchMock = mockFetchResponse(200, [{ id: 1 }])
    await expect(apiGet('/api/trips')).resolves.toEqual([{ id: 1 }])
    expect(fetchMock).toHaveBeenCalledWith('/api/trips', expect.objectContaining({ method: 'GET' }))
  })

  it('POSTs and PATCHes JSON bodies', async () => {
    const fetchMock = mockFetchResponse(201, { id: 2 })
    await apiPost('/api/trips', { origin: 'KL' })
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/trips',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ origin: 'KL' }),
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      }),
    )

    mockFetchResponse(200, { id: 2 })
    await expect(apiPatch('/api/trips/2', { travellers: 3 })).resolves.toEqual({ id: 2 })
  })

  it('handles 204 No Content from DELETE', async () => {
    mockFetchResponse(204)
    await expect(apiDelete('/api/trips/2')).resolves.toBeUndefined()
  })
})

describe('api client: errors', () => {
  it('explains a 401 (not signed in)', async () => {
    mockFetchResponse(401, { detail: 'Not authenticated' })
    const error = await catchApiError(apiGet('/api/users/me'))
    expect(error.status).toBe(401)
    expect(error.kind).toBe('unauthorized')
    expect(error.message).toMatch(/not signed in/i)
  })

  it('marks a 403 as forbidden and keeps the backend detail', async () => {
    mockFetchResponse(403, { detail: 'Only the integration lead can change data sources.' })
    const error = await catchApiError(apiGet('/api/datasources'))
    expect(error.status).toBe(403)
    expect(error.kind).toBe('forbidden')
    expect(error.message).toBe('Only the integration lead can change data sources.')
  })

  it('uses the backend detail for a 404', async () => {
    mockFetchResponse(404, { detail: 'Trip not found' })
    const error = await catchApiError(apiGet('/api/trips/99'))
    expect(error.kind).toBe('not_found')
    expect(error.message).toBe('Trip not found')
  })

  it('shows the validation messages of a 422, per field', async () => {
    mockFetchResponse(422, {
      detail: [
        { loc: ['body', 'budget'], msg: 'Input should be greater than or equal to 0', type: 'greater_than_equal' },
        { loc: ['body'], msg: 'Value error, end_date must not be before start_date', type: 'value_error' },
      ],
    })
    const error = await catchApiError(apiPost('/api/trips', {}))
    expect(error.kind).toBe('validation')
    expect(error.fieldErrors.budget).toEqual(['Input should be greater than or equal to 0'])
    expect(error.fieldErrors[FORM_ERROR_KEY]).toEqual(['end_date must not be before start_date'])
    expect(error.message).toContain('budget: Input should be greater than or equal to 0')
    expect(error.message).toContain('end_date must not be before start_date')
  })

  it('preserves a specific 422 detail for unsupported destinations', async () => {
    mockFetchResponse(422, { detail: 'Destination is not supported' })
    const error = await catchApiError(apiPost('/api/budget/v1/estimate', {}))
    expect(error.kind).toBe('validation')
    expect(error.message).toBe('Destination is not supported')
  })

  it('explains a network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    const error = await catchApiError(apiGet('/api/trips'))
    expect(error.status).toBe(0)
    expect(error.kind).toBe('network')
    expect(error.message).toMatch(/could not reach the server/i)
  })

  it('reports other server errors', async () => {
    mockFetchResponse(500)
    const error = await catchApiError(apiGet('/api/trips'))
    expect(error.kind).toBe('server')
    expect(error.message).toContain('500')
  })
})

describe('parseValidationErrors', () => {
  it('puts errors for list items under the list field', () => {
    expect(
      parseValidationErrors({ detail: [{ loc: ['body', 'interests', 0], msg: 'Input should be a valid string' }] }),
    ).toEqual({ interests: ['Input should be a valid string'] })
  })

  it('returns no errors for an unexpected body', () => {
    expect(parseValidationErrors('Internal Server Error')).toEqual({})
  })
})
