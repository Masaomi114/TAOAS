import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTestTrip, renderWithTripDraft } from '../../test/tripHost'
import { ChatWelcome } from './ChatWelcome'

const { useApiMock } = vi.hoisted(() => ({ useApiMock: vi.fn() }))
vi.mock('../../api/useApi', () => ({ useApi: useApiMock }))

const loaded = (data: unknown) => ({ data, error: null, isLoading: false, reload: vi.fn() })

describe('ChatWelcome', () => {
  beforeEach(() => vi.clearAllMocks())

  it('puts a starter question into the message box only', () => {
    useApiMock.mockReturnValue(loaded([]))
    const onStarter = vi.fn()
    renderWithTripDraft(<ChatWelcome onStarter={onStarter} today="2026-12-15" />)
    expect(screen.getAllByRole('button', { name: /\w/ })).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: /snorkelling/ }))
    expect(onStarter).toHaveBeenCalledWith('Which Malaysian island is best for snorkelling in December?')
    // No trips yet: no trip list at all.
    expect(screen.queryByRole('heading', { name: /trips/ })).not.toBeInTheDocument()
  })

  it('lists upcoming trips first, soonest first', () => {
    useApiMock.mockReturnValue(loaded([
      makeTestTrip({ id: 1, destination: 'Ipoh', start_date: '2027-01-10', end_date: '2027-01-12' }),
      makeTestTrip({ id: 2, destination: 'Melaka', start_date: '2026-11-01', end_date: '2026-11-03' }),
      makeTestTrip({ id: 3, destination: 'Penang', start_date: '2026-12-18', end_date: '2026-12-20' }),
    ]))
    renderWithTripDraft(<ChatWelcome onStarter={vi.fn()} today="2026-12-15" />)
    expect(screen.getByRole('heading', { name: 'Upcoming trips' })).toBeInTheDocument()
    const links = screen.getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/trips/3', '/trips/1'])
  })

  it('calls past trips "Recent trips" when none is ahead', () => {
    useApiMock.mockReturnValue(loaded([makeTestTrip({ id: 2, destination: 'Melaka', start_date: '2026-11-01', end_date: '2026-11-03' })]))
    renderWithTripDraft(<ChatWelcome onStarter={vi.fn()} today="2026-12-15" />)
    expect(screen.getByRole('heading', { name: 'Recent trips' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Upcoming trips' })).not.toBeInTheDocument()
  })

  it('shows a retry for the trip list only when it fails', () => {
    const reload = vi.fn()
    useApiMock.mockReturnValue({ data: undefined, error: new Error('down'), isLoading: false, reload })
    renderWithTripDraft(<ChatWelcome onStarter={vi.fn()} today="2026-12-15" />)
    expect(screen.getByRole('alert')).toHaveTextContent('You can still ask the assistant')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(reload).toHaveBeenCalled()
  })
})
