import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Attraction, Itinerary, TripRead } from '../../api/client'
import { GeneratePanel } from './GeneratePanel'
import { makeAttraction, makeItem, makeItinerary, makeUnscheduled } from './testData'

const attractions: Attraction[] = [
  makeAttraction('khoo-kongsi', 'Khoo Kongsi', 'historical'),
  makeAttraction('penang-hill', 'Penang Hill', 'natural'),
]

/** Answer the catalog request, and record any POST request path + body. */
function stubFetch(postResponse: Response, catalog: Attraction[] = attractions) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      return postResponse
    }
    expect(path).toContain('/api/itinerary/attractions?trip_id=7')
    return new Response(JSON.stringify({ items: catalog, next_cursor: null, has_more: false }), {
      status: 200,
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function postedCall(fetchMock: ReturnType<typeof stubFetch>) {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
  return {
    path: String(call?.[0] ?? ''),
    body: JSON.parse(String(call?.[1]?.body)),
  }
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
    expect(postedCall(fetchMock)).toEqual({
      path: '/api/itinerary/generate',
      body: {
        trip_id: 7,
        expected_version: 0,
        preserve_locked: true,
        day_start_time: '08:00:00',
        day_end_time: '18:00:00',
        travel_mode: 'walking',
        overflow: 'keep',
        attractions: [{ attraction_id: 'penang-hill', user_priority: 1 }],
      },
    })
  })

  it('can leave the lowest-priority attractions out instead of keeping them all', async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary()), { status: 200 }))
    render(<GeneratePanel tripId={7} current={undefined} onGenerated={vi.fn()} />)
    fireEvent.click(await screen.findByRole('radio', { name: 'Leave lowest priority out' }))
    expect(screen.getByText(/listed as not scheduled/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Let TAOAS choose and generate' }))
    await vi.waitFor(() => expect(postedCall(fetchMock).body).toMatchObject({ overflow: 'unschedule' }))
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
      expect(postedCall(fetchMock).body).toMatchObject({
        overflow: 'unschedule',
        attractions: [{ attraction_id: 'penang-hill', user_priority: 3 }],
      }),
    )
  })

  it('filters out unlocked and unscheduled attractions from an old destination catalog', async () => {
    const ipohCatalog: Attraction[] = [
      makeAttraction('kellies-castle', "Kellie's Castle", 'historical'),
    ]
    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary({ version: 3 })), { status: 200 }), ipohCatalog)
    const current = makeItinerary({
      version: 2,
      items: [makeItem({ locked: false, attraction: makeAttraction('khoo-kongsi', 'Khoo Kongsi', 'historical') })],
    })
    current.unscheduled = [
      makeUnscheduled({ attraction: makeAttraction('penang-bird-park', 'Penang Bird Park', 'wildlife') }),
    ]

    render(<GeneratePanel tripId={7} current={current} onGenerated={vi.fn()} />)
    const generateBtn = await screen.findByRole('button', { name: 'Let TAOAS choose and generate' })
    fireEvent.click(generateBtn)

    await vi.waitFor(() =>
      expect(postedCall(fetchMock)).toEqual({
        path: '/api/itinerary/generate',
        body: expect.objectContaining({
          expected_version: 2,
          attractions: [],
        }),
      }),
    )
  })

  it('requires explicit confirmation to release cross-destination locked visits via /replan', async () => {
    const ipohCatalog: Attraction[] = [
      makeAttraction('kellies-castle', "Kellie's Castle", 'historical'),
    ]
    const ipohTrip = {
      id: 7,
      destination: 'Ipoh',
      start_date: '2026-11-20',
      end_date: '2026-11-21',
      updated_at: '2026-10-31T09:00:00Z',
    } as TripRead
    const current = makeItinerary({
      version: 2,
      isStale: true,
      items: [
        makeItem({
          item_id: 11,
          locked: true,
          attraction: makeAttraction('khoo-kongsi', 'Khoo Kongsi', 'historical'),
        }),
      ],
    })
    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary({ version: 3 })), { status: 200 }), ipohCatalog)
    const onGenerated = vi.fn()

    render(<GeneratePanel tripId={7} trip={ipohTrip} current={current} onGenerated={onGenerated} />)

    expect(await screen.findByRole('region', { name: 'Conflicting locked visits' })).toHaveTextContent('Khoo Kongsi')
    expect(screen.getByText(/Not in the Ipoh attraction catalog/)).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText(/Kellie's Castle/))
    fireEvent.click(screen.getByRole('button', { name: 'Release 1 conflicting lock and replan' }))

    await vi.waitFor(() => expect(onGenerated).toHaveBeenCalledTimes(1))
    expect(postedCall(fetchMock)).toEqual({
      path: '/api/itinerary/7/replan',
      body: {
        expected_version: 2,
        expected_trip_updated_at: '2026-10-31T09:00:00Z',
        release_item_ids: [11],
        preserve_locked: true,
        day_start_time: '09:00:00',
        day_end_time: '18:00:00',
        travel_mode: 'driving',
        overflow: 'keep',
        attractions: [{ attraction_id: 'kellies-castle' }],
      },
    })
  })

  it('keeps compatible locks while allowing date-shifted same-city locks to be re-selected on /replan', async () => {
    const shiftedTrip = {
      id: 7,
      destination: 'Penang',
      start_date: '2026-11-21',
      end_date: '2026-11-22',
      updated_at: '2026-10-31T10:00:00Z',
    } as TripRead
    const current = makeItinerary({
      version: 2,
      isStale: true,
      items: [
        makeItem({
          item_id: 21,
          locked: true,
          attraction: makeAttraction('khoo-kongsi', 'Khoo Kongsi', 'historical'),
        }),
      ],
    })
    current.days[1] = {
      date: '2026-11-21',
      items: [
        makeItem({
          item_id: 22,
          locked: true,
          attraction: makeAttraction('penang-hill', 'Penang Hill', 'natural'),
        }),
      ],
    }

    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary({ version: 3 })), { status: 200 }))
    render(<GeneratePanel tripId={7} trip={shiftedTrip} current={current} onGenerated={vi.fn()} />)

    const region = await screen.findByRole('region', { name: 'Conflicting locked visits' })
    expect(region).toHaveTextContent('Khoo Kongsi')
    expect(region).toHaveTextContent('1 compatible locked visit (Penang Hill) will stay locked.')
    expect(screen.getByRole('checkbox', { name: /Penang Hill/ })).toBeDisabled()

    // Re-select Khoo Kongsi for the shifted dates
    const khooCheckbox = screen.getByRole('checkbox', { name: /Khoo Kongsi/ })
    expect(khooCheckbox).not.toBeDisabled()
    fireEvent.click(khooCheckbox)
    fireEvent.click(screen.getByRole('button', { name: 'Release 1 conflicting lock and replan' }))

    await vi.waitFor(() =>
      expect(postedCall(fetchMock)).toEqual({
        path: '/api/itinerary/7/replan',
        body: expect.objectContaining({
          expected_version: 2,
          release_item_ids: [21],
          attractions: [{ attraction_id: 'khoo-kongsi' }],
        }),
      }),
    )
  })

  it('lets the backend choose when nothing is selected, using the current version number', async () => {
    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary()), { status: 200 }))
    const current = makeItinerary({ version: 3, items: [] })
    render(<GeneratePanel tripId={7} current={current} onGenerated={vi.fn()} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Let TAOAS choose and generate' }))
    await vi.waitFor(() => expect(postedCall(fetchMock).body).toMatchObject({ expected_version: 3, attractions: [] }))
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

  it('includes trip custom places in the selectable checklist and keeps same-city locked custom places compatible', async () => {
    const customPlace = {
      id: 4,
      trip_id: 7,
      created_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-20T00:00:00Z',
      attraction: makeAttraction('custom-4', 'Uncle Lim Kopitiam', 'market', {
        is_custom: true,
        custom_place_id: 4,
      }),
    }
    const fetchMock = stubFetch(new Response(JSON.stringify(makeItinerary()), { status: 200 }))
    render(<GeneratePanel tripId={7} current={undefined} customPlaces={[customPlace]} onGenerated={vi.fn()} />)

    const checkbox = await screen.findByRole('checkbox', { name: /Uncle Lim Kopitiam/ })
    expect(screen.getByText('Custom')).toBeInTheDocument()
    fireEvent.click(checkbox)
    fireEvent.click(screen.getByRole('button', { name: 'Generate with 1 chosen' }))

    await vi.waitFor(() =>
      expect(postedCall(fetchMock).body).toMatchObject({
        attractions: [{ attraction_id: 'custom-4' }],
      }),
    )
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
