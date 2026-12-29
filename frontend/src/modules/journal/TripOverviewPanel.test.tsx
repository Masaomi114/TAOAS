import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  type BudgetEstimateSnapshot,
  type BudgetSummary,
  type Itinerary,
  type ItineraryItem,
  type TripRead,
} from '../../api/client'
import { TripOverviewPanel } from './TripOverviewPanel'

const baseTrip: TripRead = {
  id: 7,
  user_id: 5,
  origin: 'Kuala Lumpur',
  destination: 'Penang',
  start_date: '2027-01-08',
  end_date: '2027-01-10',
  travellers: 2,
  budget: 1500,
  currency: 'MYR',
  interests: ['heritage', 'local markets'],
  request_text: null,
  created_at: '2026-12-18T00:00:00Z',
  updated_at: '2026-12-18T00:00:00Z',
}

function makeStop(itemId: number, id: string, name: string, isFirst = true): ItineraryItem {
  return {
    item_id: itemId,
    start_time: isFirst ? '09:00:00' : '11:30:00',
    end_time: isFirst ? '10:30:00' : '13:00:00',
    travel_time_from_previous_min: isFirst ? null : 15,
    travel_time_status: isFirst ? 'not_applicable' : 'available',
    travel_time_source: isFirst ? null : 'openrouteservice',
    travel_time_estimate: isFirst
      ? null
      : {
          minutes: 15,
          is_estimate: true,
          source: 'openrouteservice',
          retrieved_at: '2026-12-18T00:00:00Z',
        },
    priority: 'high',
    locked: isFirst,
    reminders: ['Respect temple dress code.'],
    reminder_notes: [{ text: 'Respect temple dress code.', source: 'M3 guidance' }],
    attraction: {
      attraction_id: id,
      name,
      type: 'historical',
      lat: 5.41,
      lng: 100.33,
      coordinates_status: 'available',
      is_custom: false,
      opening_hours: null,
      opening_hours_status: 'unavailable',
      visit_duration_min: 90,
      source: 'M3 catalog',
      retrieved_at: '2026-12-18T00:00:00Z',
      visit_duration_estimate: {
        minutes: 90,
        is_estimate: true,
        source: 'M3 catalog',
        retrieved_at: '2026-12-18T00:00:00Z',
      },
    },
  }
}

function makeSampleItinerary(dayDates: string[], isStale = false): Itinerary {
  return {
    trip_id: 7,
    version: 2,
    generated_at: '2026-12-18T01:00:00Z',
    timezone: 'Asia/Kuala_Lumpur',
    is_stale: isStale,
    conflicts: [],
    input_snapshot: {
      id: 7,
      origin: 'Kuala Lumpur',
      destination: 'Penang',
      start_date: dayDates[0],
      end_date: dayDates[dayDates.length - 1],
      travellers: 2,
      budget: 1500,
      currency: 'MYR',
      interests: ['heritage'],
      request_text: null,
      timezone: 'Asia/Kuala_Lumpur',
      updated_at: '2026-12-18T00:00:00Z',
    },
    generation_input: {
      attractions: [],
      preserve_locked: true,
      day_start_time: '09:00:00',
      day_end_time: '18:00:00',
      travel_mode: 'driving',
      overflow: 'keep',
    },
    unscheduled: [],
    change_kind: 'generated',
    days: dayDates.map((date, idx) => ({
      date,
      items: [makeStop(100 + idx, `stop-${idx + 1}`, `Stop Day ${idx + 1}`)],
    })),
  }
}

