import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BudgetRecommendations } from './BudgetRecommendations'

const api = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('../../api/client', () => ({ apiPost: api.post }))
vi.mock('../../pages/tripContext', () => ({ useCurrentTrip: () => ({ id: 7, destination: 'Penang', currency: 'MYR' }) }))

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

  it('keeps a successful stay search when fares fail and retries independently', async () => {
    let fail = true
    api.post.mockImplementation(async (path: string) => {
      if (path.endsWith('transport') && fail) throw new Error('Fare service failed')
      return { trip_id: 7, status: 'unavailable', items: [], source: 'unconfigured',
        retrieved_at: '2026-12-14T02:00:00Z', reason: path.endsWith('transport') ? 'No fares' : 'No stays' }
    })
    const user = userEvent.setup()
    render(<BudgetRecommendations />)
    await user.click(screen.getByRole('button', { name: 'Search stays' }))
    expect(await screen.findByText(/No stays/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Search fares' }))
    expect(await screen.findByText('Fare service failed', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(/No stays/)).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Retry fares' }))
    expect(await screen.findByText(/No fares/)).toBeInTheDocument()
    expect(screen.getByText(/No stays/)).toBeInTheDocument()
  })

  it('ignores an older response after the sort changes', async () => {
    let resolveFirst: (value: unknown) => void = () => {}
    api.post.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ status: 'unavailable', items: [], reason: 'Latest result', source: 'test',
        retrieved_at: '2026-12-14T02:00:00Z' })
    const user = userEvent.setup()
    render(<BudgetRecommendations />)
    await user.click(screen.getByRole('button', { name: 'Search fares' }))
    await user.selectOptions(screen.getByLabelText('Sort transportation'), 'price_desc')
    expect(await screen.findByText(/Latest result/)).toBeInTheDocument()
    resolveFirst({ status: 'unavailable', items: [], reason: 'Old result', source: 'test',
      retrieved_at: '2026-12-14T02:00:00Z' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByText(/Old result/)).not.toBeInTheDocument()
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
    expect(screen.getByLabelText('Actual total')).toHaveValue(120)
    await user.click(screen.getByRole('button', { name: 'Confirm expense' }))
    expect(api.post).toHaveBeenLastCalledWith('/api/budget/v1/7/expenses', {
      kind: 'expense', category: 'travel', amount: 120, expense_date: expect.any(String),
      description: 'Selected recommendation: flight Kuala Lumpur to Penang',
      traveller_name: null, expected_currency: 'MYR',
    })
    expect(await screen.findByRole('button', { name: 'Recorded in ledger' })).toBeInTheDocument()
  })

  it('requires an actual whole-stay total for a nightly quote', async () => {
    api.post.mockImplementation(async (path: string) => path.endsWith('/accommodation') ? {
      status: 'available', source: 'provider', retrieved_at: '2026-12-14T02:00:00Z', items: [{
        option_id: 'stay-1', name: 'Test hotel', kind: 'hotel', location: 'Penang',
        estimated_price: 90, estimated_price_status: 'available', price_basis: 'per_room_per_night',
        currency: 'MYR', source: 'provider', retrieved_at: '2026-12-14T02:00:00Z',
        rating: null, rating_status: 'unavailable', within_budget: null, within_budget_status: 'unavailable',
      }],
    } : {})
    const user = userEvent.setup()
    render(<BudgetRecommendations />)
    await user.click(screen.getByRole('button', { name: 'Search stays' }))
    await user.click(await screen.findByRole('button', { name: 'Select and record expense' }))
    expect(screen.getByLabelText('Actual total')).toHaveValue(null)
    await user.click(screen.getByRole('button', { name: 'Confirm expense' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the actual total')
    await user.type(screen.getByLabelText('Actual total'), '360')
    await user.click(screen.getByRole('button', { name: 'Confirm expense' }))
    expect(api.post).toHaveBeenLastCalledWith('/api/budget/v1/7/expenses', expect.objectContaining({
      category: 'accommodation', amount: 360, expected_currency: 'MYR',
    }))
  })
})
