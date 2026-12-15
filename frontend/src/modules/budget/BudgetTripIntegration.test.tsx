import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, useState, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TripRead, UserRead } from '../../api/client'
import { CurrentUserContext } from '../../components/RequireAuth/currentUser'
import { TripDetailPage } from '../../pages/TripDetailPage'
import { OTHER_TEST_USER, TEST_USER, makeTestTrip } from '../../test/tripHost'
import { BudgetPage } from './BudgetPage'

const original = makeTestTrip()
const otherTrip = makeTestTrip({ id: 8, destination: 'Ipoh', origin: 'Penang' })
let switchAccount: (user: UserRead) => void

function Account({ children }: { children: ReactNode }) {
  const [user, setUser] = useState(TEST_USER)
  useEffect(() => rememberAccount(setUser), [])
  return <CurrentUserContext.Provider value={user}>{children}</CurrentUserContext.Provider>
}

function rememberAccount(setUser: (user: UserRead) => void) {
  switchAccount = setUser
}

function SwitchTrip() {
  const navigate = useNavigate()
  return <button onClick={() => navigate('/trips/8/budget')}>Open another trip</button>
}

function respond(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status })
}

function mount() {
  return render(<Account><MemoryRouter initialEntries={['/trips/7/budget']}>
    <Routes><Route path="/trips/:tripId" element={<TripDetailPage />}>
      <Route path="budget" element={<BudgetPage />} /><Route path="journal" element={<p>Journal page</p>} />
    </Route></Routes><SwitchTrip />
  </MemoryRouter></Account>)
}

afterEach(() => vi.unstubAllGlobals())

describe('budget in the trip route', () => {
  it('updates the shared header and keeps saved details across sections', async () => {
    let trip: TripRead = original
    vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
      if (path === '/api/trips/7' && options?.method === 'PATCH') {
        trip = { ...trip, ...JSON.parse(String(options.body)), updated_at: '2026-12-16T12:00:00Z' }
        return respond(trip)
      }
      if (path === '/api/trips/7') return respond(trip)
      return respond({ detail: 'Not found' }, 404)
    }))
    const user = userEvent.setup()
    mount()
    const origin = await screen.findByLabelText('Origin')
    await user.clear(origin); await user.type(origin, 'Ipoh')
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: '2026-12-21' } })
    await user.clear(screen.getByLabelText('Trip duration (days)'))
    await user.type(screen.getByLabelText('Trip duration (days)'), '4')
    await user.click(screen.getByRole('button', { name: 'Change destination' }))
    await user.click(screen.getByRole('option', { name: /Ipoh/ }))
    await user.click(screen.getByRole('button', { name: 'Save trip details' }))
    const summary = screen.getByRole('list', { name: 'Trip summary' })
    expect(await within(summary).findByText('From Ipoh')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Ipoh' })).toBeInTheDocument()
    expect(await screen.findByText(/Trip details saved/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Journal' }))
    expect(await screen.findByText('Journal page')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Budget' }))
    expect(await screen.findByLabelText('Origin')).toHaveValue('Ipoh')
    expect(screen.getByText('Ipoh', { selector: 'strong' })).toBeInTheDocument()
    expect(screen.getByLabelText('Departure date')).toHaveValue('2026-12-21')
    expect(screen.getByLabelText('Trip duration (days)')).toHaveValue(4)
    expect(screen.getByText('2026-12-24')).toBeInTheDocument()
  })

  it('retains input and the previous shared trip after a failed save', async () => {
    vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
      if (path === '/api/trips/7') return options?.method === 'PATCH'
        ? respond({ detail: 'Save failed' }, 500) : respond(original)
      return respond({ detail: 'Not found' }, 404)
    }))
    const user = userEvent.setup()
    mount()
    const origin = await screen.findByLabelText('Origin')
    await user.clear(origin); await user.type(origin, 'Ipoh')
    await user.click(screen.getByRole('button', { name: 'Save trip details' }))
    expect(await screen.findByText('Save failed')).toHaveAttribute('role', 'alert')
    expect(origin).toHaveValue('Ipoh')
    expect(within(screen.getByRole('list', { name: 'Trip summary' })).getByText('From Kuala Lumpur')).toBeInTheDocument()
  })

  it('ignores a late save after changing trips or accounts', async () => {
    let resolveSave: (response: Response) => void = () => {}
    vi.stubGlobal('fetch', vi.fn(async (path: string, options?: RequestInit) => {
      if (options?.method === 'PATCH') return new Promise<Response>((resolve) => { resolveSave = resolve })
      if (path === '/api/trips/7') return respond(original)
      if (path === '/api/trips/8') return respond(otherTrip)
      return respond({ detail: 'Not found' }, 404)
    }))
    const user = userEvent.setup()
    mount()
    await screen.findByLabelText('Origin')
    await user.click(screen.getByRole('button', { name: 'Save trip details' }))
    await user.click(screen.getByRole('button', { name: 'Open another trip' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Ipoh' })).toBeInTheDocument()
    await act(async () => { switchAccount(OTHER_TEST_USER); resolveSave(respond({ ...original, destination: 'Kuching' })) })
    expect(screen.getByRole('heading', { level: 1, name: 'Ipoh' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1, name: 'Kuching' })).not.toBeInTheDocument()
  })
})
