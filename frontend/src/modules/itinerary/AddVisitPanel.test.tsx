import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Attraction } from '../../api/client'
import { AddVisitPanel } from './AddVisitPanel'
import { makeAttraction, makeItinerary } from './testData'

const attractions: Attraction[] = [
  makeAttraction('chowrasta-market', 'Chowrasta Market', 'market'),
  makeAttraction('penang-hill', 'Penang Hill', 'natural'),
]

/** Answer the catalog request; return the add response for the POST. */
function stubFetch(addResponse: Response) {
  const fetchMock = vi.fn(async (_path: string, init?: RequestInit) => {
    if (init?.method === 'POST') return addResponse
    return new Response(JSON.stringify({ items: attractions, next_cursor: null, has_more: false }), { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function postedBody(fetchMock: ReturnType<typeof stubFetch>) {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
  return JSON.parse(String(call?.[1]?.body))
}

afterEach(() => vi.unstubAllGlobals())

describe('AddVisitPanel', () => {
  it('offers only places that are not planned yet and adds one at an exact time', async () => {
    const saved = makeItinerary({ version: 3 })
    const fetchMock = stubFetch(new Response(JSON.stringify(saved), { status: 200 }))
    const onAdded = vi.fn()
    // The current version already has Chowrasta Market (from makeItem).
    render(<AddVisitPanel tripId={7} current={makeItinerary({ version: 2 })} onAdded={onAdded} onCancel={vi.fn()} />)

    const place = await screen.findByLabelText('Place')
    expect(screen.queryByRole('option', { name: /Chowrasta Market/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add to itinerary' })).toBeDisabled()
    fireEvent.change(place, { target: { value: 'penang-hill' } })
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-11-21' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Choose a time' }))
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '14:30' } })
    fireEvent.click(screen.getByRole('radio', { name: 'High' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add to itinerary' }))

    await vi.waitFor(() => expect(onAdded).toHaveBeenCalledWith(saved))
    expect(postedBody(fetchMock)).toEqual({
      expected_version: 2,
      attraction_id: 'penang-hill',
      day: '2026-11-21',
      start_time: '14:30:00',
      user_priority: 1,
    })
  })

  it('lets the planner choose day and time by default', async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary()), { status: 200 }))
    render(<AddVisitPanel tripId={7} current={makeItinerary()} onAdded={vi.fn()} onCancel={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Place'), { target: { value: 'penang-hill' } })
    expect(screen.queryByRole('radio', { name: 'Choose a time' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add to itinerary' }))
    await vi.waitFor(() => expect(postedBody(fetchMock)).toMatchObject({ day: null, start_time: null }))
  })

  it('explains a duplicate and tells the page to reload', async () => {
    stubFetch(new Response(JSON.stringify({ detail: 'Attraction is already in the itinerary' }), { status: 409 }))
    const onFailed = vi.fn()
    render(
      <AddVisitPanel tripId={7} current={makeItinerary()} onAdded={vi.fn()} onFailed={onFailed} onCancel={vi.fn()} />,
    )
    fireEvent.change(await screen.findByLabelText('Place'), { target: { value: 'penang-hill' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to itinerary' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already in the itinerary')
    expect(onFailed).toHaveBeenCalled()
  })

  it('closes with Cancel', async () => {
    stubFetch(new Response('{}'))
    const onCancel = vi.fn()
    render(<AddVisitPanel tripId={7} current={makeItinerary()} onAdded={vi.fn()} onCancel={onCancel} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
