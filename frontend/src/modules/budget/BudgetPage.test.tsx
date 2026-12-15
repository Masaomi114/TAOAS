import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { BudgetPage } from './BudgetPage'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))

vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()), apiGet: api.get, apiPost: api.post,
}))
vi.mock('../../pages/tripContext', () => ({ useUpdateCurrentTrip: () => vi.fn(), useCurrentTrip: () => ({
  id: 7, user_id: 1, origin: 'Kuala Lumpur', destination: 'Penang', start_date: '2026-12-01', end_date: '2026-12-05',
  travellers: 2, budget: 1500, currency: 'MYR', interests: ['nature'], request_text: 'A relaxed nature trip',
  created_at: '2026-11-09T01:00:00Z', updated_at: '2026-11-09T01:30:00Z',
}) }))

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
})
