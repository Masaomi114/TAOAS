import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BudgetEstimate, BudgetEstimateSnapshot, BudgetSummary } from '../api/client'
import { useCurrentTrip, useTripBudget } from './tripContext'
import { useSavedTripBudget } from './useSavedTripBudget'
import { makeTestTrip, OTHER_TEST_USER, renderInTripHost } from '../test/tripHost'

function Probe({ includeLedger = false }: { includeLedger?: boolean }) {
  const trip = useCurrentTrip()
  const legacyMemoryBudget = useTripBudget()
  const saved = useSavedTripBudget(trip, { includeLedgerSummary: includeLedger })

  return (
    <div>
      <p data-testid="legacy-total">{legacyMemoryBudget.validEstimate?.total ?? 'no-legacy'}</p>
      <p data-testid="estimate-state">{saved.estimate.state}</p>
      {saved.estimate.state === 'current' && (
        <p data-testid="estimate-total">
          {saved.estimate.currency} {saved.estimate.total} ({saved.estimate.difference})
        </p>
      )}
      {saved.estimate.state === 'stale' && (
        <p data-testid="estimate-stale">
          stale:{saved.estimate.snapshotCurrency}:{saved.estimate.snapshotTotal}
        </p>
      )}
      {saved.estimate.state === 'error' && (
        <div>
          <p role="alert">{saved.estimate.message}</p>
          <button type="button" onClick={saved.reloadEstimate}>
            Retry budget
          </button>
        </div>
      )}
      <p data-testid="ledger-state">{saved.ledger.state}</p>
      {saved.ledger.state === 'ready' && (
        <p data-testid="ledger-expenses">
          {saved.ledger.currency} {saved.ledger.totalExpenses}
        </p>
      )}
    </div>
  )
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function makePersistedSnapshot(tripId: number, total = 600, currency = 'MYR'): BudgetEstimateSnapshot {
  return {
    estimate_id: 9,
    trip_id: tripId,
    currency,
    budget: 1500,
    transport: {
      amount: 240,
      amount_status: 'available',
      is_estimate: false,
      source: 'user_input',
      retrieved_at: '2026-12-18T00:00:00Z',
      details: 'Train',
    },
    accommodation: {
      nights: 2,
      rooms: 1,
      price_per_night: (total - 240) / 2,
      price_per_night_status: 'available',
      amount: total - 240,
      amount_status: 'available',
      location: null,
      location_status: 'unavailable',
      is_estimate: false,
      source: 'user_input',
      retrieved_at: '2026-12-18T00:00:00Z',
    },
    total,
    total_status: 'available',
    difference: 1500 - total,
    difference_status: 'available',
    over_budget: total > 1500,
    over_budget_status: 'available',
    is_estimate: false,
    estimated_at: '2026-12-18T00:00:00Z',
    input_snapshot: {
      trip: {
        id: tripId,
        origin: 'Kuala Lumpur',
        destination: 'Penang',
        start_date: '2026-12-18',
        end_date: '2026-12-20',
        travellers: 2,
        budget: 1500,
        currency,
        interests: ['culture', 'nature'],
        request_text: null,
        timezone: 'Asia/Kuala_Lumpur',
        updated_at: '2026-12-15T00:00:00Z',
      },
      transport_mode: 'train',
      transport_price: 240,
      accommodation_price_per_night: (total - 240) / 2,
      rooms: 1,
    },
    calculation_version: 'v1',
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useSavedTripBudget (F10)', () => {
  it('reads persisted v1 snapshot and ledger independently and ignores old A03 in-memory values', async () => {
    const trip = makeTestTrip({ id: 7, budget: 1500, currency: 'MYR' })
    const legacyEstimate: BudgetEstimate = {
      trip_id: 7,
      currency: 'MYR',
      budget: 1500,
      transport: { amount: 99, is_estimate: true, source: 'old', retrieved_at: '2026-12-15T00:00:00Z', details: 'old' },
      accommodation: {
        nights: 2,
        price_per_night: 99,
        amount: 198,
        is_estimate: true,
        source: 'old',
        retrieved_at: '2026-12-15T00:00:00Z',
      },
      total: 297,
      difference: 1203,
      over_budget: false,
      is_estimate: true,
      estimated_at: '2026-12-15T00:00:00Z',
    }
    const summary: BudgetSummary = {
      trip_id: 7,
      currency: 'MYR',
      total_income: 0,
      total_expenses: 125,
      travel_expenses: 125,
      accommodation_expenses: 0,
      other_expenses: 0,
      travel_remaining: { amount: null, amount_status: 'unavailable' },
      accommodation_remaining: { amount: null, amount_status: 'unavailable' },
      other_remaining: { amount: null, amount_status: 'unavailable' },
      excluded_entry_count: 0,
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url === '/api/budget/v1/7') return jsonResponse(makePersistedSnapshot(7, 600))
      if (url === '/api/budget/v1/7/summary') return jsonResponse(summary)
      return jsonResponse({ detail: 'Unexpected URL: ' + url }, 500)
    })

    renderInTripHost(<Probe includeLedger />, {
      section: 'journal',
      trip,
      budget: {
        inputs: { transport_mode: 'train', transport_price: '99', accommodation_price_per_night: '99' },
        estimate: legacyEstimate,
      },
    })

    await waitFor(() => expect(screen.getByTestId('estimate-state')).toHaveTextContent('current'))
    expect(screen.getByTestId('legacy-total')).toHaveTextContent('297')
    expect(screen.getByTestId('estimate-total')).toHaveTextContent('MYR 600 (900)')
    await waitFor(() => expect(screen.getByTestId('ledger-expenses')).toHaveTextContent('MYR 125'))
  })

  it('treats 404 as none, keeps 500 retryable, and reloads cleanly when switching accounts', async () => {
    const user = userEvent.setup()
    const trip = makeTestTrip({ id: 7, budget: 1500, currency: 'MYR' })
    let calls = 0

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1
      if (calls === 1) return jsonResponse({ detail: 'Server down' }, 500)
      if (calls === 2) return jsonResponse(makePersistedSnapshot(7, 600))
      return jsonResponse({ detail: 'Budget estimate not found' }, 404)
    })

    const { host } = renderInTripHost(<Probe />, { section: 'itinerary', trip })

    await waitFor(() => expect(screen.getByTestId('estimate-state')).toHaveTextContent('error'))
    await user.click(screen.getByRole('button', { name: 'Retry budget' }))
    await waitFor(() => expect(screen.getByTestId('estimate-total')).toHaveTextContent('MYR 600 (900)'))

    act(() => {
      host.setUser(OTHER_TEST_USER)
    })
    await waitFor(() => expect(screen.getByTestId('estimate-state')).toHaveTextContent('none'))
  })
})
