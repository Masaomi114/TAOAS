import { render, screen } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { BudgetEstimate } from '../api/client'
import { useCurrentUser } from '../components/RequireAuth/currentUser'
import { useCurrentTrip, useTripBudget } from '../pages/tripContext'
import { makeTestTrip, renderInTripHost, TEST_USER } from './tripHost'

function BudgetReader() {
  const trip = useCurrentTrip()
  const budget = useTripBudget()
  const user = useCurrentUser()
  return (
    <p>
      {user?.email} · trip {trip.id} · {budget.phase} · {budget.inputs.transport_price || '-'} ·{' '}
      {budget.validEstimate ? budget.validEstimate.total : 'none'}
    </p>
  )
}

describe('renderInTripHost', () => {
  it('provides a normal account, the trip and an empty budget by default', () => {
    renderInTripHost(<BudgetReader />, { section: 'budget' })
    expect(screen.getByText(`${TEST_USER.email} · trip 7 · idle · - · none`)).toBeInTheDocument()
  })

  it('can start from earlier inputs and a ready estimate', () => {
    const estimate = { total: 600, budget: 1200 } as unknown as BudgetEstimate
    renderInTripHost(<BudgetReader />, {
      section: 'journal',
      trip: makeTestTrip({ id: 21 }),
      budget: { inputs: { transport_mode: 'bus', transport_price: '120' }, estimate },
    })
    expect(screen.getByText(`${TEST_USER.email} · trip 21 · ready · 120 · 600`)).toBeInTheDocument()
  })
})

describe('useTripBudget', () => {
  it('fails loudly when a page only gets the old { trip } outlet context', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() =>
      render(
        <MemoryRouter initialEntries={['/trips/7/budget']}>
          <Routes>
            <Route path="/trips/:tripId" element={<Outlet context={{ trip: makeTestTrip() }} />}>
              <Route path="budget" element={<BudgetReader />} />
            </Route>
          </Routes>
        </MemoryRouter>,
      ),
    ).toThrow(/useTripBudget\(\) needs the trip page/)
    quiet.mockRestore()
  })
})
