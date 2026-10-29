import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TripsListPage } from './TripsListPage'

const trip = {
  id: 1,
  user_id: 1,
  origin: 'Kuala Lumpur',
  destination: 'Penang',
  start_date: '2026-11-20',
  end_date: '2026-11-22',
  travellers: 2,
  budget: 1500,
  currency: 'MYR',
  interests: [],
  request_text: null,
  created_at: '2026-10-29T00:00:00Z',
  updated_at: '2026-10-29T00:00:00Z',
}

function renderWithTrips(trips: unknown[]) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(trips), { status: 200 })))
  return render(
    <MemoryRouter>
      <TripsListPage />
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('TripsListPage', () => {
  it('lists trips as links to their detail page', async () => {
    renderWithTrips([trip])
    const link = await screen.findByRole('link', { name: /Penang/ })
    expect(link).toHaveAttribute('href', '/trips/1')
    expect(link).toHaveTextContent('2 travellers')
  })

  it('shows an empty state with a New Trip button', async () => {
    renderWithTrips([])
    expect(await screen.findByRole('heading', { name: 'No trips yet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'New Trip' })).toHaveAttribute('href', '/trips/new')
  })
})
