import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BudgetRecommendations } from './BudgetRecommendations'

const api = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('../../api/client', () => ({ apiPost: api.post }))
vi.mock('../../pages/tripContext', () => ({ useCurrentTrip: () => ({ id: 7, destination: 'Penang' }) }))

describe('BudgetRecommendations', () => {
  beforeEach(() => {
    api.post.mockImplementation(async (path: string) => ({
      trip_id: 7, status: 'unavailable', items: [], source: 'unconfigured',
      retrieved_at: '2026-12-14T02:00:00Z', reason: path.endsWith('transport')
        ? 'No flight or train fare provider is configured.'
        : 'No hotel or homestay recommendation provider is configured.',
      budget: null, budget_status: 'unavailable', currency: 'MYR', methods: ['flight', 'train'],
    }))
  })

  it('searches transport and accommodation independently and explains missing data', async () => {
    const user = userEvent.setup()
    render(<BudgetRecommendations />)
    await user.click(screen.getByRole('button', { name: 'Search fares' }))
    expect(await screen.findByText(/No flight or train fare provider/)).toBeInTheDocument()
    expect(api.post).toHaveBeenLastCalledWith('/api/budget/v1/recommendations/transport', {
      trip_id: 7, methods: ['flight', 'train'], sort_by: 'price_asc',
    })
    await user.click(screen.getByRole('button', { name: 'Search stays' }))
    expect(await screen.findByText(/No hotel or homestay recommendation provider/)).toBeInTheDocument()
    expect(api.post).toHaveBeenLastCalledWith('/api/budget/v1/recommendations/accommodation', {
      trip_id: 7, sort_by: 'price_asc',
    })
  })

  it('lets the traveller choose only the transportation modes to search', async () => {
    const user = userEvent.setup()
    render(<BudgetRecommendations />)
    await user.click(screen.getByLabelText('Trains'))
    await user.click(screen.getByRole('button', { name: 'Search fares' }))
    expect(api.post).toHaveBeenCalledWith('/api/budget/v1/recommendations/transport', {
      trip_id: 7, methods: ['flight'], sort_by: 'price_asc',
    })
    expect(screen.getByLabelText('Flights')).toBeDisabled()
  })

  it('offers price, departure, return and rating sorting choices', async () => {
    const user = userEvent.setup()
    render(<BudgetRecommendations />)
    await user.selectOptions(screen.getByLabelText('Sort transportation'), 'return_latest')
    expect(api.post).toHaveBeenCalledWith('/api/budget/v1/recommendations/transport', {
      trip_id: 7, methods: ['flight', 'train'], sort_by: 'return_latest',
    })
    await user.selectOptions(screen.getByLabelText('Sort accommodation'), 'rating_lowest')
    expect(api.post).toHaveBeenCalledWith('/api/budget/v1/recommendations/accommodation', {
      trip_id: 7, sort_by: 'rating_lowest',
    })
  })

  it('records the selected sourced option in the matching ledger category', async () => {
    api.post.mockImplementation(async (path: string) => path.endsWith('/transport') ? ({
      trip_id: 7, methods: ['flight'], status: 'available', source: 'provider',
      retrieved_at: '2026-12-14T02:00:00Z', reason: null, budget: 500,
      budget_status: 'available', currency: 'MYR', items: [{
        option_id: 'fare-1', method: 'flight', departure_date: '2026-12-20', return_date: '2026-12-24',
        departure_location: 'Kuala Lumpur', arrival_location: 'Penang', departure_time: null,
        departure_time_status: 'unavailable', arrival_time: null, arrival_time_status: 'unavailable',
        return_departure_time: '2026-12-24T13:00:00Z', return_departure_time_status: 'available',
        return_arrival_time: null, return_arrival_time_status: 'unavailable',
        service_number: null, service_number_status: 'unavailable', estimated_price: 120,
        estimated_price_status: 'available', currency: 'MYR', is_estimate: true, source: 'provider',
        retrieved_at: '2026-12-14T02:00:00Z', booking_url: null, booking_url_status: 'unavailable',
        within_budget: true, within_budget_status: 'available',
      }],
    }) : undefined)
    const user = userEvent.setup()
    render(<BudgetRecommendations />)
    await user.click(screen.getByRole('button', { name: 'Search fares' }))
    expect(await screen.findByText(/Return departs/)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Select and record expense' }))
    expect(api.post).toHaveBeenLastCalledWith('/api/budget/v1/7/expenses', {
      kind: 'expense', category: 'travel', amount: 120, expense_date: expect.any(String),
      description: 'Selected recommendation: flight Kuala Lumpur to Penang (2026-12-20 to 2026-12-24)',
      traveller_name: null,
    })
    expect(await screen.findByRole('button', { name: 'Recorded in ledger' })).toBeInTheDocument()
  })
})
