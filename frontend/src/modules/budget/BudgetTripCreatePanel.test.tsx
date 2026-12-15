import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { BudgetTripCreatePanel } from './BudgetTripCreatePanel'

const api = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('../../api/client', () => ({ apiPost: api.post }))

describe('BudgetTripCreatePanel', () => {
  beforeEach(() => {
    api.post.mockImplementation(async (path: string) => path === '/api/trips'
      ? { id: 42 }
      : { trip_id: 42 })
  })

  it('creates a trip and saves its adult/minor category budgets using the shared APIs', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><BudgetTripCreatePanel onClose={vi.fn()} /></MemoryRouter>)

    await user.type(screen.getByLabelText('Origin'), 'Kuala Lumpur')
    await user.type(screen.getByLabelText('Destination'), 'Penang')
    await user.type(screen.getByLabelText('Departure date'), '20/12/2026')
    await user.type(screen.getByLabelText('Trip duration (days)'), '5')
    await user.clear(screen.getByLabelText('Adults'))
    await user.type(screen.getByLabelText('Adults'), '2')
    await user.type(screen.getByLabelText('Minors'), '1')
    await user.type(screen.getByLabelText('Overall trip budget'), '1500')
    await user.type(screen.getByLabelText('Travel total (MYR)'), '350')
    await user.type(screen.getByLabelText('Accommodation total (MYR)'), '600')
    await user.type(screen.getByLabelText('Other total (MYR)'), '200')
    expect(screen.getByText('2026-12-24')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create trip' }))

    await waitFor(() => expect(api.post).toHaveBeenNthCalledWith(1, '/api/trips', {
      origin: 'Kuala Lumpur', destination: 'Penang', start_date: '2026-12-20', end_date: '2026-12-24',
      travellers: 3, budget: 1500, currency: 'MYR', interests: [], request_text: null,
    }))
    await waitFor(() => expect(api.post).toHaveBeenNthCalledWith(2, '/api/budget/v1/42/plan', {
      adults: 2, minors: 1,
      travel: { total_budget: 350, per_person_budget: null },
      accommodation: { total_budget: 600, per_person_budget: null },
      other: { total_budget: 200, per_person_budget: null },
    }))
  })

  it('sends per-person category values for adults and excludes minors', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><BudgetTripCreatePanel onClose={vi.fn()} /></MemoryRouter>)

    await user.type(screen.getByLabelText('Origin'), 'Kuala Lumpur')
    await user.type(screen.getByLabelText('Destination'), 'Penang')
    await user.type(screen.getByLabelText('Departure date'), '20/12/2026')
    await user.type(screen.getByLabelText('Trip duration (days)'), '5')
    await user.clear(screen.getByLabelText('Adults'))
    await user.type(screen.getByLabelText('Adults'), '2')
    await user.clear(screen.getByLabelText('Minors'))
    await user.type(screen.getByLabelText('Minors'), '1')
    await user.type(screen.getByLabelText('Overall trip budget'), '1500')
    await user.selectOptions(screen.getByLabelText('Category budget entry method'), 'per_person')
    await user.type(screen.getByLabelText('Travel per person (MYR)'), '100')
    await user.type(screen.getByLabelText('Accommodation per person (MYR)'), '200')
    await user.type(screen.getByLabelText('Other per person (MYR)'), '50')
    await user.click(screen.getByRole('button', { name: 'Create trip' }))

    await waitFor(() => expect(api.post).toHaveBeenNthCalledWith(2, '/api/budget/v1/42/plan', {
      adults: 2, minors: 1,
      travel: { total_budget: null, per_person_budget: 100 },
      accommodation: { total_budget: null, per_person_budget: 200 },
      other: { total_budget: null, per_person_budget: 50 },
    }))
  })
})
