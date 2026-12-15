import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoginPage } from './LoginPage'

const USER = { id: 2, name: 'Ji Tianjiao', email: 'jitianjiao@student.usm.my', created_at: '2026-12-14T00:00:00Z' }

afterEach(() => {
  vi.unstubAllGlobals()
})

function Landed() {
  const location = useLocation()
  return <p>Landed on {location.pathname}</p>
}

/** Stub fetch: GET /me answers `meStatus`; POST /login answers `loginStatus`. */
function stubBackend(meStatus: number, loginStatus = 200) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/users/login') {
      return loginStatus === 200
        ? new Response(JSON.stringify(USER), { status: 200 })
        : new Response('{"detail":"Incorrect email or password."}', { status: loginStatus })
    }
    void init
    return meStatus === 200
      ? new Response(JSON.stringify(USER), { status: 200 })
      : new Response('{"detail":"Not signed in"}', { status: meStatus })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderLogin(path = '/login') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Landed />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('LoginPage', () => {
  it('shows a Material 3 sign-in form with labelled fields', () => {
    stubBackend(401)
    renderLogin()
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'username')
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('signs in and goes to the page in ?next=', async () => {
    const fetchMock = stubBackend(401)
    renderLogin('/login?next=%2Ftrips%2F3%2Fjournal')
    await userEvent.type(screen.getByLabelText('Email'), ' jitianjiao@student.usm.my ')
    await userEvent.type(screen.getByLabelText('Password'), '123456')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('Landed on /trips/3/journal')).toBeInTheDocument()
    const loginCall = fetchMock.mock.calls.find(([path]) => path === '/api/users/login')
    expect(JSON.parse(String(loginCall?.[1]?.body))).toEqual({
      email: 'jitianjiao@student.usm.my',
      password: '123456',
    })
  })

  it('never follows a ?next= that leaves the app', async () => {
    stubBackend(401)
    renderLogin('/login?next=%2F%2Fevil.example')
    await userEvent.type(screen.getByLabelText('Email'), 'test@taoas.local')
    await userEvent.type(screen.getByLabelText('Password'), '123456')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Landed on /destination')).toBeInTheDocument()
  })

  it('asks for missing email and password without calling the backend', async () => {
    const fetchMock = stubBackend(401)
    renderLogin()
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByText('Enter your email')).toBeInTheDocument()
    expect(screen.getByText('Enter your password')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(fetchMock.mock.calls.some(([path]) => path === '/api/users/login')).toBe(false)
  })

  it('shows a wrong password as an error on the fields and clears the password', async () => {
    stubBackend(401, 401)
    renderLogin()
    await userEvent.type(screen.getByLabelText('Email'), 'test@taoas.local')
    await userEvent.type(screen.getByLabelText('Password'), 'wrong')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByText('Incorrect email or password. Try again.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.getByLabelText('Password')).toHaveFocus()
  })

  it('shows and hides the password', async () => {
    stubBackend(401)
    renderLogin()
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text')
    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
  })

  it('sends someone already signed in straight to the assistant', async () => {
    stubBackend(200)
    renderLogin()
    await waitFor(() => expect(screen.getByText('Landed on /destination')).toBeInTheDocument())
  })
})