const estimate600: BudgetEstimateSnapshot = {
  estimate_id: 4,
  trip_id: 7,
  currency: 'MYR',
  budget: 1500,
  transport: {
    amount: 240,
    amount_status: 'available',
    source: 'user_input',
    is_estimate: true,
    retrieved_at: '2026-12-18T00:30:00Z',
    details: 'Round-trip train for 2 travellers',
  },
  accommodation: {
    nights: 2,
    rooms: 1,
    price_per_night: 180,
    price_per_night_status: 'available',
    amount: 360,
    amount_status: 'available',
    location: null,
    location_status: 'unavailable',
    source: 'user_input',
    is_estimate: true,
    retrieved_at: '2026-12-18T00:30:00Z',
  },
  total: 600,
  total_status: 'available',
  difference: 900,
  difference_status: 'available',
  over_budget: false,
  over_budget_status: 'available',
  is_estimate: true,
  estimated_at: '2026-12-18T00:30:00Z',
  input_snapshot: {
    trip: {
      id: 7,
      origin: 'Kuala Lumpur',
      destination: 'Penang',
      start_date: '2027-01-08',
      end_date: '2027-01-10',
      travellers: 2,
      budget: 1500,
      currency: 'MYR',
      interests: ['heritage', 'local markets'],
      request_text: null,
      timezone: 'Asia/Kuala_Lumpur',
      updated_at: '2026-12-18T00:00:00Z',
    },
    transport_mode: 'train',
    transport_price: 240,
    accommodation_price_per_night: 180,
    rooms: 1,
  },
  calculation_version: 'v1',
}

const ledger125: BudgetSummary = {
  trip_id: 7,
  currency: 'MYR',
  total_income: 0,
  total_expenses: 125,
  travel_expenses: 45,
  accommodation_expenses: 0,
  other_expenses: 80,
  travel_remaining: { amount: null, amount_status: 'unavailable' },
  accommodation_remaining: { amount: null, amount_status: 'unavailable' },
  other_remaining: { amount: null, amount_status: 'unavailable' },
  excluded_entry_count: 0,
}

