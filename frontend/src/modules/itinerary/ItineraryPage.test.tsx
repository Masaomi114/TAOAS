import { render, screen } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Itinerary, TripRead } from '../../api/client'
import { ItineraryPage } from './ItineraryPage'

const trip = { id: 7 } as TripRead

const itinerary: Itinerary = {
  trip_id: 7,
  version: 1,
  generated_at: '2026-10-30T08:00:00Z',
  conflicts: [],
  days: [
    {
      date: '2026-11-20',
      items: [
        {
          item_id: 1,
          start_time: '09:00:00',
          end_time: '11:00:00',
          travel_time_from_previous_min: null,
          travel_time_status: 'not_applicable',
          priority: 'high',
          locked: false,
          reminders: ['Take your rubbish with you.'],
          attraction: {
            attraction_id: 'a',
            name: 'Night Market',
            type: 'market',
            lat: 0,
            lng: 0,
            opening_hours: null,
            opening_hours_status: 'unavailable',
            visit_duration_min: 90,
          },
        },
      ],
    },
    { date: '2026-11-21', items: [] },
  ],
}

afterEach(() => vi.unstubAllGlobals())

describe('ItineraryPage', () => {
  it('shows days, times, priority, reminders and unavailable opening hours', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(itinerary), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Outlet context={{ trip }} />}>
            <Route index element={<ItineraryPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Night Market')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/itinerary/7', expect.anything())
    expect(screen.getByText('09:00')).toBeInTheDocument()
    expect(screen.getByText('High priority')).toBeInTheDocument()
    expect(screen.getByText('Take your rubbish with you.')).toBeInTheDocument()
    expect(screen.getByText('Unavailable')).toBeInTheDocument()
    expect(screen.getByText('Nothing planned for this day.')).toBeInTheDocument()
  })
})
