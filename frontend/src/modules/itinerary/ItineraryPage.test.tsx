import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BudgetEstimateSnapshot, Itinerary, TripRead } from '../../api/client'
import { ItineraryPage } from './ItineraryPage'
import { makeAttraction, makeItem, makeItinerary, makeUnscheduled } from './testData'

const trip: TripRead = {
  id: 7,
  user_id: 5,
  origin: 'Kuala Lumpur',
  destination: 'Penang',
  start_date: '2026-11-20',
  end_date: '2026-11-21',
  travellers: 2,
  budget: 1500,
  currency: 'MYR',
  interests: ['heritage', 'local markets'],
  request_text: null,
  created_at: '2026-10-30T07:00:00Z',
  updated_at: '2026-10-30T07:00:00Z',
}

const savedEstimate: BudgetEstimateSnapshot = {
  estimate_id: 3,
  trip_id: 7,
  currency: 'MYR',
  budget: 1500,
  input_snapshot: {
    trip: {
      id: 7,
      origin: 'Kuala Lumpur',
      destination: 'Penang',
      start_date: '2026-11-20',
      end_date: '2026-11-21',
      travellers: 2,
      budget: 1500,
      currency: 'MYR',
      interests: ['heritage', 'local markets'],
      request_text: null,
      timezone: 'Asia/Kuala_Lumpur',
      updated_at: '2026-10-30T07:00:00Z',
    },
    transport_mode: 'train',
    transport_price: 240,
    accommodation_price_per_night: 360,
    rooms: 1,
  },
  transport: {
    amount: 240,
    amount_status: 'available',
    source: 'User input',
    is_estimate: true,
    retrieved_at: '2026-10-30T07:30:00Z',
    details: 'Train',
  },
  accommodation: {
    amount: 360,
    amount_status: 'available',
    nights: 1,
    rooms: 1,
    price_per_night: 360,
    price_per_night_status: 'available',
    location: null,
    location_status: 'unavailable',
    source: 'User input',
    is_estimate: true,
    retrieved_at: '2026-10-30T07:30:00Z',
  },
  total: 600,
  total_status: 'available',
  difference: 900,
  difference_status: 'available',
  over_budget: false,
  over_budget_status: 'available',
  is_estimate: true,
  estimated_at: '2026-10-30T07:30:00Z',
  calculation_version: 'v1',
}

const itinerary: Itinerary = makeItinerary({
  version: 2,
  items: [
    makeItem(),
    makeItem({
      item_id: 2,
      start_time: '11:00:00',
      end_time: '12:30:00',
      travel_time_from_previous_min: 12,
      travel_time_status: 'available',
      travel_time_source: 'openrouteservice',
      travel_time_estimate: {
        minutes: 12,
        is_estimate: true,
        source: 'openrouteservice',
        retrieved_at: '2026-10-30T08:00:00Z',
      },
      priority: 'medium',
      locked: true,
      reminders: ['Entry is free.'],
      reminder_notes: [{ text: 'Entry is free.', source: 'OpenStreetMap tag fee=no (© OpenStreetMap contributors, ODbL)' }],
      attraction: makeAttraction('chew-jetty', 'Chew Jetty', 'cultural'),
    }),
  ],
})

