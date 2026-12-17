import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useEffect, useState, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TripRead, UserRead } from '../../api/client'
import { CurrentUserContext } from '../../components/RequireAuth/currentUser'
import { TripDetailPage } from '../../pages/TripDetailPage'
import { OTHER_TEST_USER, TEST_USER, makeTestTrip } from '../../test/tripHost'
import { BudgetPage } from './BudgetPage'

const original = makeTestTrip()
const otherTrip = makeTestTrip({ id: 8, destination: 'Ipoh', origin: 'Penang' })
let switchAccount: (user: UserRead) => void

function Account({ children }: { children: ReactNode }) {
  const [user, setUser] = useState(TEST_USER)
  useEffect(() => rememberAccount(setUser), [])
  return <CurrentUserContext.Provider value={user}>{children}</CurrentUserContext.Provider>
}

function rememberAccount(setUser: (user: UserRead) => void) {
  switchAccount = setUser
}

function SwitchTrip() {
  const navigate = useNavigate()
  return <button onClick={() => navigate('/trips/8/budget')}>Open another trip</button>
}

function respond(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status })
}

function mount(options?: { strict?: boolean }) {
  const tree = <Account><MemoryRouter initialEntries={['/trips/7/budget']}>
    <Routes><Route path="/trips/:tripId" element={<TripDetailPage />}>
      <Route path="budget" element={<BudgetPage />} /><Route path="journal" element={<p>Journal page</p>} />
    </Route></Routes><SwitchTrip />
  </MemoryRouter></Account>
  return render(options?.strict ? <StrictMode>{tree}</StrictMode> : tree)
}

afterEach(() => vi.unstubAllGlobals())