function stubBudgetFetch(
  estimateRes: Response = new Response(JSON.stringify(estimate600), { status: 200 }),
  summaryRes: Response = new Response(JSON.stringify(ledger125), { status: 200 }),
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path === '/api/budget/v1/7') return estimateRes.clone()
      if (path === '/api/budget/v1/7/summary') return summaryRes.clone()
      throw new Error(`Unexpected fetch ${path}`)
    }),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('TripOverviewPanel', () => {
  it('renders 3-column daily stops, triggers stop-linked writing, and separates budget metrics (AT06)', async () => {
    stubBudgetFetch()
    const onWriteForStop = vi.fn()
    const itinerary = makeSampleItinerary(['2027-01-08', '2027-01-09', '2027-01-10'])

    render(
      <MemoryRouter>
        <TripOverviewPanel
          trip={baseTrip}
          itinerary={itinerary}
          itineraryError={undefined}
          itineraryLoading={false}
          onRetryItinerary={vi.fn()}
          postCount={2}
          activeView="overview"
          highlightedItemId={null}
          locateToken={0}
          onWriteForStop={onWriteForStop}
          onWriteStandalone={vi.fn()}
          onOpenPosts={vi.fn()}
          onBackToOverview={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Your Penang trip' })).toBeInTheDocument()
    expect(screen.getByText(/Itinerary v2/)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Day 1' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Day 2' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Day 3' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Write about Stop Day 2' }))
    expect(onWriteForStop).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: 101,
        placeName: 'Stop Day 2',
        dayDate: '2027-01-09',
        dayNumber: 2,
      }),
      expect.any(HTMLButtonElement),
    )

    const budgetRegion = await screen.findByRole('region', { name: 'Trip budget summary' })
    expect(within(budgetRegion).getByText('MYR 1,500.00')).toBeInTheDocument()
    expect(within(budgetRegion).getByText('MYR 600.00')).toBeInTheDocument()
    expect(within(budgetRegion).getByText('MYR 900.00 under trip limit')).toBeInTheDocument()
    expect(within(budgetRegion).getByText('MYR 125.00')).toBeInTheDocument()
    // Never sums 600 + 125 = 725
    expect(budgetRegion).not.toHaveTextContent('725')
  })

  it('pages >3-day itineraries and auto-jumps when locating a stop on Day 5 (AT16, P10)', () => {
    stubBudgetFetch()
    const fiveDays = makeSampleItinerary([
      '2027-01-08',
      '2027-01-09',
      '2027-01-10',
      '2027-01-11',
      '2027-01-12',
    ])
    const fiveDayTrip = { ...baseTrip, end_date: '2027-01-12' }

    const { rerender } = render(
      <MemoryRouter>
        <TripOverviewPanel
          trip={fiveDayTrip}
          itinerary={fiveDays}
          itineraryError={undefined}
          itineraryLoading={false}
          onRetryItinerary={vi.fn()}
          postCount={1}
          activeView="overview"
          highlightedItemId={null}
          locateToken={0}
          onWriteForStop={vi.fn()}
          onWriteStandalone={vi.fn()}
          onOpenPosts={vi.fn()}
          onBackToOverview={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Stop Day 1')).toBeInTheDocument()
    expect(screen.queryByText('Stop Day 5')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Next days' }))
    expect(screen.getByText('Stop Day 5')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Day 1' }))
    expect(screen.getByText('Stop Day 1')).toBeInTheDocument()

    // Locate item_id 104 on Day 5 from a saved post
    rerender(
      <MemoryRouter>
        <TripOverviewPanel
          trip={fiveDayTrip}
          itinerary={fiveDays}
          itineraryError={undefined}
          itineraryLoading={false}
          onRetryItinerary={vi.fn()}
          postCount={1}
          activeView="overview"
          highlightedItemId={104}
          locateToken={1}
          onWriteForStop={vi.fn()}
          onWriteStandalone={vi.fn()}
          onOpenPosts={vi.fn()}
          onBackToOverview={vi.fn()}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('Stop Day 5')).toBeInTheDocument()
  })

  it('handles missing (404), outdated (is_stale), and failed (500) itineraries independently (AT12)', async () => {
    stubBudgetFetch()
    const notFoundError = new ApiError('Itinerary not found', 404, 'not_found')
    const serverError = new ApiError('Database unavailable', 500, 'server')
    const onRetry = vi.fn()

    const { rerender } = render(
      <MemoryRouter>
        <TripOverviewPanel
          trip={baseTrip}
          itinerary={undefined}
          itineraryError={notFoundError}
          itineraryLoading={false}
          onRetryItinerary={onRetry}
          postCount={0}
          activeView="overview"
          highlightedItemId={null}
          locateToken={0}
          onWriteForStop={vi.fn()}
          onWriteStandalone={vi.fn()}
          onOpenPosts={vi.fn()}
          onBackToOverview={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('No daily itinerary yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Write without itinerary' })).toBeInTheDocument()

    // Outdated itinerary hides stale stop write buttons
    rerender(
      <MemoryRouter>
        <TripOverviewPanel
          trip={baseTrip}
          itinerary={makeSampleItinerary(['2027-01-08', '2027-01-09'], true)}
          itineraryError={undefined}
          itineraryLoading={false}
          onRetryItinerary={onRetry}
          postCount={0}
          activeView="overview"
          highlightedItemId={null}
          locateToken={0}
          onWriteForStop={vi.fn()}
          onWriteStandalone={vi.fn()}
          onOpenPosts={vi.fn()}
          onBackToOverview={vi.fn()}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('Daily itinerary needs replanning')).toBeInTheDocument()
    expect(screen.queryByText('Stop Day 1')).not.toBeInTheDocument()

    // 500 error allows local retry while budget bar stays intact
    rerender(
      <MemoryRouter>
        <TripOverviewPanel
          trip={baseTrip}
          itinerary={undefined}
          itineraryError={serverError}
          itineraryLoading={false}
          onRetryItinerary={onRetry}
          postCount={0}
          activeView="overview"
          highlightedItemId={null}
          locateToken={0}
          onWriteForStop={vi.fn()}
          onWriteStandalone={vi.fn()}
          onOpenPosts={vi.fn()}
          onBackToOverview={vi.fn()}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('Could not load the daily itinerary')).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Trip budget summary' })).toHaveTextContent('MYR 1,500.00')
  })
})
