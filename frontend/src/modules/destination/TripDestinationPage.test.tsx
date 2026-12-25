import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AnalyzeResponse } from '../../api/client'
import { tripCreatedState } from '../../pages/tripCreateOrigin'
import { useUpdateCurrentTrip } from '../../pages/tripContext'
import { makeTestTrip, renderInTripHost } from '../../test/tripHost'
import { analyzeRequest } from './destinationAnalysis'
import { TripDestinationPage } from './TripDestinationPage'

function analysis(culture: number | null, nature: number | null, total: number | null): AnalyzeResponse {
  const factor = (name: string, score: number | null) => ({
    name,
    weight: 0.5,
    normalized_score: score,
    status: score === null ? ('unavailable' as const) : ('available' as const),
    source: score === null ? null : 'TAOAS attraction catalogue',
    retrieved_at: score === null ? null : '2026-12-01T00:00:00Z',
    explanation: score === null ? 'The attraction catalog has no places for Penang.' : 'Catalogue places.',
  })
  return {
    trip_id: 7,
    destination: 'Penang',
    total_score: total,
    factors: [factor('cultural_sites', culture), factor('natural_attractions', nature)],
  } as AnalyzeResponse
}

type Pending = { resolve: (response: Response) => void }

/** Stub the backend; analyze answers with `answer`, or waits when `hold` is given. */
function stubBackend(answer: () => Response, hold?: Pending[]) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/destination/analyze' && init?.method === 'POST') {
      if (hold) {
        return new Promise<Response>((resolve) => hold.push({ resolve }))
      }
      return answer()
    }
    return new Response('{"detail":"Not found"}', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const ok = (body: unknown) => () => new Response(JSON.stringify(body), { status: 200 })

function LocationState() {
  const location = useLocation()
  return <p data-testid="state">{JSON.stringify(location.state)}</p>
}

afterEach(() => vi.unstubAllGlobals())

describe('analyzeRequest', () => {
  it('sends only the two catalogue factors, adding up to 1', () => {
    expect(analyzeRequest(7, 50)).toEqual({
      trip_id: 7,
      factors: [
        { name: 'cultural_sites', weight: 0.5 },
        { name: 'natural_attractions', weight: 0.5 },
      ],
    })
    expect(analyzeRequest(7, 70).factors.map((factor) => factor.weight)).toEqual([0.7, 0.3])
    expect(analyzeRequest(7, 0).factors.map((factor) => factor.weight)).toEqual([0, 1])
    expect(analyzeRequest(7, 100).factors.map((factor) => factor.weight)).toEqual([1, 0])
  })
})

describe('TripDestinationPage', () => {
  it('updates only the chosen destination after confirmation and allows retry', async () => {
    const trip = makeTestTrip({ origin: 'China', request_text: 'Street food' })
    const writes: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/destination/consult') return ok({
        reply: 'Done', goal_status: 'confirmed', analysis_status: 'complete', overall_score: 80,
        goal_analyses: [{ goal: 'Food', status: 'scored', score: 80, explanation: 'Markets' }],
        factor_analyses: [], trip_info: trip,
      })()
      if (path === '/api/destination/consult/compare') return ok({
        original_score: 80, original_score_status: 'available', compared_count: 2, skipped_count: 0,
        ranked: ['Langkawi', 'Kuching'].map((destination, i) => ({ destination, score: 95 - i, goals: [], factors: [] })),
      })()
      if (path === '/api/trips/7' && init?.method === 'PATCH') {
        writes.push(JSON.parse(String(init.body)))
        if (writes.length === 1) return new Response('{}', { status: 500 })
        return ok({ ...trip, destination: 'Kuching' })()
      }
      return ok({ translations: [] })()
    }))
    renderInTripHost(<TripDestinationPage />, { section: 'destination', trip })
    await userEvent.click(screen.getByText('Check trip goals'))
    await userEvent.click(await screen.findByText('Compare destinations'))
    const choose = await screen.findByText('Choose Langkawi')
    const dialog = screen.getByRole<HTMLDialogElement>('dialog', { hidden: true })
    dialog.showModal = () => { dialog.open = true }
    dialog.close = () => { dialog.open = false }
    await userEvent.click(choose)
    await userEvent.click(screen.getByText('Cancel change'))
    expect(dialog.open).toBe(false)
    await userEvent.click(screen.getByText('Choose Kuching'))
    expect(dialog).toHaveTextContent('Penang → Kuching')
    expect(writes).toEqual([])
    await userEvent.click(screen.getByText('Confirm change'))
    expect(await screen.findByText(/Could not confirm/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Penang' })).toBeInTheDocument()
    await userEvent.click(screen.getByText('Confirm change'))
    expect(await screen.findByText('Destination updated to Kuching.')).toBeInTheDocument()
    expect(writes).toEqual([{ destination: 'Kuching' }, { destination: 'Kuching' }])
    expect(screen.queryByText('Overall suitability')).toBeNull()
    expect(screen.getByText('Check trip goals')).toBeInTheDocument()
  })

  it('saves the exact grouped optimization plan, including confirmed dates', async () => {
    const trip = makeTestTrip()
    const writes: unknown[] = []
    const plans = ['Langkawi', 'Kuching'].map((destination, i) => ({
      destination, focus_goal: ['Beach', 'Food'][i], overall_score: 90 - i,
      start_date: '2027-01-01', end_date: '2027-01-03', changes: [], goal_score_changes: [],
      factor_analyses: [], improvements: [], tradeoffs: [],
    }))
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/destination/consult') return ok({
        reply: 'Done', goal_status: 'confirmed', analysis_status: 'complete', overall_score: 20,
        goal_analyses: [{ goal: 'Beach', status: 'scored', score: 20, explanation: 'Limited' }],
        factor_analyses: [], trip_info: trip,
      })()
      if (path.endsWith('/alternatives')) return ok({ plans, unresolved_low_score_goals: [] })()
      if (path === '/api/trips/7' && init?.method === 'PATCH') {
        const patch = JSON.parse(String(init.body))
        writes.push(patch)
        return ok({ ...trip, ...patch })()
      }
      return ok({ translations: [] })()
    }))
    renderInTripHost(<TripDestinationPage />, { section: 'destination', trip })
    await userEvent.click(screen.getByText('Check trip goals'))
    await userEvent.click(await screen.findByText('Keep and optimize'))
    await userEvent.click(await screen.findByText('Suggest date changes'))
    const dialog = screen.getByRole<HTMLDialogElement>('dialog', { hidden: true })
    dialog.showModal = () => { dialog.open = true }
    dialog.close = () => { dialog.open = false }
    await userEvent.click((await screen.findAllByText('Use this plan'))[1])
    expect(dialog).toHaveTextContent('Penang → Kuching')
    expect(dialog).toHaveTextContent('2027')
    expect(writes).toEqual([])
    await userEvent.click(screen.getByText('Confirm change'))
    expect(await screen.findByText('Trip updated.')).toBeInTheDocument()
    expect(writes).toEqual([{ destination: 'Kuching', start_date: '2027-01-01', end_date: '2027-01-03' }])
  })

  it.each([
    { destination: 'Kuching', start_date: '2027-01-01', end_date: '2027-01-03' },
    { destination: 'Kuching' },
    { start_date: '2026-12-19' },
    { end_date: '2026-12-25' },
  ])('rejects a conflicting second turn before comparison and allows retry: %o', async (conflict) => {
    const trip = makeTestTrip({ origin: 'China', request_text: 'Street food' })
    let turn = 0
    const unexpected: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/destination/factors') return ok({ factors: [] })()
      if (path === '/api/destination/translate') return ok({ translations: [] })()
      if (path !== '/api/destination/consult') {
        unexpected.push(`${init?.method} ${path}`)
        throw new Error(path)
      }
      turn++
      if (turn === 1) return ok({ reply: 'Confirm', goal_status: 'ready_for_confirmation',
        goals: ['Street food'], trip_info: trip })()
      return ok({ reply: 'Done', goal_status: 'confirmed', analysis_status: 'complete', overall_score: 85,
        goal_analyses: [{ goal: 'Street food', status: 'scored', score: 85,
          explanation: turn === 2 ? 'Wrong market' : 'Penang markets' }],
        factor_analyses: [], trip_info: turn === 2 ? conflict : { ...trip, destination: 'Penang, Malaysia' } })()
    }))
    renderInTripHost(<TripDestinationPage />, { section: 'destination', trip })
    await userEvent.click(screen.getByText('Check trip goals'))
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm goals' }))
    expect(await screen.findByText(/does not match your saved destination/)).toBeInTheDocument()
    expect(screen.queryByText('Overall suitability')).toBeNull()
    expect(screen.queryByText('Compare destinations')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Confirm goals' }))
    expect(await screen.findByText('Compare destinations')).toBeInTheDocument()
    expect(unexpected).toEqual([])
  })

  it('checks saved goals with the assistant without creating a second trip', async () => {
    const requests: RequestInit[] = []
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/destination/factors') return ok({ factors: [] })()
      if (path === '/api/destination/translate') return ok({ translations: [] })()
      if (path !== '/api/destination/consult' || !init) throw new Error(path)
      requests.push(init)
      return ok(requests.length === 1
        ? { reply: 'Confirm', goal_status: 'ready_for_confirmation', goals: ['Street food'], trip_info: {} }
        : { reply: 'Done', goal_status: 'confirmed', analysis_status: 'complete', overall_score: 85,
            goal_analyses: [{ goal: 'Street food', status: 'scored', score: 85, explanation: 'Night markets' }],
            factor_analyses: [], trip_info: {} })()
    }))
    renderInTripHost(<TripDestinationPage />, {
      section: 'destination', trip: makeTestTrip({ origin: 'China', request_text: 'Street food' }),
    })
    await userEvent.click(screen.getByRole('button', { name: 'Check trip goals' }))
    await screen.findByRole('button', { name: 'Confirm goals' })
    expect(requests).toHaveLength(1)
    expect(screen.queryByLabelText(/Nationality|Departure city|Departure country|Destination in Malaysia/)).toBeNull()
    expect(screen.queryByText('Submitted trip details')).toBeNull()
    const content = JSON.parse(String(requests[0].body)).messages[0].content
    for (const value of ['China', 'Penang', '2026-12-18', '2026-12-20', 'culture, nature, Street food']) {
      expect(content).toContain(value)
    }
    expect(content).not.toMatch(/Nationality|Origin city/)
    await userEvent.click(screen.getByRole('button', { name: 'Modify goals' }))
    expect(screen.getByLabelText('Goals')).toHaveValue('Street food')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm goals' }))
    expect(await screen.findByText('Overall suitability')).toBeInTheDocument()
    expect(requests).toHaveLength(2)
    for (const request of requests) {
      expect(JSON.parse(String(request.body))).not.toHaveProperty('nationality_country')
      expect(JSON.parse(String(request.body))).toMatchObject({
        mode: 'planning', selected_factors: ['weather', 'safety_news'],
      })
    }
    expect(screen.queryByText('Review trip details')).not.toBeInTheDocument()
  })

  it('waits for missing goals to be added in the trip without showing another form', () => {
    const fetchMock = stubBackend(ok({}))
    renderInTripHost(<TripDestinationPage />, {
      section: 'destination', trip: makeTestTrip({ interests: [], request_text: null }),
    })
    expect(screen.getByText(/Complete the departure location/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Check trip goals' })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('discards previous goals and sends the latest details when the same trip changes', async () => {
    function SaveTrip() {
      const update = useUpdateCurrentTrip()
      return <button onClick={() => update(makeTestTrip({
        origin: 'China', destination: 'Langkawi', start_date: '2026-12-22', end_date: '2026-12-24',
        interests: ['beach'], request_text: 'Island hopping, seafood',
      }))}>Save trip</button>
    }
    const requests: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
      expect(path).toBe('/api/destination/consult')
      requests.push(String(init.body))
      return ok({ reply: 'Confirm', goal_status: 'ready_for_confirmation', goals: ['Beach'], trip_info: {} })()
    }))
    renderInTripHost(<><SaveTrip /><TripDestinationPage /></>, { section: 'destination' })
    await userEvent.click(screen.getByRole('button', { name: 'Check trip goals' }))
    await screen.findByRole('button', { name: 'Confirm goals' })
    await userEvent.click(screen.getByRole('button', { name: 'Save trip' }))
    expect(screen.queryByRole('button', { name: 'Confirm goals' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Check trip goals' }))
    await screen.findByRole('button', { name: 'Confirm goals' })
    expect(requests).toHaveLength(2)
    expect(JSON.parse(requests[1]).messages).toHaveLength(1)
    for (const value of ['China', 'Langkawi', '2026-12-22', '2026-12-24', 'beach, Island hopping, seafood']) {
      expect(requests[1]).toContain(value)
    }
    expect(requests[1]).not.toMatch(/Penang|Kuala Lumpur|nationality_country/)
  })

  it('shows the saved trip without calling any service', () => {
    const fetchMock = stubBackend(ok({}))
    renderInTripHost(<TripDestinationPage />, {
      section: 'destination',
      trip: makeTestTrip({ request_text: 'Street food at night' }),
    })
    expect(screen.getByRole('heading', { name: 'Penang' })).toBeInTheDocument()
    expect(screen.getByText('Kuala Lumpur')).toBeInTheDocument()
    expect(screen.getByText('culture, nature')).toBeInTheDocument()
    expect(screen.getByText('Street food at night')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says "Trip saved" once after creating, then clears the hand-over', () => {
    stubBackend(ok({}))
    renderInTripHost(
      <>
        <TripDestinationPage />
        <LocationState />
      </>,
      { section: 'destination', routeState: tripCreatedState() },
    )
    expect(screen.getByRole('status')).toHaveTextContent('Trip saved')
    expect(screen.getByTestId('state')).toHaveTextContent('null')
    // Still shown on this visit after the state is cleared.
    expect(screen.getByRole('status')).toHaveTextContent('Trip saved')
  })

  it('checks the destination only when asked, with a 50/50 default', async () => {
    const fetchMock = stubBackend(ok(analysis(0.8, 0.4, 0.6)))
    renderInTripHost(<TripDestinationPage />, { section: 'destination' })
    expect(fetchMock).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Check destination' }))
    const body = JSON.parse(fetchMock.mock.calls[0][1]!.body as string)
    expect(body).toEqual(analyzeRequest(7, 50))
    expect(await screen.findByText('60%')).toBeInTheDocument()
    expect(screen.getByText('80%')).toBeInTheDocument()
    expect(screen.getByText('40%')).toBeInTheDocument()
    expect(screen.getAllByText(/Source: TAOAS attraction catalogue/)).toHaveLength(2)
  })

  it('sends the chosen balance and marks an older result as out of date', async () => {
    const fetchMock = stubBackend(ok(analysis(0.8, 0.4, 0.68)))
    renderInTripHost(<TripDestinationPage />, { section: 'destination' })
    const slider = screen.getByLabelText('Culture and nature balance')
    fireEvent.change(slider, { target: { value: '70' } })
    expect(screen.getByText('Culture 70%')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Check destination' }))
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toEqual(analyzeRequest(7, 70))
    expect(await screen.findByText('68%')).toBeInTheDocument()

    fireEvent.change(slider, { target: { value: '30' } })
    expect(screen.getByRole('status')).toHaveTextContent('Check again to update the score')
    expect(screen.getByRole('button', { name: 'Check destination' })).toBeInTheDocument()
  })

  it('tells "No data" apart from a real score of 0', async () => {
    stubBackend(ok(analysis(0, null, 0)))
    renderInTripHost(<TripDestinationPage />, { section: 'destination' })
    await userEvent.click(screen.getByRole('button', { name: 'Check destination' }))
    expect(await screen.findAllByText('0%')).toHaveLength(2) // total and Culture
    expect(screen.getByText('No data')).toBeInTheDocument() // Nature
  })

  it('keeps planning possible when the check fails', async () => {
    stubBackend(() => new Response('{"detail":"Service unavailable"}', { status: 503 }))
    renderInTripHost(<TripDestinationPage />, { section: 'destination' })
    await userEvent.click(screen.getByRole('button', { name: 'Check destination' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You can continue planning without it')
    expect(screen.getByRole('button', { name: 'Check destination' })).toBeEnabled()
  })

  it('marks an answer as out of date when the balance moved while it was running', async () => {
    const held: Pending[] = []
    stubBackend(ok({}), held)
    renderInTripHost(<TripDestinationPage />, { section: 'destination' })
    await userEvent.click(screen.getByRole('button', { name: 'Check destination' }))
    expect(screen.getByRole('button', { name: /Check destination/ })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Culture and nature balance'), { target: { value: '100' } })
    await act(async () => held[0].resolve(new Response(JSON.stringify(analysis(0.2, 0.2, 0.2)), { status: 200 })))
    expect(screen.getByText('for Culture 50% · Nature 50%')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Check again to update the score')
  })

  it('ignores an answer for another trip', async () => {
    stubBackend(ok({ ...analysis(0.9, 0.9, 0.9), trip_id: 8 }))
    renderInTripHost(<TripDestinationPage />, { section: 'destination' })
    await userEvent.click(screen.getByRole('button', { name: 'Check destination' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('another trip')
    expect(screen.queryByText('90%')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check destination' })).toBeEnabled()
  })

  it('does not offer the check for a destination outside the list', () => {
    const fetchMock = stubBackend(ok({}))
    renderInTripHost(<TripDestinationPage />, {
      section: 'destination',
      trip: makeTestTrip({ destination: 'Bali' }),
    })
    expect(screen.getByRole('note')).toHaveTextContent('“Bali” is not in the Malaysian destination list')
    expect(screen.queryByRole('button', { name: 'Check destination' })).not.toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('links to the travel assistant for goal checks and comparisons', () => {
    stubBackend(ok({}))
    renderInTripHost(<TripDestinationPage />, {
      section: 'destination',
      extraRoutes: <Route path="/destination" element={<p>Assistant</p>} />,
    })
    expect(screen.getByRole('link', { name: 'Ask the travel assistant' })).toHaveAttribute('href', '/destination')
  })
})