describe('budget in the trip route', () => {
  it('updates the shared header and keeps saved details across sections', async () => {
    let trip: TripRead = original
    vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
      if (path === '/api/trips/7' && options?.method === 'PATCH') {
        trip = { ...trip, ...JSON.parse(String(options.body)), updated_at: '2026-12-16T12:00:00Z' }
        return respond(trip)
      }
      if (path === '/api/trips/7') return respond(trip)
      return respond({ detail: 'Not found' }, 404)
    }))
    const user = userEvent.setup()
    mount()
    const origin = await screen.findByLabelText('Origin')
    await user.clear(origin); await user.type(origin, 'Ipoh')
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: '2026-12-21' } })
    await user.clear(screen.getByLabelText('Trip duration (days)'))
    await user.type(screen.getByLabelText('Trip duration (days)'), '4')
    await user.click(screen.getByRole('button', { name: 'Change destination' }))
    await user.click(screen.getByRole('option', { name: /Ipoh/ }))
    await user.click(screen.getByRole('button', { name: 'Save trip details' }))
    const summary = screen.getByRole('list', { name: 'Trip summary' })
    expect(await within(summary).findByText('From Ipoh')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Ipoh' })).toBeInTheDocument()
    expect(await screen.findByText(/Trip details saved/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Journal' }))
    expect(await screen.findByText('Journal page')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Budget' }))
    expect(await screen.findByLabelText('Origin')).toHaveValue('Ipoh')
    expect(screen.getByText('Ipoh', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getByLabelText('Departure date')).toHaveValue('2026-12-21')
    expect(screen.getByLabelText('Trip duration (days)')).toHaveValue(4)
    expect(screen.getByText('2026-12-24')).toBeInTheDocument()
  })

  it('retains input and the previous shared trip after a failed save', async () => {
    vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
      if (path === '/api/trips/7') return options?.method === 'PATCH'
        ? respond({ detail: 'Save failed' }, 500) : respond(original)
      return respond({ detail: 'Not found' }, 404)
    }))
    const user = userEvent.setup()
    mount()
    const origin = await screen.findByLabelText('Origin')
    await user.clear(origin); await user.type(origin, 'Ipoh')
    await user.click(screen.getByRole('button', { name: 'Save trip details' }))
    expect(await screen.findByText('Save failed')).toHaveAttribute('role', 'alert')
    expect(origin).toHaveValue('Ipoh')
    expect(within(screen.getByRole('list', { name: 'Trip summary' })).getByText('From Kuala Lumpur')).toBeInTheDocument()
  })

  it('ignores a late save after changing trips or accounts', async () => {
    let resolveSave: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
      if (options?.method === 'PATCH') return new Promise<Response>((resolve) => { resolveSave = resolve })
      if (path === '/api/trips/7') return respond(original)
      if (path === '/api/trips/8') return respond(otherTrip)
      return respond({ detail: 'Not found' }, 404)
    }))
    const user = userEvent.setup()
    mount()
    await screen.findByLabelText('Origin')
    await user.click(screen.getByRole('button', { name: 'Save trip details' }))
    await user.click(screen.getByRole('button', { name: 'Open another trip' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Ipoh' })).toBeInTheDocument()
    await act(async () => { switchAccount(OTHER_TEST_USER); resolveSave(respond({ ...original, destination: 'Kuching' })) })
    expect(screen.getByRole('heading', { level: 1, name: 'Ipoh' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Kuching' })).not.toBeInTheDocument()
  })

  it('blocks stale MYR snapshot on 409, reloads the USD trip, and requires manual USD input', async () => {
    const myrSnapshot = {
      estimate_id: 12,
      trip_id: 7,
      currency: 'MYR',
      budget: 1500,
      transport: {
        amount: 240, amount_status: 'available', is_estimate: false,
        source: 'user_input', retrieved_at: '2026-11-09T02:00:00Z',
        details: 'Whole-party return transportation total entered by the user.',
      },
      accommodation: {
        amount: 720, amount_status: 'available', nights: 4, rooms: 1,
        price_per_night: 180, price_per_night_status: 'available', is_estimate: false,
        source: 'user_input', retrieved_at: '2026-11-09T02:00:00Z',
        location: null, location_status: 'unavailable',
      },
      total: 960, total_status: 'available', difference: 540, difference_status: 'available',
      over_budget: false, over_budget_status: 'available', is_estimate: false,
      estimated_at: '2026-11-09T02:00:00Z',
      input_snapshot: {
        trip: {
          id: 7, origin: original.origin, destination: original.destination,
          start_date: original.start_date, end_date: original.end_date,
          travellers: original.travellers, budget: original.budget, currency: 'MYR',
          interests: ['nature'], request_text: original.request_text,
          timezone: 'Asia/Kuala_Lumpur', updated_at: original.updated_at,
        },
        transport_mode: 'train', transport_price: 240, accommodation_price_per_night: 180, rooms: 1,
      },
      calculation_version: 'budget-v1',
    }
    let serverTrip: TripRead = original
    let latestSnapshot = myrSnapshot
    const estimateBodies: Record<string, unknown>[] = []
    let recommendationCalls = 0

    vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
      if (path === '/api/trips/7') return respond(serverTrip)
      if (path === '/api/budget/v1/7' && (!options?.method || options.method === 'GET')) return respond(latestSnapshot)
      if (path === '/api/budget/v1/7/expenses') return respond([])
      if (path === '/api/budget/v1/7/plan') return respond({ detail: 'Budget plan not found' }, 404)
      if (path === '/api/budget/v1/7/summary') {
        return respond({
          trip_id: 7, currency: serverTrip.currency, total_income: 0, total_expenses: 0,
          travel_expenses: 0, accommodation_expenses: 0, other_expenses: 0,
          travel_remaining: { amount: null, amount_status: 'unavailable' },
          accommodation_remaining: { amount: null, amount_status: 'unavailable' },
          other_remaining: { amount: null, amount_status: 'unavailable' },
          excluded_entry_count: 0,
        })
      }
      if (path === '/api/budget/v1/estimate' && options?.method === 'POST') {
        const body = JSON.parse(String(options.body)) as Record<string, unknown>
        estimateBodies.push(body)
        if (body.expected_currency !== serverTrip.currency) {
          return respond({ detail: 'Trip currency changed. Reload the trip before saving.' }, 409)
        }
        latestSnapshot = {
          ...myrSnapshot,
          estimate_id: 13,
          currency: serverTrip.currency,
          transport: { ...myrSnapshot.transport, amount: Number(body.transport_price) },
          accommodation: {
            ...myrSnapshot.accommodation,
            amount: null as unknown as number,
            amount_status: 'unavailable',
            price_per_night: null as unknown as number,
            price_per_night_status: 'unavailable',
            is_estimate: true,
            source: 'unconfigured',
          },
          total: null as unknown as number,
          total_status: 'unavailable',
          difference: null as unknown as number,
          difference_status: 'unavailable',
          over_budget: null as unknown as boolean,
          over_budget_status: 'unavailable',
          is_estimate: true,
          input_snapshot: {
            ...myrSnapshot.input_snapshot,
            trip: { ...myrSnapshot.input_snapshot.trip, currency: serverTrip.currency, updated_at: serverTrip.updated_at },
            transport_price: body.transport_price as number,
            accommodation_price_per_night: null as unknown as number,
          },
        }
        return respond(latestSnapshot)
      }
      if (path.startsWith('/api/budget/v1/recommendations/')) {
        recommendationCalls += 1
        return respond({
          trip_id: 7, methods: ['flight', 'train'], status: 'unavailable', items: [],
          source: 'unconfigured', retrieved_at: '2026-11-09T02:00:00Z',
          reason: 'No provider is configured.', budget: null, budget_status: 'unavailable',
          currency: serverTrip.currency,
        })
      }
      return respond({ detail: 'Not found' }, 404)
    }))

    const user = userEvent.setup()
    mount()

    const fareInput = await screen.findByLabelText('Return fare for everyone')
    await waitFor(() => expect(fareInput).toHaveValue(240))

    // Another session updates the trip currency to USD before submission.
    serverTrip = { ...original, currency: 'USD', updated_at: '2026-12-16T15:00:00Z' }

    await user.clear(fareInput)
    await user.type(fareInput, '300')
    await user.click(screen.getByRole('button', { name: 'Generate plan' }))

    expect(await screen.findByText('Trip currency changed. Reload the trip before saving.')).toHaveAttribute('role', 'alert')
    expect(screen.getByText(/Reloading the trip will discard unsaved price inputs/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate plan' })).toBeDisabled()
    expect(estimateBodies).toHaveLength(1)
    expect(estimateBodies[0]).toMatchObject({ transport_price: 300, expected_currency: 'MYR' })
    expect(recommendationCalls).toBe(0)

    // Confirm reload: shared header updates to USD, historical MYR snapshot remains visible, price fields clear.
    await user.click(screen.getByRole('button', { name: 'Reload trip' }))
    const tripSummary = screen.getByRole('list', { name: 'Trip summary' })
    expect(await within(tripSummary).findByText(/USD\s*1,200\.00 limit/)).toBeInTheDocument()
    expect(screen.getByText(/Saved .* · MYR ·/)).toBeInTheDocument()
    expect(screen.getByLabelText('Return fare for everyone')).toHaveValue(null)
    expect(screen.getByLabelText('Accommodation per room, per night')).toHaveValue(null)
    expect(estimateBodies).toHaveLength(1)
    expect(recommendationCalls).toBe(0)

    // Only after entering USD 60 and clicking Generate plan does a USD request fire.
    await user.type(screen.getByLabelText('Return fare for everyone'), '60')
    await user.click(screen.getByRole('button', { name: 'Generate plan' }))

    expect(await screen.findByText(/Saved .* · USD ·/)).toBeInTheDocument()
    expect(estimateBodies).toHaveLength(2)
    expect(estimateBodies[1]).toMatchObject({
      trip_id: 7,
      transport_mode: 'train',
      transport_price: 60,
      accommodation_price_per_night: null,
      rooms: 1,
      expected_currency: 'USD',
    })
  })

  it('blocks stale MYR snapshot on 409 under StrictMode, stops loading, reloads the USD trip, and requires manual USD input', async () => {
    const myrSnapshot = {
      estimate_id: 12,
      trip_id: 7,
      currency: 'MYR',
      budget: 1500,
      transport: {
        amount: 240, amount_status: 'available', is_estimate: false,
        source: 'user_input', retrieved_at: '2026-11-09T02:00:00Z',
        details: 'Whole-party return transportation total entered by the user.',
      },
      accommodation: {
        amount: 720, amount_status: 'available', nights: 4, rooms: 1,
        price_per_night: 180, price_per_night_status: 'available', is_estimate: false,
        source: 'user_input', retrieved_at: '2026-11-09T02:00:00Z',
        location: null, location_status: 'unavailable',
      },
      total: 960, total_status: 'available', difference: 540, difference_status: 'available',
      over_budget: false, over_budget_status: 'available', is_estimate: false,
      estimated_at: '2026-11-09T02:00:00Z',
      input_snapshot: {
        trip: {
          id: 7, origin: original.origin, destination: original.destination,
          start_date: original.start_date, end_date: original.end_date,
          travellers: original.travellers, budget: original.budget, currency: 'MYR',
          interests: ['nature'], request_text: original.request_text,
          timezone: 'Asia/Kuala_Lumpur', updated_at: original.updated_at,
        },
        transport_mode: 'train', transport_price: 240, accommodation_price_per_night: 180, rooms: 1,
      },
      calculation_version: 'budget-v1',
    }
    let serverTrip: TripRead = original
    let latestSnapshot = myrSnapshot
    const estimateBodies: Record<string, unknown>[] = []

    vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
      const method = options?.method ?? 'GET'
      if (path === '/api/trips/7' && method === 'GET') return respond(serverTrip)
      if (path === '/api/budget/v1/7' && method === 'GET') return respond(latestSnapshot)
      if (path === '/api/budget/v1/7/expenses' && method === 'GET') return respond([])
      if (path === '/api/budget/v1/7/plan' && method === 'GET') return respond({ detail: 'Budget plan not found' }, 404)
      if (path === '/api/budget/v1/7/summary' && method === 'GET') {
        return respond({
          trip_id: 7, currency: serverTrip.currency, total_income: 0, total_expenses: 0,
          travel_expenses: 0, accommodation_expenses: 0, other_expenses: 0,
          travel_remaining: { amount: null, amount_status: 'unavailable' },
          accommodation_remaining: { amount: null, amount_status: 'unavailable' },
          other_remaining: { amount: null, amount_status: 'unavailable' },
          excluded_entry_count: 0,
        })
      }
      if (path === '/api/budget/v1/estimate' && method === 'POST') {
        const body = JSON.parse(String(options?.body)) as Record<string, unknown>
        estimateBodies.push(body)
        if (body.expected_currency !== serverTrip.currency) {
          return respond({ detail: 'Trip currency changed. Reload the trip before saving.' }, 409)
        }
        latestSnapshot = {
          ...myrSnapshot,
          estimate_id: 13,
          currency: serverTrip.currency,
          transport: { ...myrSnapshot.transport, amount: Number(body.transport_price) },
          accommodation: {
            ...myrSnapshot.accommodation,
            amount: null as unknown as number,
            amount_status: 'unavailable',
            price_per_night: null as unknown as number,
            price_per_night_status: 'unavailable',
            is_estimate: true,
            source: 'unconfigured',
          },
          total: null as unknown as number,
          total_status: 'unavailable',
          difference: null as unknown as number,
          difference_status: 'unavailable',
          over_budget: null as unknown as boolean,
          over_budget_status: 'unavailable',
          is_estimate: true,
          input_snapshot: {
            ...myrSnapshot.input_snapshot,
            trip: { ...myrSnapshot.input_snapshot.trip, currency: serverTrip.currency, updated_at: serverTrip.updated_at },
            transport_price: body.transport_price as number,
            accommodation_price_per_night: null as unknown as number,
          },
        }
        return respond(latestSnapshot)
      }
      if (path.startsWith('/api/budget/v1/recommendations/') && method === 'POST') {
        return respond({
          trip_id: 7, methods: ['flight', 'train'], status: 'unavailable', items: [],
          source: 'unconfigured', retrieved_at: '2026-11-09T02:00:00Z',
          reason: 'No provider is configured.', budget: null, budget_status: 'unavailable',
          currency: serverTrip.currency,
        })
      }
      return respond({ detail: 'Not found' }, 404)
    }))

    const user = userEvent.setup()
    mount({ strict: true })

    const fareInput = await screen.findByLabelText('Return fare for everyone')
    await waitFor(() => expect(fareInput).toHaveValue(240))

    serverTrip = { ...original, currency: 'USD', updated_at: '2026-12-16T15:00:00Z' }

    await user.clear(fareInput)
    await user.type(fareInput, '300')
    await user.click(screen.getByRole('button', { name: 'Generate plan' }))

    expect(await screen.findByText('Trip currency changed. Reload the trip before saving.')).toHaveAttribute('role', 'alert')
    const reloadButton = screen.getByRole('button', { name: 'Reload trip' })
    expect(reloadButton).toBeEnabled()
    const generateAfterConflict = screen.getByRole('button', { name: 'Generate plan' })
    expect(generateAfterConflict).not.toHaveAttribute('aria-busy', 'true')
    expect(generateAfterConflict).toBeDisabled()
    expect(estimateBodies).toHaveLength(1)

    await user.click(reloadButton)
    const tripSummary = screen.getByRole('list', { name: 'Trip summary' })
    expect(await within(tripSummary).findByText(/USD\s*1,200\.00 limit/)).toBeInTheDocument()
    expect(screen.getByText(/Saved .* · MYR ·/)).toBeInTheDocument()
    expect(screen.getByLabelText('Return fare for everyone')).toHaveValue(null)
    expect(screen.getByLabelText('Accommodation per room, per night')).toHaveValue(null)
    expect(estimateBodies).toHaveLength(1)

    await user.type(screen.getByLabelText('Return fare for everyone'), '60')
    await user.click(screen.getByRole('button', { name: 'Generate plan' }))

    expect(await screen.findByText(/Saved .* · USD ·/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate plan' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Generate plan' })).not.toHaveAttribute('aria-busy', 'true')
    expect(estimateBodies).toHaveLength(2)
    expect(estimateBodies[1]).toMatchObject({
      trip_id: 7,
      transport_mode: 'train',
      transport_price: 60,
      accommodation_price_per_night: null,
      rooms: 1,
      expected_currency: 'USD',
    })
  })
})
