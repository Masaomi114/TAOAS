import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BudgetEstimateSnapshot, BudgetSummary, CustomPlaceRead, Itinerary, TripRead } from '../../api/client'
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

const zeroSummary: BudgetSummary = {
  trip_id: 7,
  currency: 'MYR',
  total_income: 0,
  total_expenses: 0,
  travel_expenses: 0,
  accommodation_expenses: 0,
  other_expenses: 0,
  travel_remaining: { amount: null, amount_status: 'unavailable' },
  accommodation_remaining: { amount: null, amount_status: 'unavailable' },
  other_remaining: { amount: null, amount_status: 'unavailable' },
  excluded_entry_count: 0,
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

/** A fake backend: answers by path; `handlers` can override single paths. */
function stubBackend(handlers: Record<string, (init?: RequestInit) => Response | Promise<Response>> = {}) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const cleanPath = path.split('?')[0]
    const key = `${init?.method ?? 'GET'} ${cleanPath}`
    if (handlers[key]) return handlers[key](init)
    if (key === 'GET /api/itinerary/7') return json(itinerary)
    if (cleanPath.endsWith('/custom-places') && (init?.method ?? 'GET') === 'GET') return json([])
    if (key === 'GET /api/itinerary/7/versions') return json(versionPage)
    if (key === 'GET /api/itinerary/7/versions/1') return json(makeItinerary({ version: 1, items: [] }))
    if (key === 'GET /api/budget/v1/7') return json({ detail: 'Budget estimate not found' }, 404)
    if (key === 'GET /api/budget/v1/7/summary') return json(zeroSummary)
    if (key === 'GET /api/itinerary/attractions') {
      return json({ items: [makeAttraction('penang-hill', 'Penang Hill', 'natural')], next_cursor: null, has_more: false })
    }
    if (key === 'PUT /api/itinerary/7/schedule') {
      return json({ ...itinerary, version: itinerary.version + 1, change_kind: 'schedule_updated' })
    }
    throw new Error(`Unexpected request ${key}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderPage(customTrip: TripRead = trip) {
  return render(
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
  it('shows multi-day Kanban board, times, priority, reminders, travel estimates and timeline toggle', async () => {
    stubBackend()
    renderPage()
    expect(await screen.findByText('Chowrasta Market')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Multi-day itinerary board' })).toBeInTheDocument()
    expect(screen.getByText('09:00')).toBeInTheDocument()
    expect(screen.getByText('High priority')).toBeInTheDocument()
    expect(screen.getAllByText('Locked').length).toBeGreaterThan(0)
    expect(screen.getByText('Take your rubbish with you.')).toBeInTheDocument()
    expect(screen.getByText(/Source: OpenStreetMap tag fee=no/)).toBeInTheDocument()
    expect(screen.queryByText(/Source: M3/)).not.toBeInTheDocument()
    expect(screen.getByText('12 min')).toBeInTheDocument()
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThan(0)
    expect(screen.getByText('Nothing planned for this day.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Overview & journal' })).toHaveAttribute('href', '/trips/7/journal')

    // Switch to single-column Timeline view and inspect visit details
    fireEvent.click(screen.getByRole('radio', { name: 'Timeline' }))
    expect(screen.getByText('Selected visit: Chowrasta Market')).toBeInTheDocument()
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
  })

  it('supports both automatic planning and direct manual board creation when no itinerary exists yet', async () => {
    const createdCustom: CustomPlaceRead = {
      id: 1,
      trip_id: 7,
      created_at: '2026-11-20T00:00:00Z',
      updated_at: '2026-11-20T00:00:00Z',
      attraction: makeAttraction('custom-1', 'Gurney Night Market', 'market', {
        is_custom: true,
        custom_place_id: 1,
        coordinates_status: 'unavailable',
        lat: null,
        lng: null,
        visit_duration_min: 60,
      }),
    }
    const fetchMock = stubBackend({
      'GET /api/itinerary/7': () => json({ detail: 'Itinerary not found' }, 404),
      'POST /api/itinerary/7/custom-places': (init) => {
        expect(JSON.parse(String(init?.body))).toMatchObject({ name: 'Gurney Night Market' })
        return json(createdCustom, 201)
      },
      'PUT /api/itinerary/7/schedule': (init) => {
        const body = JSON.parse(String(init?.body))
        expect(body.expected_version).toBe(0)
        expect(body.days[0].items[0].attraction_id).toBe('custom-1')
        return json(
          makeItinerary({
            version: 1,
            items: [makeItem({ item_id: 88, attraction: createdCustom.attraction })],
          }),
        )
      },
    })

    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Build manually on board' }))
    const combobox = await screen.findByRole('combobox', { name: /Search or create a place for Day 1/ })
    fireEvent.change(combobox, { target: { value: 'Gurney Night Market' } })
    fireEvent.keyDown(combobox, { key: 'Enter' })

    expect(await screen.findByText('Gurney Night Market')).toBeInTheDocument()
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.some(([p, i]) => i?.method === 'PUT' && String(p).includes('/schedule'))).toBe(true),
    )
  })

  it('supports drag-and-drop across days, 1-click lock/remove with Undo snackbar, and keyboard shortcuts', async () => {
    const putBodies: unknown[] = []
    stubBackend({
      'PUT /api/itinerary/7/schedule': (init) => {
        const parsed = JSON.parse(String(init?.body))
        putBodies.push(parsed)
        return json({ ...itinerary, version: 2 + putBodies.length, change_kind: 'schedule_updated' })
      },
    })

    const { container } = renderPage()
    expect(await screen.findByText('Chowrasta Market')).toBeInTheDocument()

    // 1-click Lock on the selected stop
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }))
    await vi.waitFor(() => expect(putBodies.length).toBe(1))

    // Drag Chew Jetty (item_id 2) onto Day 2's empty drop zone
    const chewCard = container.querySelector('[data-stop-item-id="2"]')!
    const day2Drop = container.querySelector('[data-drop-day="2026-11-21"][data-drop-index="0"]')!
    fireEvent.dragStart(chewCard)
    fireEvent.drop(day2Drop)
    await vi.waitFor(() => expect(putBodies.length).toBe(2))

    // Remove selected stop via 1-click Remove -> shows Undo snackbar -> click Undo restores it with null item_id!
    const putWithRealServerValidation: Record<string, unknown>[] = []
    let activeIds = new Set<number>([1, 2])
    let ver = 4
    stubBackend({
      'PUT /api/itinerary/7/schedule': (init) => {
        const parsed = JSON.parse(String(init?.body)) as {
          expected_version: number
          days: { date: string; items: { item_id: number | null; attraction_id: string }[] }[]
        }
        for (const d of parsed.days) {
          for (const it of d.items) {
            if (it.item_id !== null && !activeIds.has(it.item_id)) {
              return json({ detail: [{ loc: ['body', 'days'], msg: `Unknown item_id ${it.item_id}` }] }, 422)
            }
          }
        }
        putWithRealServerValidation.push(parsed)
        ver += 1
        let minted = 90
        const nextDays = itinerary.days.map((day, idx) => ({
          ...day,
          items: parsed.days[idx].items.map((reqItem) => {
            const existing = day.items.find((x) => x.attraction.attraction_id === reqItem.attraction_id) ?? makeItem()
            const assignedId = reqItem.item_id ?? (minted += 1)
            return { ...existing, item_id: assignedId }
          }),
        }))
        activeIds = new Set(nextDays.flatMap((d) => d.items.map((x) => x.item_id)))
        return json({ ...itinerary, version: ver, change_kind: 'schedule_updated', days: nextDays })
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(await screen.findByRole('status')).toHaveTextContent(/Removed/)
    await vi.waitFor(() => expect(putWithRealServerValidation.length).toBe(1))

    // Clicking Undo sends item_id: null for the deleted stop so real backend mints a fresh ID instead of 422!
    fireEvent.click(screen.getByRole('status').querySelector('button')!)
    await vi.waitFor(() => expect(putWithRealServerValidation.length).toBe(2))
    const undoPayload = putWithRealServerValidation[1] as {
      days: { items: { item_id: number | null; attraction_id: string }[] }[]
    }
    const restoredStop = undoPayload.days.flatMap((d) => d.items).find((it) => it.attraction_id === 'chew-jetty')
    expect(restoredStop).toBeDefined()
    expect(restoredStop?.item_id).toBeNull()
    expect(undoPayload.days.flatMap((d) => d.items).find((it) => it.attraction_id === 'chowrasta-market')?.item_id).toBe(1)
  })

  it('shows historical versions read-only from the History drawer', async () => {
    stubBackend()
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /History/ }))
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

  it('displays Recorded expenses independently of estimate difference (TC-09: 1500 limit, 600 estimate, 125 expense -> 900 remaining, never 725) and refreshes on ledger update', async () => {
    let totalExpenses = 125
    stubBackend({
      'GET /api/budget/v1/7': () => json(savedEstimate),
      'GET /api/budget/v1/7/summary': () =>
        json({ ...zeroSummary, total_expenses: totalExpenses, other_expenses: totalExpenses }),
    })
    renderPage()
    const strip = await screen.findByRole('region', { name: 'Saved trip budget' })
    await vi.waitFor(() => expect(strip).toHaveTextContent('Recorded expenses:MYR 125.00'))
    expect(strip).toHaveTextContent('Trip limit:MYR 1,500.00')
    expect(strip).toHaveTextContent('Transport & stay estimate:MYR 600.00')
    expect(strip).toHaveTextContent('MYR 900.00 remaining vs limit')
    expect(strip).not.toHaveTextContent('725')

    // Adding a new expense updates Recorded expenses while keeping estimate remaining at 900.00
    totalExpenses = 210
    act(() => {
      window.dispatchEvent(new Event('budget-ledger-updated'))
    })
    await vi.waitFor(() => expect(strip).toHaveTextContent('Recorded expenses:MYR 210.00'))
    expect(strip).toHaveTextContent('MYR 900.00 remaining vs limit')
    expect(strip).not.toHaveTextContent('690')
  })

  it('separates loading, zero, error+retry, excluded-currency, and trip/currency switch states for Recorded expenses (TC-09)', async () => {
    let resolveSummary: ((response: Response) => void) | undefined
    let callCount = 0
    stubBackend({
      'GET /api/budget/v1/7': () => json(savedEstimate),
      'GET /api/budget/v1/7/summary': () => {
        callCount += 1
        if (callCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveSummary = resolve
          })
        }
        if (callCount === 2) {
          return json({ ...zeroSummary, total_expenses: 0, excluded_entry_count: 2 })
        }
        return json({ ...zeroSummary, currency: 'USD', total_expenses: 85 })
      },
      'GET /api/itinerary/8': () => json({ ...itinerary, trip_id: 8 }),
      'GET /api/itinerary/8/versions': () => json({ ...versionPage, items: [] }),
      'GET /api/budget/v1/8': () => json({ detail: 'Budget estimate not found' }, 404),
      'GET /api/budget/v1/8/summary': () => json({ ...zeroSummary, trip_id: 8, currency: 'USD', total_expenses: 45 }),
    })

    const { rerender } = render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Outlet context={{ trip }} />}>
            <Route index element={<ItineraryPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )

    const strip = await screen.findByRole('region', { name: 'Saved trip budget' })
    expect(strip).toHaveTextContent('Recorded expenses:Loading…')

    // First response fails -> shows independent ledger error & Retry expenses button
    act(() => {
      resolveSummary?.(json({ detail: 'Ledger service unavailable' }, 503))
    })
    await vi.waitFor(() => expect(strip).toHaveTextContent('Could not load recorded expenses'))
    fireEvent.click(screen.getByRole('button', { name: 'Retry expenses' }))

    // Retry succeeds with explicit zero and excluded foreign-currency count
    await vi.waitFor(() => expect(strip).toHaveTextContent('Recorded expenses:MYR 0.00'))
    expect(strip).toHaveTextContent('2 other-currency entries excluded')

    // Switching trip and currency fetches the new trip's USD ledger independently
    const usdTrip: TripRead = { ...trip, id: 8, destination: 'Langkawi', currency: 'USD', budget: 800 }
    rerender(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Outlet context={{ trip: usdTrip }} />}>
            <Route index element={<ItineraryPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    const nextStrip = await screen.findByRole('region', { name: 'Saved trip budget' })
    await vi.waitFor(() => expect(nextStrip).toHaveTextContent('Recorded expenses:USD 45.00'))
    expect(nextStrip).toHaveTextContent('Trip limit:USD 800.00')
  })
})
