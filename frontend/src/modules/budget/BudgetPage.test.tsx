import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import type { TripRead } from '../../api/client'
import { BudgetPage } from './BudgetPage'

const baseTrip: TripRead = {
  id: 7, user_id: 1, origin: 'Kuala Lumpur', destination: 'Penang', start_date: '2026-12-01', end_date: '2026-12-05',
  travellers: 2, budget: 1500, currency: 'MYR', interests: ['nature'], request_text: 'A relaxed nature trip',
  created_at: '2026-11-09T01:00:00Z', updated_at: '2026-11-09T01:30:00Z',
}

const contextState = vi.hoisted(() => ({
  trip: null as unknown as TripRead,
  updateTrip: vi.fn(),
}))

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))

vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()), apiGet: api.get, apiPost: api.post,
}))
vi.mock('../../pages/tripContext', () => ({
  useUpdateCurrentTrip: () => contextState.updateTrip,
  useCurrentTrip: () => contextState.trip,
}))

const estimate = {
  estimate_id: 12,
  trip_id: 7,
  currency: 'MYR',
  budget: 1500,
  transport: {
    amount: null,
    amount_status: 'unavailable' as const,
    is_estimate: true,
    source: 'unconfigured',
    retrieved_at: '2026-11-09T02:00:00Z',
    details: 'No flight fare provider is configured.',
  },
  accommodation: {
    amount: null,
    amount_status: 'unavailable' as const,
    nights: 4,
    rooms: 1,
    price_per_night: null,
    price_per_night_status: 'unavailable' as const,
    is_estimate: true,
    source: 'unconfigured',
    retrieved_at: '2026-11-09T02:00:00Z',
    location: null,
    location_status: 'unavailable' as const,
  },
  total: null,
  total_status: 'unavailable' as const,
  difference: null,
  difference_status: 'unavailable' as const,
  over_budget: null,
  over_budget_status: 'unavailable' as const,
  is_estimate: true,
  estimated_at: '2026-11-09T02:00:00Z',
  input_snapshot: {
    trip: {
      id: 7,
      origin: 'Kuala Lumpur',
      destination: 'Penang',
      start_date: '2026-12-01',
      end_date: '2026-12-05',
      travellers: 2,
      budget: 1500,
      currency: 'MYR',
      interests: [],
      request_text: null,
      timezone: 'Asia/Kuala_Lumpur',
      updated_at: '2026-11-09T01:30:00Z',
    },
    transport_mode: 'flight',
    transport_price: null,
    accommodation_price_per_night: null,
    rooms: 1,
  },
  calculation_version: 'budget-v1',
}

