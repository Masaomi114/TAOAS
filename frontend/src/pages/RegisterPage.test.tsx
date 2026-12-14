import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emailProblem } from './emailFormat'
import { RegisterPage } from './RegisterPage'

const CREATED = { id: 9, name: 'new.person', email: 'new.person@example.com', created_at: '2026-12-14T00:00:00Z' }

afterEach(() => {
  vi.unstubAllGlobals()
})

function Landed() {
  const location = useLocation()
  return <p>Landed on {location.pathname}</p>
}

function stubRegister(status: number, body: unknown = CREATED) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderRegister(path = '/register') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="*" element={<Landed />} />
      </Routes>
    </MemoryRouter>,
  )
}

async function chooseEmail(email: string) {
  await userEvent.type(screen.getByLabelText('Email'), email)
  await userEvent.click(screen.getByRole('button', { name: 'Next' }))
}

describe('emailProblem', () => {
  it('only checks the email format', () => {
    expect(emailProblem('jinleyan@student.usm.my')).toBeUndefined()
    expect(emailProblem('  a@b.co  ')).toBeUndefined()
    expect(emailProblem('')).toBe('Enter your email')
    for (const wrong of ['jinleyan', 'name@', '@example.com', 'a b@example.com', 'name@example']) {
      expect(emailProblem(wrong)).toBe('Enter an email address like name@example.com')
    }
  })
})

describe('RegisterPage', () => {
  it('stays on the email step when the text is not an email', async () => {
    const fetchMock = stubRegister(201)
    renderRegister()
    await chooseEmail('not-an-email')
    expect(screen.getByText('Enter an email address like name@example.com')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('creates the account after the email and a confirmed password, then goes on', async () => {
    const fetchMock = stubRegister(201)
    renderRegister('/register?next=%2Ftrips%2Fnew')
    await chooseEmail(' new.person@example.com ')

    expect(screen.getByRole('heading', { name: 'Choose a password' })).toBeInTheDocument()
    expect(screen.getByText('new.person@example.com')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Password'), 'my-secret')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'my-secret')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))

    expect(await screen.findByText('Landed on /trips/new')).toBeInTheDocument()
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(path).toBe('/api/users/register')
    expect(JSON.parse(String(init.body))).toEqual({ email: 'new.person@example.com', password: 'my-secret' })
  })

  it('asks again when the two passwords differ', async () => {
    const fetchMock = stubRegister(201)
    renderRegister()
    await chooseEmail('new.person@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'one')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'two')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(screen.getByText("Those passwords don't match. Try again.")).toBeInTheDocument()
    expect(screen.getByLabelText('Confirm password')).toHaveValue('')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('goes back to the email step when the email already has an account', async () => {
    stubRegister(409, { detail: 'An account with this email already exists.' })
    renderRegister()
    await chooseEmail('jinleyan@student.usm.my')
    await userEvent.type(screen.getByLabelText('Password'), 'x')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'x')
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('An account with this email already exists. Sign in instead.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('jinleyan@student.usm.my')
  })

  it('links back to sign in', () => {
    stubRegister(201)
    renderRegister()
    expect(screen.getByRole('link', { name: 'Sign in instead' })).toHaveAttribute('href', '/login')
  })
})
