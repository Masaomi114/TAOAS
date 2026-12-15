import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RequireAuth } from './RequireAuth'
import { safeNextPath, useCurrentUser } from './currentUser'

afterEach(() => {
  vi.unstubAllGlobals()
})

function Who() {
  const user = useCurrentUser()
  return <p>Signed in as {user?.email}</p>
}

function LoginSpy() {
  const location = useLocation()
  return <p>Login page {location.search}</p>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<LoginSpy />} />
        <Route element={<RequireAuth />}>
          <Route path="/trips/:id" element={<Who />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('RequireAuth', () => {
  it('shows the page with the signed-in account', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ id: 2, name: 'Ji Tianjiao', email: 'jitianjiao@student.usm.my', created_at: '2026-12-14T00:00:00Z' }),
          { status: 200 },
        ),
      ),
    )
    renderAt('/trips/3')
    expect(await screen.findByText('Signed in as jitianjiao@student.usm.my')).toBeInTheDocument()
  })

  it('sends a signed-out user to /login and remembers the page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"Not signed in"}', { status: 401 })))
    renderAt('/trips/3?tab=1')
    expect(await screen.findByText(`Login page ?next=${encodeURIComponent('/trips/3?tab=1')}`)).toBeInTheDocument()
  })

  it('shows an error with a retry when the backend cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    renderAt('/trips/3')
    expect(await screen.findByText('Could not check your sign-in')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
  })
})

describe('safeNextPath', () => {
  it('keeps paths inside the app and rejects everything else', () => {
    expect(safeNextPath('/trips/3/journal')).toBe('/trips/3/journal')
    expect(safeNextPath(null)).toBe('/destination')
    expect(safeNextPath('')).toBe('/destination')
    expect(safeNextPath('//evil.example')).toBe('/destination')
    expect(safeNextPath('https://evil.example')).toBe('/destination')
    expect(safeNextPath('/login?next=/x')).toBe('/destination')
  })
})