describe('BudgetPage', () => {
  beforeEach(() => {
    contextState.trip = { ...baseTrip }
    contextState.updateTrip = vi.fn((next: TripRead) => { contextState.trip = next })
    api.get.mockReset()
    api.post.mockReset()
    api.get.mockImplementation((path: string) => {
      if (path.endsWith('/expenses')) return Promise.resolve([])
      if (path.endsWith('/summary')) return Promise.resolve({
        trip_id: 7, currency: 'MYR', total_income: 0, total_expenses: 0,
        travel_expenses: 0, accommodation_expenses: 0, other_expenses: 0,
        travel_remaining: { amount: null, amount_status: 'unavailable' },
        accommodation_remaining: { amount: null, amount_status: 'unavailable' },
        other_remaining: { amount: null, amount_status: 'unavailable' },
      })
      if (path.endsWith('/plan')) return Promise.resolve({
        trip_id: 7, adults: 2, minors: 0, currency: 'MYR',
        travel: { total_budget: 0, per_person_budget: 0 },
        accommodation: { total_budget: 0, per_person_budget: 0 },
        other: { total_budget: 0, per_person_budget: 0 }, updated_at: '2026-11-09T02:00:00Z',
      })
      return Promise.resolve(estimate)
    })
    api.post.mockImplementation((path: string) => {
      if (path.endsWith('/estimate')) return Promise.resolve(estimate)
      if (path.endsWith('/plan')) return Promise.resolve({
        trip_id: 7, adults: 2, minors: 0, currency: 'MYR',
        travel: { total_budget: 0, per_person_budget: 0 },
        accommodation: { total_budget: 0, per_person_budget: 0 },
        other: { total_budget: 0, per_person_budget: 0 }, updated_at: '2026-11-09T02:00:00Z',
      })
      if (path.endsWith('/recommendations/transport')) return Promise.resolve({
        trip_id: 7, methods: ['flight', 'train'], status: 'unavailable', items: [],
        source: 'unconfigured', retrieved_at: '2026-11-09T02:00:00Z',
        reason: 'No flight or train fare provider is configured.', budget: null,
        budget_status: 'unavailable', currency: 'MYR',
      })
      if (path.endsWith('/recommendations/accommodation')) return Promise.resolve({
        trip_id: 7, status: 'unavailable', items: [], source: 'unconfigured',
        retrieved_at: '2026-11-09T02:00:00Z', reason: 'No hotel or homestay recommendation provider is configured.',
        budget: null, budget_status: 'unavailable', currency: 'MYR',
      })
      return Promise.resolve({})
    })
  })

  it('explains unavailable provider prices and generates a saved snapshot', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><BudgetPage /></MemoryRouter>)

    expect(await screen.findAllByText('Unavailable')).not.toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Generate plan' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/budget/v1/estimate', expect.objectContaining({
      trip_id: 7,
      transport_mode: 'flight',
      transport_price: null,
      rooms: 1,
    })))
    expect(await screen.findByText(/No flight or train fare provider/)).toBeInTheDocument()
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/budget/v1/recommendations/transport', {
      trip_id: 7, methods: ['flight', 'train'], sort_by: 'price_asc',
    }))
    expect(api.post).toHaveBeenCalledWith('/api/budget/v1/recommendations/accommodation', {
      trip_id: 7, sort_by: 'price_asc',
    })
  })

  it('refreshes both recommendation sections after category budgets are saved', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><BudgetPage /></MemoryRouter>)
    await user.click(await screen.findByRole('tab', { name: 'Expense Ledger' }))
    await user.click(await screen.findByRole('button', { name: 'Save budgets' }))

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/budget/v1/recommendations/transport', {
      trip_id: 7, methods: ['flight', 'train'], sort_by: 'price_asc',
    }))
    expect(api.post).toHaveBeenCalledWith('/api/budget/v1/recommendations/accommodation', {
      trip_id: 7, sort_by: 'price_asc',
    })
  })

  it('prefills matching MYR snapshot prices and submits expected_currency', async () => {
    const pricedMyr = {
      ...estimate,
      transport: { ...estimate.transport, amount: 240, amount_status: 'available' as const, is_estimate: false, source: 'user_input' },
      accommodation: { ...estimate.accommodation, amount: 1440, amount_status: 'available' as const, rooms: 2, price_per_night: 180, price_per_night_status: 'available' as const, is_estimate: false, source: 'user_input' },
      total: 1680, total_status: 'available' as const, difference: -180, difference_status: 'available' as const,
      over_budget: true, over_budget_status: 'available' as const, is_estimate: false,
      input_snapshot: { ...estimate.input_snapshot, transport_mode: 'train' as const, transport_price: 240, accommodation_price_per_night: 180, rooms: 2 },
    }
    const defaultGet = api.get.getMockImplementation()!
    const defaultPost = api.post.getMockImplementation()!
    api.get.mockImplementation((path: string) => path === '/api/budget/v1/7' ? Promise.resolve(pricedMyr) : defaultGet(path))
    api.post.mockImplementation((path: string) => path === '/api/budget/v1/estimate' ? Promise.resolve(pricedMyr) : defaultPost(path))

    const user = userEvent.setup()
    render(<MemoryRouter><BudgetPage /></MemoryRouter>)

    await waitFor(() => expect(screen.getByLabelText('Return fare for everyone')).toHaveValue(240))
    expect(screen.getByLabelText('Accommodation per room, per night')).toHaveValue(180)
    expect(screen.getByLabelText('Rooms')).toHaveValue(2)
    expect(screen.getByLabelText('Transportation')).toHaveValue('train')

    await user.click(screen.getByRole('button', { name: 'Generate plan' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/budget/v1/estimate', {
      trip_id: 7,
      transport_mode: 'train',
      transport_price: 240,
      accommodation_price_per_night: 180,
      rooms: 2,
      expected_currency: 'MYR',
    }))
  })

  it('keeps historical MYR display on a USD trip while leaving price fields empty', async () => {
    contextState.trip = { ...baseTrip, currency: 'USD' }
    const pricedMyr = {
      ...estimate,
      transport: { ...estimate.transport, amount: 240, amount_status: 'available' as const, is_estimate: false, source: 'user_input' },
      accommodation: { ...estimate.accommodation, amount: 1440, amount_status: 'available' as const, rooms: 2, price_per_night: 180, price_per_night_status: 'available' as const, is_estimate: false, source: 'user_input' },
      total: 1680, total_status: 'available' as const, difference: -180, difference_status: 'available' as const,
      over_budget: true, over_budget_status: 'available' as const, is_estimate: false,
      input_snapshot: { ...estimate.input_snapshot, transport_mode: 'train' as const, transport_price: 240, accommodation_price_per_night: 180, rooms: 2 },
    }
    const defaultGet = api.get.getMockImplementation()!
    api.get.mockImplementation((path: string) => path === '/api/budget/v1/7' ? Promise.resolve(pricedMyr) : defaultGet(path))

    render(<MemoryRouter><BudgetPage /></MemoryRouter>)

    expect(await screen.findByText(/Saved .* · MYR ·/)).toBeInTheDocument()
    expect(screen.getByText(/Saved snapshot prices use MYR\. Enter amounts in USD/)).toBeInTheDocument()
    expect(screen.getByLabelText('Return fare for everyone')).toHaveValue(null)
    expect(screen.getByLabelText('Accommodation per room, per night')).toHaveValue(null)
    expect(screen.getByLabelText('Transportation')).toHaveValue('train')
    expect(screen.getByLabelText('Rooms')).toHaveValue(2)
    expect(api.post).not.toHaveBeenCalledWith('/api/budget/v1/estimate', expect.anything())
  })

  it('discards manual MYR drafts and late responses on currency switch without restoring them when switching back', async () => {
    let resolveLateMyr: (value: typeof estimate) => void = () => {}
    api.post.mockImplementation((path: string) => {
      if (path === '/api/budget/v1/estimate') {
        return new Promise((resolve) => { resolveLateMyr = resolve })
      }
      return Promise.resolve({})
    })

    const user = userEvent.setup()
    const view = render(<MemoryRouter><BudgetPage /></MemoryRouter>)
    await screen.findAllByText('Unavailable')

    await user.type(screen.getByLabelText('Return fare for everyone'), '240')
    await user.type(screen.getByLabelText('Accommodation per room, per night'), '180')
    await user.click(screen.getByRole('button', { name: 'Generate plan' }))

    // Parent switches trip currency to USD while MYR request is in flight.
    contextState.trip = { ...baseTrip, currency: 'USD', updated_at: '2026-12-16T01:00:00Z' }
    view.rerender(<MemoryRouter><BudgetPage /></MemoryRouter>)

    expect(screen.getByLabelText('Return fare for everyone')).toHaveValue(null)
    expect(screen.getByLabelText('Accommodation per room, per night')).toHaveValue(null)

    await user.type(screen.getByLabelText('Return fare for everyone'), '75')

    // Late MYR response arrives and must not overwrite the new USD draft or trigger recommendation refresh.
    await act(async () => {
      resolveLateMyr({
        ...estimate,
        estimate_id: 99,
        input_snapshot: { ...estimate.input_snapshot, transport_price: 240, accommodation_price_per_night: 180 },
      })
    })
    expect(screen.getByLabelText('Return fare for everyone')).toHaveValue(75)
    expect(api.post).not.toHaveBeenCalledWith('/api/budget/v1/recommendations/transport', expect.anything())

    // Switching back to MYR must not restore the discarded 240/180 draft.
    contextState.trip = { ...baseTrip, currency: 'MYR', updated_at: '2026-12-16T02:00:00Z' }
    view.rerender(<MemoryRouter><BudgetPage /></MemoryRouter>)
    expect(screen.getByLabelText('Return fare for everyone')).toHaveValue(null)
    expect(screen.getByLabelText('Accommodation per room, per night')).toHaveValue(null)
  })

  it('sends numeric zero for explicit zero prices and null for blank prices', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><BudgetPage /></MemoryRouter>)
    await screen.findAllByText('Unavailable')

    await user.type(screen.getByLabelText('Return fare for everyone'), '0')
    await user.click(screen.getByRole('button', { name: 'Generate plan' }))

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/budget/v1/estimate', {
      trip_id: 7,
      transport_mode: 'flight',
      transport_price: 0,
      accommodation_price_per_night: null,
      rooms: 1,
      expected_currency: 'MYR',
    }))
  })
})
