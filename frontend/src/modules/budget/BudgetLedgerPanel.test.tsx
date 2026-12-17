import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BudgetLedgerPanel } from './BudgetLedgerPanel'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), remove: vi.fn() }))

vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()),
  apiGet: api.get,
  apiPost: api.post,
  apiPatch: api.patch,
  apiDelete: api.remove,
}))
vi.mock('../../pages/tripContext', () => ({ useCurrentTrip: () => ({ id: 7, travellers: 2, currency: 'MYR', budget: 1500 }) }))

const budgetPlan = {
  trip_id: 7,
  currency: 'MYR',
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
    api.post.mockResolvedValue(budgetPlan)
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

  it('refreshes actual balances after saving, editing and deleting entries', async () => {
    const user = userEvent.setup()
    let total = 200
    let spent = 0
    let rows: { expense_id: number; amount: number; currency: string; kind: string; category: string;
      description: string; expense_date: string }[] = []
    api.get.mockImplementation(async (path: string) => {
      if (path.endsWith('/plan')) return { ...budgetPlan, travel: { total_budget: total, per_person_budget: total / 2 } }
      if (path.endsWith('/expenses')) return rows
      return { ...summary, total_expenses: spent, travel_expenses: spent,
        travel_remaining: { amount: total - spent, amount_status: 'available' } }
    })
    api.post.mockImplementation(async (_path: string, body: { travel?: { total_budget: number } }) => {
      total = body.travel?.total_budget ?? total
      return { ...budgetPlan, travel: { total_budget: total, per_person_budget: total / 2 } }
    })
    render(<BudgetLedgerPanel />)
    const travel = await screen.findByLabelText('Travel total')
    const balance = () => screen.getAllByText(/Remaining:/, { selector: 'p' })[0]
    await waitFor(() => expect(balance()).toHaveTextContent(/200\.00/))
    await user.clear(travel); await user.type(travel, '500')
    await user.click(screen.getByRole('button', { name: 'Save budgets' }))
    await waitFor(() => expect(balance()).toHaveTextContent(/500\.00/))

    rows = [{ expense_id: 1, amount: 80, currency: 'MYR', kind: 'expense', category: 'travel',
      description: 'Train', expense_date: '2026-12-01' }]
    spent = 80
    window.dispatchEvent(new Event('budget-ledger-updated'))
    await waitFor(() => expect(balance()).toHaveTextContent(/420\.00/))
    await user.clear(travel); await user.type(travel, '50')
    await user.click(screen.getByRole('button', { name: 'Save budgets' }))
    await waitFor(() => expect(balance()).toHaveTextContent(/-MYR\s*30\.00/))
    await user.click(screen.getByRole('button', { name: 'Edit Train' }))
    expect(within(screen.getByRole('article')).getByLabelText('Amount (MYR)')).toHaveValue(80)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Edit Train' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Edit Train' }))
    const editAmount = within(screen.getByRole('article')).getByLabelText('Amount (MYR)')
    await user.clear(editAmount); await user.type(editAmount, '70')
    api.patch.mockImplementation(async () => { spent = 70; rows = [{ ...rows[0], amount: 70 }]; return rows[0] })
    await user.click(screen.getByRole('button', { name: 'Save edit' }))
    await waitFor(() => expect(balance()).toHaveTextContent(/-MYR\s*20\.00/))
    await user.click(screen.getByRole('button', { name: 'Delete Train' }))
    expect(api.remove).not.toHaveBeenCalled()
    api.remove.mockImplementation(async () => { rows = []; spent = 0 })
    await user.click(screen.getByRole('button', { name: 'Confirm delete' }))
    await waitFor(() => expect(balance()).toHaveTextContent(/50\.00/))
  })

  it('keeps a failed summary distinct from zero and retries it', async () => {
    let failed = true
    api.get.mockImplementation(async (path: string) => {
      if (path.endsWith('/summary') && failed) throw new Error('Offline')
      if (path.endsWith('/plan')) return budgetPlan
      if (path.endsWith('/expenses')) return []
      return summary
    })
    const user = userEvent.setup()
    render(<BudgetLedgerPanel />)
    expect(await screen.findByText('Could not load summary.', { exact: false })).toBeInTheDocument()
    expect(screen.queryByText(/Remaining:/)).not.toBeInTheDocument()
    failed = false
    await user.click(screen.getByRole('button', { name: 'Retry summary' }))
    expect((await screen.findAllByText(/Remaining:/))[0]).toHaveTextContent(/200\.00/)
  })

  it('preserves category input sources across toggles and submits only the edited mode', async () => {
    const user = userEvent.setup()
    render(<BudgetLedgerPanel />)
    const travel = await screen.findByLabelText('Travel total')
    await waitFor(() => expect(travel).toHaveValue(200))
    const method = screen.getByLabelText('Budget entry method')
    await user.selectOptions(method, 'per_person')
    await user.selectOptions(method, 'total')
    await user.selectOptions(method, 'per_person')
    await user.clear(screen.getByLabelText('Travel per person'))
    await user.type(screen.getByLabelText('Travel per person'), '66.67')
    await user.selectOptions(method, 'total')
    await user.click(screen.getByRole('button', { name: 'Save budgets' }))
    expect(api.post).toHaveBeenCalledWith('/api/budget/v1/7/plan', expect.objectContaining({
      travel: { per_person_budget: 66.67 }, accommodation: { total_budget: 600 }, other: { total_budget: 100 },
    }))
  })

  it('requires confirmation before replacing a budget in another currency', async () => {
    api.get.mockImplementation(async (path: string) => path.endsWith('/plan') ? { ...budgetPlan, currency: 'USD' }
      : path.endsWith('/expenses') ? [] : summary)
    const user = userEvent.setup()
    render(<BudgetLedgerPanel />)
    const save = await screen.findByRole('button', { name: 'Save budgets' })
    await waitFor(() => expect(screen.getByLabelText('Confirm replacement in MYR')).toBeInTheDocument())
    expect(save).toBeDisabled()
    await user.click(screen.getByLabelText('Confirm replacement in MYR'))
    expect(save).toBeEnabled()
    await user.click(save)
    expect(api.post).toHaveBeenCalledWith('/api/budget/v1/7/plan', expect.objectContaining({ expected_currency: 'MYR' }))
  })

  it('omits unchanged 1011-char Module 3 description on amount edit and counts Unicode code points when edited', async () => {
    const unicodeBody = '中😀'.repeat(500)
    const prefixedDescription = `[Module 3] ${unicodeBody}`
    expect(Array.from(prefixedDescription).length).toBe(1011)

    const m3Row = {
      expense_id: 9,
      trip_id: 7,
      amount: 42.25,
      currency: 'MYR',
      currency_status: 'available' as const,
      kind: 'expense' as const,
      category: 'other' as const,
      description: prefixedDescription,
      expense_date: '2026-12-03',
      traveller_name: null,
      created_at: '2026-12-03T10:00:00Z',
      updated_at: '2026-12-03T10:00:00Z',
    }
    api.get.mockImplementation(async (path: string) => {
      if (path.endsWith('/plan')) return budgetPlan
      if (path.endsWith('/expenses')) return [m3Row]
      return summary
    })
    api.patch.mockImplementation(async (_path: string, patchBody: Record<string, unknown>) => ({
      ...m3Row,
      ...patchBody,
    }))

    const user = userEvent.setup()
    render(<BudgetLedgerPanel />)

    const editButton = await screen.findByRole('button', { name: `Edit ${prefixedDescription}` })
    await user.click(editButton)

    const article = screen.getByRole('article')
    const amountField = within(article).getByLabelText('Amount (MYR)')
    await user.clear(amountField)
    await user.type(amountField, '88.5')
    await user.click(within(article).getByRole('button', { name: 'Save edit' }))

    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1))
    const [patchPath, patchPayload] = api.patch.mock.calls[0] as [string, Record<string, unknown>]
    expect(patchPath).toBe('/api/budget/v1/7/expenses/9')
    expect(patchPayload).toEqual({
      amount: 88.5,
      expense_date: '2026-12-03',
      traveller_name: null,
    })
    expect('description' in patchPayload).toBe(false)

    // Re-open edit and actively modify the description: >1000 code points is rejected without truncation.
    await user.click(await screen.findByRole('button', { name: `Edit ${prefixedDescription}` }))
    const reopenedArticle = screen.getByRole('article')
    const descField = within(reopenedArticle).getByLabelText('Description')
    const overLimit = `${prefixedDescription}!`
    fireEvent.change(descField, { target: { value: overLimit } })
    await user.click(within(reopenedArticle).getByRole('button', { name: 'Save edit' }))

    expect(await screen.findByText('Description must be 1000 characters or fewer.')).toHaveAttribute('role', 'alert')
    expect(descField).toHaveValue(overLimit)
    expect(api.patch).toHaveBeenCalledTimes(1)

    // Exactly 1000 Unicode code points (1500 UTF-16 code units) is accepted.
    fireEvent.change(descField, { target: { value: unicodeBody } })
    await user.click(within(reopenedArticle).getByRole('button', { name: 'Save edit' }))

    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2))
    expect(api.patch.mock.calls[1][1]).toMatchObject({
      description: unicodeBody,
    })
  })
})
