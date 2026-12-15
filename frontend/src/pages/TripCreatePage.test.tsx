import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, Route, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithTripDraft } from '../test/tripHost'
import { TripCreatePage } from './TripCreatePage'
import { newTripState, tripCreateReturn } from './tripCreateOrigin'
import { useTripDraft } from './tripDraftContext'

afterEach(() => vi.unstubAllGlobals())

const CREATED = {
  id: 42,
  user_id: 41,
  origin: 'Kuala Lumpur',
  destination: 'Penang',
  start_date: '2026-12-18',
  end_date: '2026-12-20',
  travellers: 2,
  budget: 1200,
  currency: 'MYR',
  interests: [],
  request_text: null,
  created_at: '2026-12-15T00:00:00Z',
  updated_at: '2026-12-15T00:00:00Z',
}

const TRIP_CREATE_KEYS = [
  'budget',
  'currency',
  'destination',
  'end_date',
  'interests',
  'origin',
  'request_text',
  'start_date',
  'travellers',
].sort()

type Pending = { resolve: (response: Response) => void; reject: (error: unknown) => void }

/** Stub the backend: POST /api/trips answers with `answer()` or waits in `held`. */
function stubBackend(answer?: () => Response, held?: Pending[]) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/trips' && init?.method === 'POST') {
      if (held) return new Promise<Response>((resolve, reject) => held.push({ resolve, reject }))
      return answer ? answer() : new Response(JSON.stringify(CREATED), { status: 201 })
    }
    return new Response('{"detail":"Not found"}', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const tripPosts = (fetchMock: ReturnType<typeof stubBackend>) =>
  fetchMock.mock.calls.filter(([path, init]) => path === '/api/trips' && init?.method === 'POST')

function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-')
  return `${day}/${month}/${year}`
}

async function chooseDestination(text: string) {
  await userEvent.type(screen.getByRole('combobox', { name: 'Search a destination in Malaysia' }), text)
  await userEvent.keyboard('{Enter}')
}

/** Fill the form; dates and budget can be changed per test. */
async function fillForm({ start = '2026-12-18', end = '2026-12-20', budget = '1200' } = {}) {
  await userEvent.type(screen.getByLabelText('From'), 'Kuala Lumpur')
  await chooseDestination('Penang')
  await userEvent.type(screen.getByLabelText('Start date'), formatDate(start))
  await userEvent.type(screen.getByLabelText('End date'), formatDate(end))
  await userEvent.type(screen.getByLabelText('Budget limit'), budget)
}

/** Where the router ended up, with its state. */
function Landed() {
  const location = useLocation()
  return (
    <p data-testid="landed">
      {location.pathname} {JSON.stringify(location.state)}
    </p>
  )
}

/** A stand-in assistant page sharing the same draft provider. */
function AssistantProbe() {
  const draft = useTripDraft()
  return (
    <div>
      <p>Assistant</p>
      <p data-testid="assistant-origin">{draft.fields.origin}</p>
      <button type="button" onClick={() => draft.setManual('origin', 'Ipoh')}>
        Chat says Ipoh
      </button>
      <Link to="/trips/new" state={newTripState('assistant', draft.activeId ?? undefined)}>
        Review trip details
      </Link>
      <Link to="/trips/new" state={newTripState('trips')}>
        New trip from My trips
      </Link>
    </div>
  )
}

function renderForm(state?: unknown) {
  return renderWithTripDraft(<TripCreatePage />, {
    path: '/trips/new',
    state,
    extraRoutes: (
      <>
        <Route path="/trips/:tripId/destination" element={<Landed />} />
        <Route path="/destination" element={<AssistantProbe />} />
        <Route path="/trips" element={<Landed />} />
      </>
    ),
  })
}

describe('TripCreatePage checks', () => {
  it('asks for required fields and a listed destination before sending anything', async () => {
    const fetchMock = stubBackend()
    renderForm()
    await userEvent.click(screen.getByRole('button', { name: 'Create trip' }))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByLabelText('From')).toHaveAccessibleDescription(/This field is required./)
    expect(screen.getByText('Choose a destination from the Malaysian list.')).toBeInTheDocument()
  })

  it('shows the date error together with other field errors, without sending', async () => {
    const fetchMock = stubBackend()
    renderForm()
    await fillForm({ start: '2026-12-20', end: '2026-12-18', budget: '-1' })
    await userEvent.click(screen.getByRole('button', { name: 'Create trip' }))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByLabelText('End date')).toHaveAccessibleDescription(/on or after the start date/)
    expect(screen.getByLabelText('Budget limit')).toHaveAccessibleDescription(/0 or more/)
  })

  it('shows server 422 errors under the right fields and keeps the input', async () => {
    stubBackend(
      () =>
        new Response(
          JSON.stringify({
            detail: [
              { loc: ['body', 'currency'], msg: 'String should have at least 1 character', type: 'x' },
              { loc: ['body'], msg: 'Value error, end_date must not be before start_date', type: 'value_error' },
            ],
          }),
          { status: 422 },
        ),
    )
    renderForm()
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Create trip' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('Currency')).toHaveAccessibleDescription(/at least 1 character/)
    expect(screen.getByLabelText('End date')).toHaveAccessibleDescription(/on or after the start date/)
    expect(screen.getByLabelText('From')).toHaveValue('Kuala Lumpur')
  })
})

