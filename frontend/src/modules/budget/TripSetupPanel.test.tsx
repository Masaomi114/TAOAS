import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import type { TripRead } from '../../api/client'
import { TripSetupPanel } from './TripSetupPanel'

const api = vi.hoisted(() => ({ patch: vi.fn() }))
vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()),
  apiPatch: api.patch,
}))

const trip: TripRead = {
  id: 7, user_id: 1, origin: 'Kuala Lumpur', destination: 'Penang',
  start_date: '2026-12-01', end_date: '2026-12-05', travellers: 2,
  budget: 1500, currency: 'MYR', interests: ['nature'], request_text: 'A relaxed nature trip',
  created_at: '2026-11-09T01:00:00Z', updated_at: '2026-11-09T01:30:00Z',
}

describe('TripSetupPanel', () => {
  beforeEach(() => {
    api.patch.mockImplementation(async (_path: string, body: { start_date: string; end_date: string }) => ({
      ...trip, start_date: body.start_date, end_date: body.end_date,
    }))
  })

  it('keeps draft dates across unrelated saves and accepts a newly saved origin', () => {
    const panel = (saved: TripRead) => <MemoryRouter><TripSetupPanel trip={saved} onSaved={vi.fn()} /></MemoryRouter>
    const { rerender } = render(panel(trip))
    fireEvent.change(screen.getByLabelText('Origin'), { target: { value: 'Johor Bahru' } })
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: '2026-12-20' } })
    fireEvent.change(screen.getByLabelText('Trip duration (days)'), { target: { value: '7' } })
    rerender(panel({ ...trip, budget: 1800 }))
    expect(screen.getByLabelText('Origin')).toHaveValue('Johor Bahru')
    expect(screen.getByText('2026-12-26')).toBeInTheDocument()
    rerender(panel({ ...trip, budget: 1800, origin: 'Ipoh', destination: 'Langkawi' }))
    expect(screen.getByLabelText('Origin')).toHaveValue('Ipoh')
    expect(screen.getByText('Langkawi')).toBeInTheDocument()
    expect(screen.getByText('2026-12-26')).toBeInTheDocument()
  })

  it('calculates the return date from departure date and inclusive trip duration', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    render(<MemoryRouter><TripSetupPanel trip={trip} onSaved={onSaved} /></MemoryRouter>)

    expect(screen.queryByRole('link', { name: 'Create My Trip' })).not.toBeInTheDocument()
    expect(screen.getByText('2026-12-05')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Departure date'), { target: { value: '2026-12-20' } })
    expect(screen.getByText('2026-12-24')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save trip details' }))

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/trips/7', {
      origin: 'Kuala Lumpur', destination: 'Penang', start_date: '2026-12-20', end_date: '2026-12-24',
    }))
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ end_date: '2026-12-24' }))
  })

  it('warns when a saved trip destination is outside Malaysia and repairs it via DestinationPicker (TC-03)', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    const unsupportedTrip: TripRead = { ...trip, destination: 'Russia' }
    api.patch.mockImplementationOnce(async (_path: string, body: { destination: string }) => ({
      ...unsupportedTrip, destination: body.destination,
    }))
    render(<MemoryRouter><TripSetupPanel trip={unsupportedTrip} onSaved={onSaved} /></MemoryRouter>)

    expect(screen.getByRole('note')).toHaveTextContent('“Russia” is not in the Malaysian destination list.')
    await user.type(screen.getByRole('combobox'), 'Penang')
    await user.keyboard('{Enter}')
    await user.click(screen.getByRole('button', { name: 'Save trip details' }))

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/trips/7', expect.objectContaining({
      destination: 'Penang',
    })))
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ destination: 'Penang' }))
  })
})
