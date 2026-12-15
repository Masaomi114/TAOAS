import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BudgetLedgerPanel } from './BudgetLedgerPanel'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), remove: vi.fn() }))

vi.mock('../../api/client', () => ({
  apiGet: api.get,
  apiPost: api.post,
  apiPatch: api.patch,
  apiDelete: api.remove,
}))
vi.mock('../../pages/tripContext', () => ({ useCurrentTrip: () => ({ id: 7, travellers: 2, currency: 'MYR', budget: 1500 }) }))

const budgetPlan = {
  trip_id: 7,
  adults: 2,
  minors: 1,
  travel: { total_budget: 200, per_person_budget: 100 },
  accommodation: { total_budget: 600, per_person_budget: 300 },
  other: { total_budget: 100, per_person_budget: 50 },
  updated_at: '2026-11-09T02:00:00Z',
}

const summary = {
  trip_id: 7,
  currency: 'MYR',
  total_income: 0,
  total_expenses: 0,
  travel_expenses: 0,
  accommodation_expenses: 0,
  other_expenses: 0,
  travel_remaining: { amount: 200, amount_status: 'available' as const },
  accommodation_remaining: { amount: 600, amount_status: 'available' as const },
  other_remaining: { amount: 100, amount_status: 'available' as const },
}

describe('BudgetLedgerPanel', () => {
  beforeEach(() => {
    api.get.mockImplementation((path: string) => {
      if (path.endsWith('/plan')) return Promise.resolve(budgetPlan)
      if (path.endsWith('/expenses')) return Promise.resolve([])
      return Promise.resolve(summary)
    })
    api.post.mockResolvedValue({})
    api.patch.mockResolvedValue({})
    api.remove.mockResolvedValue(undefined)
  })

  it('shows both adult budget values and saves a traveller expense', async () => {
    const user = userEvent.setup()
    render(<BudgetLedgerPanel />)

    const travelBudget = await screen.findByLabelText('Travel total')
    await waitFor(() => expect(travelBudget).toHaveValue(200))

    await user.selectOptions(screen.getByDisplayValue('Total budget'), 'per_person')
    expect(await screen.findByLabelText('Travel per person')).toHaveValue(100)

    await user.type(screen.getByLabelText('Amount (MYR)'), '45')
    await user.type(screen.getByLabelText('Description'), 'Museum tickets')
    await user.type(screen.getByLabelText('Traveller (optional)'), 'Adult 1')
    await user.click(screen.getByRole('button', { name: 'Add entry' }))

    await waitFor(() => expect(api.post).toHaveBeenCalledWith(
      '/api/budget/v1/7/expenses',
      expect.objectContaining({ kind: 'expense', category: 'other', amount: 45, expense_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), description: 'Museum tickets', traveller_name: 'Adult 1' }),
    ))
  })
})
