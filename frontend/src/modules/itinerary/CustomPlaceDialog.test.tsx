import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CustomPlaceDialog } from './CustomPlaceDialog'
import { makeAttraction } from './testData'

afterEach(() => vi.unstubAllGlobals())

describe('CustomPlaceDialog', () => {
  it('creates a custom place with optional geocoding lookup and preset duration', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            coordinates_status: 'available',
            matched_name: 'George Town',
            lat: 5.4141,
            lng: 100.3288,
            source: 'Mock data',
            retrieved_at: '2026-12-20T00:00:00Z',
          }),
          { status: 200 },
        ),
      ),
    )

    const onCreatePlace = vi.fn().mockResolvedValue(undefined)
    const onClose = vi.fn()
    render(
      <CustomPlaceDialog
        isOpen={true}
        mode="create"
        tripId={7}
        destination="Penang"
        initialName="George Town Cafe"
        targetDayLabel="Day 1"
        customPlaces={[]}
        onClose={onClose}
        onCreatePlace={onCreatePlace}
        onUpdatePlace={vi.fn()}
        onDeletePlace={vi.fn()}
        onScheduleExisting={vi.fn()}
        onSwitchMode={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '90m' }))
    fireEvent.change(screen.getByLabelText(/Note or reminder/), {
      target: { value: 'Cash only' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Match coordinates' }))

    expect(await screen.findByText(/Matched "George Town" in Malaysia/)).toBeInTheDocument()
    expect(screen.getByLabelText('Latitude')).toHaveValue('5.4141')

    fireEvent.click(screen.getByRole('button', { name: 'Save & add to Day 1' }))
    await vi.waitFor(() => expect(onCreatePlace).toHaveBeenCalledTimes(1))
    expect(onCreatePlace).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'George Town Cafe',
        visit_duration_min: 90,
        notes: 'Cash only',
        lat: 5.4141,
        lng: 100.3288,
      }),
      true,
    )
  })

  it('lists saved trip custom places in library mode and triggers schedule or edit', () => {
    const sample = {
      id: 3,
      trip_id: 7,
      created_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-20T00:00:00Z',
      attraction: makeAttraction('custom-3', 'Boutique Hotel', 'other', {
        is_custom: true,
        custom_place_id: 3,
        coordinates_status: 'unavailable',
        lat: null,
        lng: null,
      }),
    }
    const onScheduleExisting = vi.fn()
    const onSwitchMode = vi.fn()

    render(
      <CustomPlaceDialog
        isOpen={true}
        mode="library"
        tripId={7}
        destination="Penang"
        targetDayLabel="Day 2"
        customPlaces={[sample]}
        onClose={vi.fn()}
        onCreatePlace={vi.fn()}
        onUpdatePlace={vi.fn()}
        onDeletePlace={vi.fn()}
        onScheduleExisting={onScheduleExisting}
        onSwitchMode={onSwitchMode}
      />,
    )

    expect(screen.getByText('Boutique Hotel')).toBeInTheDocument()
    expect(screen.getByText('No coordinates')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(onSwitchMode).toHaveBeenCalledWith('edit', sample)

    fireEvent.click(screen.getByRole('button', { name: 'Add to Day 2' }))
    expect(onScheduleExisting).toHaveBeenCalledWith(sample)
  })
})
