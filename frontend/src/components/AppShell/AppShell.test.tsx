import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UserRead } from '../../api/client'
import { formatDisplayVersion } from '../../lib/version'
import { ThemeProvider } from '../../theme/ThemeProvider'
import { CurrentUserContext } from '../RequireAuth/currentUser'
import { AppShell } from './AppShell'
import { useWideLayout } from './shellLayout'

const USER: UserRead = { id: 3, name: 'Lin Huajian', email: 'linhuajian@student.usm.my', created_at: '2026-12-14T00:00:00Z' }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A page that asks for the wide desktop layout. */
function WidePage() {
  useWideLayout()
  return <p>Wide page</p>
}

function renderShell(user: UserRead | null = USER, path = '/trips') {
  return render(
    <ThemeProvider>
      <CurrentUserContext.Provider value={user}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/trips" element={<p>Page content</p>} />
              <Route path="/trips/:tripId/budget" element={<p>Trip budget</p>} />
              <Route path="/destination" element={<WidePage />} />
              <Route path="/moments" element={<p>Public moments</p>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </CurrentUserContext.Provider>
    </ThemeProvider>,
  )
}

describe('AppShell', () => {
  it('shows the app name, the page and the signed-in user', () => {
    renderShell()
    expect(screen.getByRole('link', { name: 'TAOAS home' })).toBeInTheDocument()
    expect(screen.getByText('Page content')).toBeInTheDocument()
    expect(screen.getByText('Lin Huajian')).toBeInTheDocument()
  })

  it('links the brand and Travel assistant to the assistant, and My trips to the trip list', () => {
    renderShell()
    expect(screen.getByRole('link', { name: 'TAOAS home' })).toHaveAttribute('href', '/destination')
    expect(screen.getByRole('link', { name: 'Travel assistant' })).toHaveAttribute('href', '/destination')
    expect(screen.getByRole('link', { name: 'My trips' })).toHaveAttribute('href', '/trips')
  })

  it('marks My trips as current on the list and inside a trip', () => {
    const { unmount } = renderShell(USER, '/trips')
    expect(screen.getByRole('link', { name: 'My trips' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Travel assistant' })).not.toHaveAttribute('aria-current')
    unmount()

    renderShell(USER, '/trips/7/budget')
    expect(screen.getByText('Trip budget')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'My trips' })).toHaveAttribute('aria-current', 'page')
  })

  it('keeps the readable column unless the page asks for the wide layout', async () => {
    const { unmount } = renderShell(USER, '/trips')
    expect(screen.getByRole('main')).toHaveAttribute('data-layout', 'readable')
    unmount()

    renderShell(USER, '/destination')
    expect(screen.getByText('Wide page')).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveAttribute('data-layout', 'wide')
    expect(screen.getByRole('link', { name: 'Travel assistant' })).toHaveAttribute('aria-current', 'page')
  })

  it('goes back to the readable column when the wide page is left', async () => {
    renderShell(USER, '/destination')
    expect(screen.getByRole('main')).toHaveAttribute('data-layout', 'wide')
    await userEvent.click(screen.getByRole('link', { name: 'My trips' }))
    expect(screen.getByText('Page content')).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveAttribute('data-layout', 'readable')
  })

  it('opens the account panel with the theme switcher and closes it with Escape', async () => {
    renderShell()
    const trigger = screen.getByRole('button', { name: /Lin Huajian/ })
    await userEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Account and appearance' })).toBeInTheDocument()
    expect(screen.getByText('linhuajian@student.usm.my')).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Appearance' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Data Sources' })).toHaveAttribute('href', '/settings/data-sources')
    expect(screen.getByText(`TAOAS ${formatDisplayVersion(__APP_VERSION__)}`)).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('encodes the current route and query string in the guest Sign in link', () => {
    renderShell(null, '/moments?page=2&post=9')
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?next=%2Fmoments%3Fpage%3D2%26post%3D9',
    )
  })

  it('signs out and reloads on the sign-in page', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    renderShell()
    await userEvent.click(screen.getByRole('button', { name: /Lin Huajian/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Sign Out' }))
    expect(fetchMock).toHaveBeenCalledWith('/api/users/logout', expect.objectContaining({ method: 'POST' }))
    expect(assign).toHaveBeenCalledWith('/login')
  })
})
