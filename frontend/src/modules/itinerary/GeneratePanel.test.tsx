import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Attraction, Itinerary } from '../../api/client'
import { GeneratePanel } from './GeneratePanel'
import { makeAttraction, makeItinerary, makeUnscheduled } from './testData'

const attractions: Attraction[] = [
  makeAttraction('khoo-kongsi', 'Khoo Kongsi', 'historical'),
  makeAttraction('penang-hill', 'Penang Hill', 'natural'),
]

/** Answer the catalog request, and record the generate request body. */
function stubFetch(generateResponse: Response, catalog: Attraction[] = attractions) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      return generateResponse
    }
    expect(path).toContain('/api/itinerary/attractions?trip_id=7')
    return new Response(JSON.stringify({ items: catalog, next_cursor: null, has_more: false }), {
      status: 200,
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function postedBody(fetchMock: ReturnType<typeof stubFetch>) {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
  return JSON.parse(String(call?.[1]?.body))
}

afterEach(() => vi.unstubAllGlobals())

describe('GeneratePanel', () => {
  it('sends the chosen attractions, priorities, window and travel mode', async () => {
    const saved: Itinerary = makeItinerary()
    const fetchMock = stubFetch(new Response(JSON.stringify(saved), { status: 200 }))
    const onGenerated = vi.fn()
    render(<GeneratePanel tripId={7} current={undefined} onGenerated={onGenerated} />)

    fireEvent.click(await screen.findByLabelText(/Penang Hill/))
    fireEvent.click(screen.getByRole('radio', { name: 'High' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Walk' }))
    fireEvent.change(screen.getByLabelText('Day starts'), { target: { value: '08:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Generate with 1 chosen' }))

    await vi.waitFor(() => expect(onGenerated).toHaveBeenCalledWith(saved))
    expect(postedBody(fetchMock)).toEqual({
      trip_id: 7,
      expected_version: 0,
      preserve_locked: true,
      day_start_time: '08:00:00',
      day_end_time: '18:00:00',
      travel_mode: 'walking',
      overflow: 'keep',
      attractions: [{ attraction_id: 'penang-hill', user_priority: 1 }],
    })
  })

  it('can leave the lowest-priority attractions out instead of keeping them all', async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary()), { status: 200 }))
    render(<GeneratePanel tripId={7} current={undefined} onGenerated={vi.fn()} />)
    fireEvent.click(await screen.findByRole('radio', { name: 'Leave lowest priority out' }))
    expect(screen.getByText(/listed as not scheduled/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Let TAOAS choose and generate' }))
    await vi.waitFor(() => expect(postedBody(fetchMock)).toMatchObject({ overflow: 'unschedule' }))
  })

  it('plans again with the left-out attractions and the previous overflow choice', async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary()), { status: 200 }))
    const current = makeItinerary({ version: 4, items: [] })
    current.generation_input.overflow = 'unschedule'
    current.unscheduled = [
      makeUnscheduled({ attraction: makeAttraction('penang-hill', 'Penang Hill', 'natural'), priority: 'low' }),
    ]
    render(<GeneratePanel tripId={7} current={current} onGenerated={vi.fn()} />)
    expect(await screen.findByRole('checkbox', { name: /Penang Hill/ })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Generate with 1 chosen' }))
    await vi.waitFor(() =>
      expect(postedBody(fetchMock)).toMatchObject({
        overflow: 'unschedule',
        attractions: [{ attraction_id: 'penang-hill', user_priority: 3 }],
      }),
    )
  })

  it('lets the backend choose when nothing is selected, using the current version number', async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary()), { status: 200 }))
    const current = makeItinerary({ version: 3, items: [] })
    render(<GeneratePanel tripId={7} current={current} onGenerated={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Let TAOAS choose and generate' }))
    await vi.waitFor(() => expect(postedBody(fetchMock)).toMatchObject({ expected_version: 3, attractions: [] }))
  })

  it('explains a version conflict and tells the page to reload', async () => {
    stubFetch(new Response(JSON.stringify({ detail: 'Itinerary version conflict' }), { status: 409 }))
    const onFailed = vi.fn()
    render(<GeneratePanel tripId={7} current={undefined} onGenerated={vi.fn()} onFailed={onFailed} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Let TAOAS choose and generate' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('changed in another window')
    expect(onFailed).toHaveBeenCalled()
  })

  it('blocks a day window that ends before it starts', async () => {
    stubFetch(new Response('{}', { status: 200 }))
    render(<GeneratePanel tripId={7} current={undefined} onGenerated={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Day ends'), { target: { value: '07:00' } })
    expect(screen.getByText('The day must end after it starts.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Let TAOAS choose and generate' })).toBeDisabled()
  })

  it('closes without generating when cancelled', async () => {
    const fetchMock = stubFetch(new Response('{}', { status: 200 }))
    const onCancel = vi.fn()
    render(<GeneratePanel tripId={7} current={undefined} onGenerated={vi.fn()} onCancel={onCancel} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })

  it('does not generate an empty plan when the destination has no attractions', async () => {
    stubFetch(new Response('{}', { status: 200 }), [])
    render(<GeneratePanel tripId={7} current={undefined} onGenerated={vi.fn()} />)
    expect(await screen.findByText('No attractions are listed for this destination yet.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Let TAOAS choose and generate' })).toBeDisabled()
  })
})