describe('TripCreatePage creating', () => {
  it('creates the trip with one POST and no chat calls, then opens it (zero-message path)', async () => {
    const fetchMock = stubBackend()
    renderForm(newTripState('trips'))
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Create trip' }))

    expect(await screen.findByTestId('landed')).toHaveTextContent('/trips/42/destination {"tripCreated":true}')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const posts = tripPosts(fetchMock)
    expect(posts).toHaveLength(1)
    const body = JSON.parse(posts[0][1]!.body as string)
    expect(Object.keys(body).sort()).toEqual(TRIP_CREATE_KEYS)
    expect(body).toMatchObject({
      origin: 'Kuala Lumpur',
      destination: 'Penang',
      start_date: '2026-12-18',
      end_date: '2026-12-20',
      travellers: 1,
      budget: 1200,
      currency: 'MYR',
    })
  })

  it('sends only once for a double click or repeated Enter', async () => {
    const held: Pending[] = []
    const fetchMock = stubBackend(undefined, held)
    renderForm()
    await fillForm()
    const button = screen.getByRole('button', { name: 'Create trip' })
    const form = button.closest('form')!
    act(() => {
      fireEvent.submit(form)
      fireEvent.submit(form)
    })
    await userEvent.keyboard('{Enter}')
    expect(tripPosts(fetchMock)).toHaveLength(1)
    await act(async () => held[0].resolve(new Response(JSON.stringify(CREATED), { status: 201 })))
    expect(await screen.findByTestId('landed')).toHaveTextContent('/trips/42/destination')
    expect(tripPosts(fetchMock)).toHaveLength(1)
  })

  it('never resends by itself when the result is unknown', async () => {
    const fetchMock = stubBackend(() => {
      throw new TypeError('Failed to fetch')
    })
    renderForm()
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Create trip' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Check My trips before trying again')
    expect(tripPosts(fetchMock)).toHaveLength(1)
    expect(screen.getByLabelText('From')).toHaveValue('Kuala Lumpur')
    expect(screen.getByRole('button', { name: 'Create trip' })).toBeEnabled()
  })
})

describe('TripCreatePage and the shared draft', () => {
  it('keeps typed values while going back to the assistant and returning', async () => {
    stubBackend()
    renderForm(newTripState('assistant'))
    await userEvent.type(screen.getByLabelText('From'), 'Kuala Lumpur')
    await chooseDestination('George')
    await userEvent.click(screen.getByRole('link', { name: /Travel assistant/ }))
    expect(screen.getByTestId('assistant-origin')).toHaveTextContent('Kuala Lumpur')
    await userEvent.click(screen.getByRole('link', { name: 'Review trip details' }))
    expect(screen.getByLabelText('From')).toHaveValue('Kuala Lumpur')
    expect(screen.getByText('George Town')).toBeInTheDocument()
  })

  it('starts a separate draft for "New trip" from My trips', async () => {
    stubBackend()
    renderForm(newTripState('assistant'))
    await userEvent.type(screen.getByLabelText('From'), 'Kuala Lumpur')
    await userEvent.click(screen.getByRole('link', { name: /Travel assistant/ }))
    await userEvent.click(screen.getByRole('link', { name: 'New trip from My trips' }))
    expect(screen.getByLabelText('From')).toHaveValue('')
    // With no destination yet, the full list of states is open.
    expect(screen.getAllByRole('option')).toHaveLength(16)
  })

  it('takes an older prefill once, only for allowed fields, and asks to confirm the destination', async () => {
    const fetchMock = stubBackend()
    renderForm({
      ...newTripState('assistant'),
      prefill: {
        origin: 'Kuala Lumpur',
        destination: 'Pulau Pinang',
        start_date: '2026-12-18',
        end_date: '2026-12-20',
        travellers: 2,
        budget: 1200,
        interests: ['food', 'heritage'],
        nationality_country: 'Malaysia',
        id: 9,
        user_id: 3,
      },
    })
    expect(screen.getByLabelText('From')).toHaveValue('Kuala Lumpur')
    expect(screen.getByLabelText('Travellers')).toHaveValue(2)
    expect(screen.getByRole('note')).toHaveTextContent('Suggested destination: Penang')
    await userEvent.click(screen.getByRole('button', { name: 'Use Penang' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create trip' }))
    await screen.findByTestId('landed')
    const body = JSON.parse(tripPosts(fetchMock)[0][1]!.body as string)
    expect(Object.keys(body).sort()).toEqual(TRIP_CREATE_KEYS)
    expect(body).toMatchObject({ destination: 'Penang', travellers: 2, interests: ['food', 'heritage'] })
  })

  it('does not take a free-text destination outside the list', () => {
    stubBackend()
    renderForm({ prefill: { destination: 'Bali' } })
    expect(screen.getByRole('note')).toHaveTextContent('“Bali” is not in the Malaysian destination list')
    expect(screen.queryByRole('button', { name: /^Use / })).not.toBeInTheDocument()
  })
})

describe('TripCreatePage back and cancel', () => {
  it('goes back to the travel assistant when the assistant opened the form', () => {
    stubBackend()
    renderForm(newTripState('assistant'))
    expect(screen.getByRole('link', { name: /Travel assistant/ })).toHaveAttribute('href', '/destination')
  })

  it('goes back to My trips when opened from the list or from a direct link', () => {
    stubBackend()
    renderForm()
    expect(screen.getByRole('link', { name: /My trips/ })).toHaveAttribute('href', '/trips')
  })
})

describe('tripCreateReturn', () => {
  it('ignores unknown or missing router state', () => {
    expect(tripCreateReturn(null).to).toBe('/trips')
    expect(tripCreateReturn({ from: 'somewhere-else' }).to).toBe('/trips')
    expect(tripCreateReturn({ prefill: {} }).to).toBe('/trips')
    expect(tripCreateReturn(newTripState('assistant')).to).toBe('/destination')
  })
})
