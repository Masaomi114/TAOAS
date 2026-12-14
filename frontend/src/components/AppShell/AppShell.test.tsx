import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UserRead } from '../../api/client'
import { formatDisplayVersion } from '../../lib/version'
import { ThemeProvider } from '../../theme/ThemeProvider'
import { CurrentUserContext } from '../RequireAuth/currentUser'
import { AppShell } from './AppShell'

const USER: UserRead = { id: 3, name: 'Lin Huajian', email: 'linhuajian@student.usm.my', created_at: '2026-12-14T00:00:00Z' }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function renderShell(user: UserRead | null = USER) {
  return render(
    <ThemeProvider>
      <CurrentUserContext.Provider value={user}>
        <MemoryRouter initialEntries={['/trips']}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/trips" element={<p>Page content</p>} />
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

  it('links to My Trips and to the standalone Destination assistant', () => {
    renderShell()
    expect(screen.getByRole('link', { name: 'My Trips' })).toHaveAttribute('href', '/trips')
    expect(screen.getByRole('link', { name: 'Destination' })).toHaveAttribute('href', '/destination')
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
