/* eslint-disable react-refresh/only-export-components -- test-only helpers, never hot-reloaded */
/**
 * Test hosts for pages that use the shared trip state (task A03).
 *
 * Section pages (Budget, Itinerary, Journal):
 *   renderInTripHost(<BudgetPage />, { section: 'budget', trip: makeTestTrip({ budget: 600 }) })
 * renders the page at /trips/:id/<section> inside a parent that provides
 * useCurrentTrip(), useTripBudget() and a normal signed-in account, like
 * TripDetailPage does. Pass `budget` to start from earlier inputs or a ready
 * estimate.
 *
 * Assistant and trip form:
 *   renderWithTripDraft(<TripCreatePage />, { path: '/trips/new' })
 * renders inside TripDraftProvider for a normal account.
 *
 * Both return the Testing Library result plus `host`, which can switch the
 * account (`host.setUser(...)`) to check that nothing carries over.
 */
import { render, type RenderResult } from '@testing-library/react'
import { useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { MemoryRouter, Outlet, Route, Routes, useParams } from 'react-router'
import type { BudgetEstimate, TripRead, UserRead } from '../api/client'
import { CurrentUserContext } from '../components/RequireAuth/currentUser'
import {
  budgetReducer,
  createBudgetState,
  ticketFor,
  type BudgetInputs,
  type TripBudgetState,
} from '../lib/tripBudget'
import { useTripBudgetState, type TripOutletContext } from '../pages/tripContext'
import { TripDraftProvider } from '../pages/TripDraftProvider'
import { ThemeProvider } from '../theme/ThemeProvider'

/** A normal (non-admin) account. Never the built-in demo accounts. */
export const TEST_USER: UserRead = {
  id: 41,
  name: 'Test Traveller',
  email: 'traveller@example.test',
  created_at: '2026-12-15T00:00:00Z',
}

/** A second normal account, for "switch account" checks. */
export const OTHER_TEST_USER: UserRead = {
  id: 42,
  name: 'Other Traveller',
  email: 'other@example.test',
  created_at: '2026-12-15T00:00:00Z',
}

/** The Penang test trip from the plan (section 5); override any field. */
export function makeTestTrip(overrides: Partial<TripRead> = {}): TripRead {
  return {
    id: 7,
    user_id: TEST_USER.id,
    origin: 'Kuala Lumpur',
    destination: 'Penang',
    start_date: '2026-12-18',
    end_date: '2026-12-20',
    travellers: 2,
    budget: 1200,
    currency: 'MYR',
    interests: ['culture', 'nature'],
    request_text: null,
    created_at: '2026-12-15T00:00:00Z',
    updated_at: '2026-12-15T00:00:00Z',
    ...overrides,
  }
}

/** Where the budget state starts in the host. */
export interface TestBudgetStart {
  inputs?: Partial<BudgetInputs>
  /** A ready estimate for those inputs, as if it had just been calculated. */
  estimate?: BudgetEstimate
}

/** Build a budget state with these inputs (and a ready estimate, if given). */
export function testBudgetState(ownerId: number, trip: TripRead, start: TestBudgetStart = {}): TripBudgetState {
  let state = createBudgetState(ownerId, trip)
  if (start.inputs) state = budgetReducer(state, { type: 'setInputs', inputs: start.inputs })
  if (start.estimate) {
    state = budgetReducer(state, { type: 'begin', requestId: 1 })
    state = budgetReducer(state, { type: 'resolve', ticket: ticketFor(state, 1), estimate: start.estimate })
  }
  return state
}

export interface HostControls {
  /** Switch to another account (or sign out with null), like RequireAuth would. */
  setUser: (user: UserRead | null) => void
}

type HostResult = RenderResult & { host: HostControls }

interface AccountHostProps {
  initialUser: UserRead | null
  /** Receives the account switcher once mounted. */
  onSetUser: (setUser: (user: UserRead | null) => void) => void
  children: ReactNode
}

function AccountHost({ initialUser, onSetUser, children }: AccountHostProps) {
  const [user, setUser] = useState(initialUser)
  useEffect(() => onSetUser(setUser), [onSetUser])
  return <CurrentUserContext.Provider value={user}>{children}</CurrentUserContext.Provider>
}

/** Stands in for TripDetailPage: provides the trip and its budget state to the section. */
function TripHostFrame({ trips, budget }: { trips: TripRead[]; budget?: TestBudgetStart }) {
  const { tripId } = useParams()
  const trip = trips.find((candidate) => String(candidate.id) === tripId)
  if (!trip) return <p>No test trip with id {tripId}</p>
  return <TripHostState key={trip.id} trip={trip} budget={trip.id === trips[0].id ? budget : undefined} />
}

function TripHostState({ trip, budget }: { trip: TripRead; budget?: TestBudgetStart }) {
  const [currentTrip, setCurrentTrip] = useState(trip)
  const [initial] = useState(() => (budget ? testBudgetState(TEST_USER.id, trip, budget) : undefined))
  const state = useTripBudgetState(TEST_USER.id, currentTrip, initial)
  const context: TripOutletContext = { trip: currentTrip, budget: state, updateTrip: setCurrentTrip }
  return <Outlet context={context} />
}

export interface TripHostOptions {
  /** The trip to open; the first of `trips` by default. */
  trip?: TripRead
  /** More trips the test can navigate to, e.g. /trips/8/budget. */
  otherTrips?: TripRead[]
  /** Section route under the trip, e.g. "budget". */
  section: string
  budget?: TestBudgetStart
  user?: UserRead
  /** Extra routes to render next to the trip (e.g. a spy on /trips). */
  extraRoutes?: ReactNode
  /** Router state on arrival, e.g. tripCreatedState(). */
  routeState?: unknown
}

/** Render a section page as TripDetailPage would show it. */
export function renderInTripHost(page: ReactElement, options: TripHostOptions): HostResult {
  const trip = options.trip ?? makeTestTrip()
  const trips = [trip, ...(options.otherTrips ?? [])]
  const host: HostControls = { setUser: () => {} }
  const takeSetter = (setUser: HostControls['setUser']) => {
    host.setUser = setUser
  }
  const result = render(
    <AccountHost initialUser={options.user ?? TEST_USER} onSetUser={takeSetter}>
      <MemoryRouter initialEntries={[{ pathname: `/trips/${trip.id}/${options.section}`, state: options.routeState }]}>
        <Routes>
          <Route path="/trips/:tripId" element={<TripHostFrame trips={trips} budget={options.budget} />}>
            <Route path={options.section} element={page} />
          </Route>
          {options.extraRoutes}
        </Routes>
      </MemoryRouter>
    </AccountHost>,
  )
  return Object.assign(result, { host })
}

export interface DraftHostOptions {
  /** Where the page is mounted, e.g. "/trips/new" (default "/destination"). */
  path?: string
  user?: UserRead
  /** Router state for the first entry, e.g. newTripState('assistant'). */
  state?: unknown
  /** Extra routes inside the provider (e.g. the other page of the pair). */
  extraRoutes?: ReactNode
  /** A layout route around the page and the extra routes, e.g. <AssistantLayout />. */
  layout?: ReactElement
}

/** Render the assistant or the trip form inside TripDraftProvider. */
export function renderWithTripDraft(page: ReactElement, options: DraftHostOptions = {}): HostResult {
  const path = options.path ?? '/destination'
  const host: HostControls = { setUser: () => {} }
  const takeSetter = (setUser: HostControls['setUser']) => {
    host.setUser = setUser
  }
  const routes = (
    <>
      <Route path={path} element={page} />
      {options.extraRoutes}
    </>
  )
  const result = render(
    <ThemeProvider>
      <AccountHost initialUser={options.user ?? TEST_USER} onSetUser={takeSetter}>
        <MemoryRouter initialEntries={[{ pathname: path, state: options.state }]}>
          <Routes>
            <Route
              element={
                <TripDraftProvider>
                  <Outlet />
                </TripDraftProvider>
              }
            >
              {options.layout ? <Route element={options.layout}>{routes}</Route> : routes}
            </Route>
          </Routes>
        </MemoryRouter>
      </AccountHost>
    </ThemeProvider>,
  )
  return Object.assign(result, { host })
}
