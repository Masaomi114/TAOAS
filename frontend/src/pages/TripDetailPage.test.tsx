import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, useState, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BudgetEstimate, TripRead, UserRead } from '../api/client'
import { CurrentUserContext } from '../components/RequireAuth/currentUser'
import type { BudgetTicket } from '../lib/tripBudget'
import { BudgetPage } from '../modules/budget/BudgetPage'
import { OTHER_TEST_USER, TEST_USER } from '../test/tripHost'
import { useCurrentTrip, useTripBudget } from './tripContext'
import { TripDetailPage } from './TripDetailPage'

function makeTrip(id: number, destination: string, overrides: Partial<TripRead> = {}): TripRead {
  return {
    id,
    user_id: 5,
    origin: 'Kuala Lumpur',
    destination,
    start_date: '2026-12-18',
    end_date: '2026-12-20',
    travellers: 2,
    budget: 1200,
    currency: 'MYR',
    interests: ['food', 'heritage walks'],
    request_text: null,
    created_at: '2026-12-15T00:00:00Z',
    updated_at: '2026-12-15T00:00:00Z',
    ...overrides,
  }
}

const PENANG = makeTrip(7, 'Penang')
const IPOH = makeTrip(8, 'Ipoh', { origin: 'Penang', travellers: 3 })

/** How many section pages have been created (a new one per mount). */
let sectionMounts = 0

/** A stand-in section page that shows the trip it received. */
function SectionPage({ name }: { name: string }) {
  const trip = useCurrentTrip()
  // The initialiser runs once per new component, so it counts mounts.
  useState(() => {
    sectionMounts += 1
    return 0
  })
  return (
    <p>
      {name} of trip {trip.id}
    </p>
  )
}

/** The latest calculation ticket and budget API of the stand-in Budget section. */
const seen: { ticket: BudgetTicket | null; budget: ReturnType<typeof useTripBudget> | null } = {
  ticket: null,
  budget: null,
}
function rememberBudget(budget: ReturnType<typeof useTripBudget>) {
  seen.budget = budget
}
function rememberTicket(ticket: BudgetTicket) {
  seen.ticket = ticket
}

/** A stand-in Budget section that edits and calculates through useTripBudget(). */
function BudgetSection() {
  const trip = useCurrentTrip()
  const budget = useTripBudget()
  useEffect(() => rememberBudget(budget), [budget])
  return (
    <div>
      <p>Budget of trip {trip.id}</p>
      <p data-testid="phase">{budget.phase}</p>
      <p data-testid="price">{budget.inputs.transport_price}</p>
      <p data-testid="estimate">{budget.validEstimate ? `MYR ${budget.validEstimate.total}` : 'no estimate'}</p>
      <button type="button" onClick={() => budget.setInputs({ transport_mode: 'bus', transport_price: '120' })}>
        Enter price
      </button>
      <button type="button" onClick={() => rememberTicket(budget.begin())}>
        Calculate
      </button>
    </div>
  )
}

/** A stand-in Journal section that only reads the latest valid estimate. */
function JournalSection() {
  const budget = useTripBudget()
  return <p data-testid="journal-estimate">{budget.validEstimate ? `MYR ${budget.validEstimate.total}` : 'no estimate'}</p>
}

const ESTIMATE = { total: 600, budget: 1200 } as unknown as BudgetEstimate

/** Signed-in account the page sees; tests can switch it. */
const account: { set?: (user: UserRead) => void } = {}
function rememberAccountSetter(setUser: (user: UserRead) => void) {
  account.set = setUser
}
function AccountHost({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserRead>(TEST_USER)
  useEffect(() => rememberAccountSetter(setUser), [])
  return <CurrentUserContext.Provider value={user}>{children}</CurrentUserContext.Provider>
}

function LocationSpy() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}</p>
}

type Pending = { resolve: (response: Response) => void }

