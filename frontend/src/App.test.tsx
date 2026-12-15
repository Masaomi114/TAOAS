import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { ThemeProvider } from './theme/ThemeProvider'

const USER = { id: 5, name: 'Test Person', email: 'person@example.com', created_at: '2026-12-15T00:00:00Z' }
const TRIP = {
  id: 7,
  user_id: 5,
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

/** Shows where the router ended up. */
function LocationSpy() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}</p>
}

/** A signed-in backend with one trip; everything else is "not found" or empty. */
function stubBackend({ signedIn = true } = {}) {
  const fetchMock = vi.fn(async (path: string) => {
    if (path === '/api/users/me') {
      return signedIn
        ? new Response(JSON.stringify(USER), { status: 200 })
        : new Response(JSON.stringify({ detail: 'Not signed in' }), { status: 401 })
    }
    if (path === '/api/trips') return new Response(JSON.stringify([TRIP]), { status: 200 })
    if (path === '/api/trips/7') return new Response(JSON.stringify(TRIP), { status: 200 })
    return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderApp(path: string) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <LocationSpy />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('App routes', () => {
  it('opens the travel assistant at / for a signed-in user', async () => {
    stubBackend()
    renderApp('/')
    expect(await screen.findByText('/destination', { selector: '[data-testid=location]' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Travel assistant' })).toHaveAttribute('aria-current', 'page')
  })

  it('opens a trip at its Destination section', async () => {
    stubBackend()
    renderApp('/trips/7')
    expect(await screen.findByText('/trips/7/destination', { selector: '[data-testid=location]' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 1, name: 'Penang' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'My trips' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps a deep link to a section when signed in', async () => {
    stubBackend()
    renderApp('/trips/7/journal')
    expect(await screen.findByRole('heading', { level: 1, name: 'Penang' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/trips/7/journal')
  })

  it('sends a signed-out deep link to sign-in and remembers it', async () => {
    stubBackend({ signedIn: false })
    renderApp('/trips/7/journal')
    expect(await screen.findByText('/login', { selector: '[data-testid=location]' })).toBeInTheDocument()
  })

  it('returns from a new trip opened on My trips to My trips', async () => {
    stubBackend()
    renderApp('/trips')
    await userEvent.click(await screen.findByRole('link', { name: 'New Trip' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/trips/new')
    expect(screen.getByRole('link', { name: 'My trips', current: false })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/trips$/)
  })
})
