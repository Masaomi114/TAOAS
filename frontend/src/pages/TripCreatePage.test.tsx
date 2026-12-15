import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TripCreatePage } from './TripCreatePage'
import { newTripState, tripCreateReturn } from './tripCreateOrigin'

afterEach(() => vi.unstubAllGlobals())

/** Fill the form; the dates and budget can be changed per test. */
async function fillForm({ start = '2026-11-20', end = '2026-11-22', budget = '1500' } = {}) {
  await userEvent.type(screen.getByLabelText('From'), 'Kuala Lumpur')
  await userEvent.type(screen.getByLabelText('To'), 'Penang')
  await userEvent.type(screen.getByLabelText('Start date'), formatDate(start))
  await userEvent.type(screen.getByLabelText('End date'), formatDate(end))
  await userEvent.type(screen.getByLabelText('Budget'), budget)
}

function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-')
  return `${day}/${month}/${year}`
}

describe('TripCreatePage', () => {
  it('asks for required fields before sending anything', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<TripCreatePage />, { wrapper: MemoryRouter })
    await userEvent.click(screen.getByRole('button', { name: 'Create Trip' }))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByLabelText('From')).toHaveAccessibleDescription('This field is required.')
  })

  it('shows the date error together with other field errors, without sending', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<TripCreatePage />, { wrapper: MemoryRouter })
    await fillForm({ start: '2026-11-22', end: '2026-11-20', budget: '-1' })
    await userEvent.click(screen.getByRole('button', { name: 'Create Trip' }))

    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByLabelText('End date')).toHaveAccessibleDescription(/on or after the start date/)
    expect(screen.getByLabelText('Budget')).toHaveAccessibleDescription(/0 or more/)
  })

  it('shows server 422 errors under the right fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              detail: [
                { loc: ['body', 'currency'], msg: 'String should have at least 1 character', type: 'x' },
                { loc: ['body'], msg: 'Value error, end_date must not be before start_date', type: 'value_error' },
              ],
            }),
            { status: 422 },
          ),
      ),
    )
    render(<TripCreatePage />, { wrapper: MemoryRouter })
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Create Trip' }))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('Currency')).toHaveAccessibleDescription(/at least 1 character/)
    expect(screen.getByLabelText('End date')).toHaveAccessibleDescription(/on or after the start date/)
  })
})

describe('TripCreatePage back and cancel', () => {
  it('goes back to the travel assistant when the assistant opened the form', () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: '/trips/new', state: newTripState('assistant') }]}>
        <TripCreatePage />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: /Travel assistant/ })).toHaveAttribute('href', '/destination')
  })

  it('goes back to My trips when opened from the list or from a direct link', () => {
    render(
      <MemoryRouter initialEntries={['/trips/new']}>
        <TripCreatePage />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: /My trips/ })).toHaveAttribute('href', '/trips')
  })
})

describe('tripCreateReturn', () => {
  it('ignores unknown or missing router state', () => {
    expect(tripCreateReturn(null).to).toBe('/trips')
    expect(tripCreateReturn({ from: 'somewhere-else' }).to).toBe('/trips')
    expect(tripCreateReturn({ prefill: {} }).to).toBe('/trips')
    expect(tripCreateReturn(newTripState('assistant')).to).toBe('/destination')
  })
})