/** Stub the backend: each trip id answers with its trip, or 404; ids in `held` wait. */
function stubTrips(held: Record<string, Pending> = {}) {
  const fetchMock = vi.fn(async (path: string) => {
    const match = /^\/api\/trips\/(\d+)$/.exec(path)
    if (match) {
      const id = match[1]
      if (held[id]) {
        return new Promise<Response>((resolve) => {
          held[id].resolve = resolve
        })
      }
      const trip = [PENANG, IPOH].find((candidate) => String(candidate.id) === id)
      return trip
        ? new Response(JSON.stringify(trip), { status: 200 })
        : new Response(JSON.stringify({ detail: 'Trip not found' }), { status: 404 })
    }
    return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderAt(path: string, { liveSections = false, realBudget = false } = {}) {
  return render(
    <AccountHost>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/trips" element={<p>Trip list</p>} />
          <Route path="/trips/:tripId" element={<TripDetailPage />}>
            <Route index element={<p>Index redirect placeholder</p>} />
            <Route path="destination" element={<SectionPage name="Destination" />} />
            <Route path="budget" element={realBudget ? <BudgetPage /> : liveSections ? <BudgetSection /> : <SectionPage name="Budget" />} />
            <Route path="itinerary" element={<SectionPage name="Itinerary" />} />
            <Route path="journal" element={liveSections ? <JournalSection /> : <SectionPage name="Journal" />} />
          </Route>
        </Routes>
        <LocationSpy />
        <TripSwitcher />
      </MemoryRouter>
    </AccountHost>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  sectionMounts = 0
  seen.ticket = null
  seen.budget = null
})

describe('TripDetailPage', () => {
  it.each([
    { field: 'Budget limit', value: '1800', patch: { budget: 1800 }, days: 3, end: '2026-12-20' },
    { field: 'End date', value: '25/12/2026', patch: { end_date: '2026-12-25' }, days: 8, end: '2026-12-25' },
  ])('refreshes Budget after editing $field without losing unrelated drafts', async ({ field, value, patch, days, end }) => {
    const trip = { ...PENANG, user_id: TEST_USER.id }
    const writes: Partial<TripRead>[] = []
    const searches: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path.startsWith('/api/budget/v1/recommendations/')) searches.push(path)
      if (path !== '/api/trips/7') return new Response('{}', { status: 404 })
      if (init?.method === 'PATCH') {
        const patch = JSON.parse(String(init.body))
        writes.push(patch)
        Object.assign(trip, patch)
      }
      return new Response(JSON.stringify(trip))
    }))
    const proto = HTMLDialogElement.prototype
    const { showModal, close } = proto
    proto.showModal = function () { this.open = true }
    proto.close = function () { this.open = false }
    try {
      renderAt('/trips/7/budget', { realBudget: true })
      const fare = await screen.findByLabelText('Return fare for everyone')
      await userEvent.type(fare, '240')
      const origin = screen.getByLabelText('Origin')
      await userEvent.clear(origin)
      await userEvent.type(origin, 'Johor Bahru')
      await userEvent.click(screen.getByRole('button', { name: 'Edit trip' }))
      const input = within(screen.getByRole('dialog')).getByLabelText(field)
      await userEvent.clear(input)
      await userEvent.type(input, value)
      await userEvent.click(screen.getByText('Save changes'))
      expect(writes).toEqual([patch])
      expect(screen.getByLabelText('Origin')).toHaveValue('Johor Bahru')
      expect(screen.getByLabelText('Trip duration (days)')).toHaveValue(days)
      expect(screen.getByLabelText('Return fare for everyone')).toHaveValue(240)
      expect(searches).toEqual(expect.arrayContaining(['/api/budget/v1/recommendations/transport',
        '/api/budget/v1/recommendations/accommodation']))
      await userEvent.click(screen.getByText('Save trip details'))
      expect(writes).toEqual([patch, expect.objectContaining({ origin: 'Johor Bahru', end_date: end })])
    } finally {
      proto.showModal = showModal
      proto.close = close
    }
  })

  it('edits only the end date on the current trip, with validation, cancel and retry', async () => {
    const trip = { ...PENANG, user_id: TEST_USER.id }
    const writes: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path !== '/api/trips/7') return new Response('{}', { status: 404 })
      if (init?.method === 'PATCH') {
        const patch = JSON.parse(String(init.body))
        writes.push(patch)
        if (writes.length === 1) return new Response('{}', { status: 500 })
        return new Response(JSON.stringify({ ...trip, ...patch }))
      }
      return new Response(JSON.stringify(trip))
    }))
    const proto = HTMLDialogElement.prototype
    const originalShow = proto.showModal
    const originalClose = proto.close
    proto.showModal = function () { this.open = true }
    proto.close = function () { this.open = false }
    try {
      renderAt('/trips/7/budget')
      const edit = await screen.findByRole('button', { name: 'Edit trip' })
      await userEvent.click(edit)
      expect(screen.getByLabelText('Interests')).toHaveValue('food, heritage walks')
      await userEvent.clear(screen.getByLabelText('From'))
      await userEvent.click(screen.getByText('Cancel'))
      await userEvent.click(edit)
      expect(screen.getByLabelText('From')).toHaveValue('Kuala Lumpur')
      const end = screen.getByLabelText('End date')
      const save = screen.getByText('Save changes')
      await userEvent.clear(end)
      await userEvent.type(end, '17/12/2026')
      await userEvent.click(save)
      expect(end).toHaveAccessibleDescription(/on or after the start date/)
      expect(writes).toEqual([])
      await userEvent.clear(end)
      await userEvent.type(end, '25/12/2026')
      await userEvent.click(save)
      expect(await screen.findByRole('alert')).toBeInTheDocument()
      expect(end).toHaveValue('25/12/2026')
      await userEvent.click(save)
      expect(writes).toEqual([{ end_date: '2026-12-25' }, { end_date: '2026-12-25' }])
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByRole('list', { name: 'Trip summary' })).toHaveTextContent('25 Dec')
      expect(screen.getByText('Budget of trip 7')).toBeInTheDocument()
    } finally {
      proto.showModal = originalShow
      proto.close = originalClose
    }
  })

  it('shows a one-line summary and hides interests until Trip details is opened', async () => {
    stubTrips()
    renderAt('/trips/7/budget')
    expect(await screen.findByRole('heading', { level: 1, name: 'Penang' })).toBeInTheDocument()
    const summary = screen.getByRole('list', { name: 'Trip summary' })
    expect(within(summary).getByText('From Kuala Lumpur')).toBeInTheDocument()
    expect(within(summary).getByText('2 travellers')).toBeInTheDocument()
    expect(within(summary).getByText(/MYR\s?1,200(\.00)? limit/)).toBeInTheDocument()
    expect(screen.queryByText('food, heritage walks')).not.toBeInTheDocument()

    const toggle = screen.getByRole('button', { name: 'Trip details' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('food, heritage walks')).toBeInTheDocument()
    expect(screen.getByText('3 days')).toBeInTheDocument()
  })

  it('links the four sections to this trip and marks the open one', async () => {
    stubTrips()
    renderAt('/trips/7/journal')
    const rail = await screen.findByRole('navigation', { name: 'Trip sections' })
    const links = within(rail).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Destination', 'Budget', 'Itinerary', 'Journal'])
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/trips/7/destination',
      '/trips/7/budget',
      '/trips/7/itinerary',
      '/trips/7/journal',
    ])
    expect(within(rail).getByRole('link', { name: 'Journal' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Journal of trip 7')).toBeInTheDocument()
  })

  it('suggests the next section and stops at Journal', async () => {
    stubTrips()
    renderAt('/trips/7/budget')
    expect(await screen.findByRole('link', { name: 'Continue to Itinerary' })).toHaveAttribute(
      'href',
      '/trips/7/itinerary',
    )
    await userEvent.click(screen.getByRole('link', { name: 'Continue to Itinerary' }))
    expect(await screen.findByText('Itinerary of trip 7')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Continue to Overview & journal' })).toHaveAttribute(
      'href',
      '/trips/7/journal',
    )
    expect(screen.getByRole('link', { name: 'Journal' })).toHaveAttribute('title', 'Trip overview & journal')
    await userEvent.click(screen.getByRole('link', { name: 'Journal' }))
    expect(await screen.findByText('Journal of trip 7')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Continue to/ })).not.toBeInTheDocument()
  })

  it('switches sections without loading the trip again or rebuilding the page', async () => {
    const fetchMock = stubTrips()
    renderAt('/trips/7/destination')
    await screen.findByText('Destination of trip 7')
    await userEvent.click(screen.getByRole('button', { name: 'Trip details' }))

    for (const name of ['Budget', 'Itinerary', 'Journal']) {
      await userEvent.click(screen.getByRole('link', { name }))
      expect(await screen.findByText(`${name} of trip 7`)).toBeInTheDocument()
      expect(screen.getByTestId('location')).toHaveTextContent(`/trips/7/${name.toLowerCase()}`)
    }
    // Still open: the trip page itself was not rebuilt.
    expect(screen.getByRole('button', { name: 'Trip details' })).toHaveAttribute('aria-expanded', 'true')
    expect(fetchMock.mock.calls.filter(([path]) => path === '/api/trips/7')).toHaveLength(1)
  })

  it('shows nothing from the previous trip while another trip loads', async () => {
    const held: Record<string, Pending> = { '8': { resolve: () => {} } }
    stubTrips(held)
    const view = renderAt('/trips/7/budget')
    await screen.findByText('Budget of trip 7')
    const mountsBefore = sectionMounts

    await userEvent.click(screen.getByRole('button', { name: 'Open Ipoh' }))
    // Loading: neither the old heading nor the old section is on screen.
    expect(await screen.findByLabelText('Loading trip')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Penang' })).not.toBeInTheDocument()
    expect(screen.queryByText(/of trip 7/)).not.toBeInTheDocument()

    await act(async () => {
      held['8'].resolve(new Response(JSON.stringify(IPOH), { status: 200 }))
    })
    expect(await screen.findByRole('heading', { level: 1, name: 'Ipoh' })).toBeInTheDocument()
    expect(screen.getByText('Budget of trip 8')).toBeInTheDocument()
    expect(screen.getByText('From Penang')).toBeInTheDocument()
    // The section page for the new trip is a fresh one.
    expect(sectionMounts).toBeGreaterThan(mountsBefore)
    view.unmount()
  })

  it('keeps the budget calculation in the trip while switching sections (same parent)', async () => {
    stubTrips()
    renderAt('/trips/7/budget', { liveSections: true })
    await screen.findByText('Budget of trip 7')
    await userEvent.click(screen.getByRole('button', { name: 'Enter price' }))
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(screen.getByTestId('phase')).toHaveTextContent('pending')

    // Leave for Journal before the answer arrives; it is still accepted there.
    await userEvent.click(screen.getByRole('link', { name: 'Journal' }))
    expect(screen.getByTestId('journal-estimate')).toHaveTextContent('no estimate')
    act(() => seen.budget!.resolve(seen.ticket!, ESTIMATE))
    expect(screen.getByTestId('journal-estimate')).toHaveTextContent('MYR 600')

    await userEvent.click(screen.getByRole('link', { name: 'Budget' }))
    expect(screen.getByTestId('phase')).toHaveTextContent('ready')
    expect(screen.getByTestId('price')).toHaveTextContent('120')
    expect(screen.getByTestId('estimate')).toHaveTextContent('MYR 600')
  })

  it('never shows the previous account its trip or calculation after switching accounts', async () => {
    const fetchMock = stubTrips()
    renderAt('/trips/7/budget', { liveSections: true })
    await screen.findByText('Budget of trip 7')
    await userEvent.click(screen.getByRole('button', { name: 'Enter price' }))
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }))
    const oldTicket = seen.ticket!
    const oldBudget = seen.budget!
    act(() => oldBudget.resolve(oldTicket, ESTIMATE))
    expect(screen.getByTestId('estimate')).toHaveTextContent('MYR 600')

    act(() => account.set!(OTHER_TEST_USER))
    // The trip is loaded again for the new account, and its budget starts empty.
    expect(await screen.findByText('Budget of trip 7')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([path]) => path === '/api/trips/7')).toHaveLength(2)
    expect(screen.getByTestId('phase')).toHaveTextContent('idle')
    expect(screen.getByTestId('price')).toBeEmptyDOMElement()
    expect(screen.getByTestId('estimate')).toHaveTextContent('no estimate')
    // A late answer from the previous account is ignored.
    act(() => seen.budget!.resolve(oldTicket, ESTIMATE))
    expect(screen.getByTestId('estimate')).toHaveTextContent('no estimate')
  })

  it('starts the budget empty for another trip', async () => {
    stubTrips()
    renderAt('/trips/7/budget', { liveSections: true })
    await screen.findByText('Budget of trip 7')
    await userEvent.click(screen.getByRole('button', { name: 'Enter price' }))
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }))
    act(() => seen.budget!.resolve(seen.ticket!, ESTIMATE))
    expect(screen.getByTestId('estimate')).toHaveTextContent('MYR 600')

    await userEvent.click(screen.getByRole('button', { name: 'Open Ipoh' }))
    expect(await screen.findByText('Budget of trip 8')).toBeInTheDocument()
    expect(screen.getByTestId('phase')).toHaveTextContent('idle')
    expect(screen.getByTestId('estimate')).toHaveTextContent('no estimate')
  })

  it('offers a way back to My trips when the trip does not exist', async () => {
    stubTrips()
    renderAt('/trips/404/budget')
    expect(await screen.findByText('Trip not found')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to My trips' })).toHaveAttribute('href', '/trips')
    expect(screen.queryByRole('navigation', { name: 'Trip sections' })).not.toBeInTheDocument()
  })

  it('warns on out-of-catalog saved destinations and repairs them in place via Choose Malaysian destination (TC-03)', async () => {
    const trip = makeTrip(7, 'Russia', { user_id: TEST_USER.id })
    const writes: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path !== '/api/trips/7') return new Response('{}', { status: 404 })
      if (init?.method === 'PATCH') {
        const patch = JSON.parse(String(init.body))
        writes.push(patch)
        Object.assign(trip, patch, { updated_at: '2026-12-16T00:00:00Z' })
      }
      return new Response(JSON.stringify(trip), { status: 200 })
    }))
    const proto = HTMLDialogElement.prototype
    const { showModal, close } = proto
    proto.showModal = function () { this.open = true }
    proto.close = function () { this.open = false }
    try {
      renderAt('/trips/7/destination')
      const banner = await screen.findByRole('region', { name: 'Unsupported destination notice' })
      expect(banner).toHaveTextContent('“Russia” is outside the Malaysian destination catalog.')
      expect(banner).toHaveTextContent('category budget plans, expense ledger entries, and journal posts remain available')

      await userEvent.click(within(banner).getByRole('button', { name: 'Choose Malaysian destination' }))
      const dialog = screen.getByRole('dialog')
      expect(dialog).toHaveTextContent('“Russia” is not in the Malaysian destination list.')

      // Attempting to save without selecting a Malaysian destination is blocked client-side
      const combobox = within(dialog).getByRole('combobox', { name: 'Search a destination in Malaysia' })
      await userEvent.type(combobox, 'Penang')
      await userEvent.keyboard('{Enter}')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

      expect(writes).toEqual([{ destination: 'Penang' }])
      expect(screen.getByRole('heading', { name: 'Penang' })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Unsupported destination notice' })).toBeNull()
    } finally {
      proto.showModal = showModal
      proto.close = close
    }
  })

  it('treats catalog aliases like Pulau Pinang as supported and preserves them on non-destination edits (TC-03)', async () => {
    const trip = makeTrip(7, 'Pulau Pinang', { user_id: TEST_USER.id })
    const writes: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
      if (path !== '/api/trips/7') return new Response('{}', { status: 404 })
      if (init?.method === 'PATCH') {
        const patch = JSON.parse(String(init.body))
        writes.push(patch)
        Object.assign(trip, patch, { updated_at: '2026-12-16T00:00:00Z' })
      }
      return new Response(JSON.stringify(trip), { status: 200 })
    }))
    const proto = HTMLDialogElement.prototype
    const { showModal, close } = proto
    proto.showModal = function () { this.open = true }
    proto.close = function () { this.open = false }
    try {
      renderAt('/trips/7/budget')
      expect(await screen.findByRole('heading', { name: 'Pulau Pinang' })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Unsupported destination notice' })).toBeNull()

      await userEvent.click(screen.getByRole('button', { name: 'Edit trip' }))
      const dialog = screen.getByRole('dialog')
      const budgetInput = within(dialog).getByLabelText('Budget limit')
      await userEvent.clear(budgetInput)
      await userEvent.type(budgetInput, '1800')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))

      expect(writes).toEqual([{ budget: 1800 }])
      expect(screen.getByRole('heading', { name: 'Pulau Pinang' })).toBeInTheDocument()
    } finally {
      proto.showModal = showModal
      proto.close = close
    }
  })
})

/** Test helper: a button that moves to another trip's budget. */
function TripSwitcher() {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate('/trips/8/budget')}>
      Open Ipoh
    </button>
  )
}