const versionPage = {
  items: [
    { trip_id: 7, version: 2, generated_at: '2026-10-30T08:00:00Z', is_current: true, change_kind: 'item_added' },
    { trip_id: 7, version: 1, generated_at: '2026-10-29T08:00:00Z', is_current: false, change_kind: 'generated' },
  ],
  next_cursor: null,
  has_more: false,
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

/** A fake backend: answers by path; `handlers` can override single paths. */
function stubBackend(handlers: Record<string, (init?: RequestInit) => Response> = {}) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${path.split('?')[0]}`
    if (handlers[key]) return handlers[key](init)
    if (key === 'GET /api/itinerary/7') return json(itinerary)
    if (key === 'GET /api/itinerary/7/versions') return json(versionPage)
    if (key === 'GET /api/itinerary/7/versions/1') return json(makeItinerary({ version: 1, items: [] }))
    if (key === 'GET /api/budget/v1/7') return json({ detail: 'Budget estimate not found' }, 404)
    if (key === 'GET /api/itinerary/attractions') {
      return json({ items: [makeAttraction('penang-hill', 'Penang Hill', 'natural')], next_cursor: null, has_more: false })
    }
    throw new Error(`Unexpected request ${key}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderPage(customTrip: TripRead = trip) {
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Outlet context={{ trip: customTrip }} />}>
          <Route index element={<ItineraryPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('ItineraryPage', () => {
  it('shows days, times, priority, reminders, travel estimates and unavailable opening hours', async () => {
    stubBackend()
    renderPage()
    expect(await screen.findByText('Chowrasta Market')).toBeInTheDocument()
    expect(screen.getByText('09:00')).toBeInTheDocument()
    expect(screen.getByText('High priority')).toBeInTheDocument()
    expect(screen.getAllByText('Locked').length).toBeGreaterThan(0)
    expect(screen.getByText('Take your rubbish with you.')).toBeInTheDocument()
    // Facts from data name their source; M3's own guidance does not need one.
    expect(screen.getByText(/Source: OpenStreetMap tag fee=no/)).toBeInTheDocument()
    expect(screen.queryByText(/Source: M3/)).not.toBeInTheDocument()
    expect(screen.getByText('12 min')).toBeInTheDocument()
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThan(0)
    expect(screen.getByText('Nothing planned for this day.')).toBeInTheDocument()
    expect(screen.getByText('Selected visit: Chowrasta Market')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Overview & journal' })).toHaveAttribute('href', '/trips/7/journal')
  })

  it('shows saved transport and accommodation budget summary when available', async () => {
    stubBackend({ 'GET /api/budget/v1/7': () => json(savedEstimate) })
    renderPage()
    const strip = await screen.findByRole('region', { name: 'Saved trip budget' })
    expect(strip).toHaveTextContent('MYR 1,500.00')
    expect(strip).toHaveTextContent('MYR 600.00')
    expect(strip).toHaveTextContent('MYR 900.00 remaining vs limit')
  })

  it('lists the attractions that were left out', async () => {
    stubBackend({ 'GET /api/itinerary/7': () => json({ ...itinerary, unscheduled: [makeUnscheduled()] }) })
    renderPage()
    expect(await screen.findByText('1 attraction not scheduled')).toBeInTheDocument()
    expect(screen.getByText('Penang Bird Park')).toBeInTheDocument()
    expect(screen.getByText('Penang Bird Park did not fit: no day had a free slot.')).toBeInTheDocument()
  })

  it('offers to plan when there is no itinerary yet', async () => {
    let generated = false
    stubBackend({
      'GET /api/itinerary/7': () => (generated ? json(itinerary) : json({ detail: 'Itinerary not found' }, 404)),
      'POST /api/itinerary/generate': (init) => {
        expect(JSON.parse(String(init?.body))).toMatchObject({ trip_id: 7, expected_version: 0 })
        generated = true
        return json(itinerary)
      },
    })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Plan itinerary' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Let TAOAS choose and generate' }))
    expect(await screen.findByText('Chowrasta Market')).toBeInTheDocument()
  })

  it('closes the planner again with Cancel', async () => {
    stubBackend({ 'GET /api/itinerary/7': () => json({ detail: 'Itinerary not found' }, 404) })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Plan itinerary' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('button', { name: 'Plan itinerary' })).toBeInTheDocument()
  })

  it('locks a visit by sending the current version', async () => {
    const fetchMock = stubBackend({
      'PATCH /api/itinerary/7/items/1': (init) => {
        expect(JSON.parse(String(init?.body))).toEqual({
          day: null,
          start_time: null,
          locked: true,
          expected_version: 2,
        })
        return json(itinerary)
      },
    })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Lock' }))
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true),
    )
  })

  it('says how the version was made', async () => {
    stubBackend({ 'GET /api/itinerary/7': () => json({ ...itinerary, change_kind: 'item_removed' }) })
    renderPage()
    expect(await screen.findByText(/Version 2 · Visit removed/)).toBeInTheDocument()
  })

  it('keeps right side-pane modes mutually exclusive, selects stops, adds and removes visits, and closes on Escape', async () => {
    const fetchMock = stubBackend({
      'POST /api/itinerary/7/items': (init) => {
        expect(JSON.parse(String(init?.body))).toEqual({
          expected_version: 2,
          attraction_id: 'penang-hill',
          day: null,
          start_time: null,
          user_priority: null,
        })
        return json(itinerary)
      },
      'DELETE /api/itinerary/7/items/2': () => json(itinerary),
    })
    renderPage()
    expect(await screen.findByText('Selected visit: Chowrasta Market')).toBeInTheDocument()

    // Opening Add a place replaces the visit detail pane (mutually exclusive right pane)
    fireEvent.click(screen.getByRole('button', { name: 'Add a place' }))
    const placeField = await screen.findByLabelText('Place')
    expect(screen.queryByText('Selected visit: Chowrasta Market')).not.toBeInTheDocument()

    // Pressing Escape closes the add form and restores focus to Add a place
    fireEvent.keyDown(placeField, { key: 'Escape' })
    expect(await screen.findByText('Selected visit: Chowrasta Market')).toBeInTheDocument()
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Add a place' })).toHaveFocus())

    // Add a place for real
    fireEvent.click(screen.getByRole('button', { name: 'Add a place' }))
    fireEvent.change(await screen.findByLabelText('Place'), { target: { value: 'penang-hill' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to itinerary' }))
    expect(await screen.findByText('Selected visit: Chowrasta Market')).toBeInTheDocument()

    // Select the second stop (Chew Jetty) and remove it from the detail pane
    fireEvent.click(screen.getByRole('button', { name: 'Chew Jetty' }))
    expect(screen.getByText('Selected visit: Chew Jetty')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove visit' }))
    await vi.waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([path, init]) => init?.method === 'DELETE' && String(path).endsWith('?expected_version=2'),
        ),
      ).toBe(true),
    )
  })

  it('shows an older version read-only', async () => {
    stubBackend()
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'View' }))
    expect(await screen.findByText('Viewing version 1 (read-only)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Lock' })).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Back to current' })[0])
    expect(await screen.findByText('Chowrasta Market')).toBeInTheDocument()
  })

  it('warns and blocks edits when the trip changed', async () => {
    stubBackend({ 'GET /api/itinerary/7': () => json({ ...itinerary, is_stale: true }) })
    renderPage()
    expect(await screen.findByText('The trip changed after this itinerary was made')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Lock' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Overview & journal' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Plan again' })).toBeInTheDocument()
  })
})
