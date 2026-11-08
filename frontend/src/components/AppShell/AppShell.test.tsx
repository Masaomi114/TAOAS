import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatDisplayVersion } from '../../lib/version'
import { ThemeProvider } from '../../theme/ThemeProvider'
import { AppShell } from './AppShell'

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderShell() {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/trips']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/trips" element={<p>Page content</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('AppShell', () => {
  it('shows the app name, the page and the current user', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ id: 1, name: 'Test User', email: 'test@taoas.local', created_at: '2026-10-01T00:00:00Z' }), { status: 200 })),
    )
    renderShell()
    expect(screen.getByRole('link', { name: 'TAOAS home' })).toBeInTheDocument()
    expect(screen.getByText('Page content')).toBeInTheDocument()
    expect(await screen.findByText('Test User')).toBeInTheDocument()
  })

  it('opens the account panel with the theme switcher and closes it with Escape', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"Not authenticated"}', { status: 401 })))
    renderShell()
    const trigger = await screen.findByRole('button', { name: /Not signed in/ })
    await userEvent.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Account and appearance' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Appearance' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Data Sources' })).toHaveAttribute('href', '/settings/data-sources')
    expect(screen.getByText(`TAOAS ${formatDisplayVersion(__APP_VERSION__)}`)).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
})
