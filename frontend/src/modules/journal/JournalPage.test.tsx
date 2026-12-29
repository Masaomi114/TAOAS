import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EntryRead, Itinerary, JournalRead, TripRead } from '../../api/client'
import { JournalPage } from './JournalPage'

afterEach(() => vi.unstubAllGlobals())

function makeStopItem(itemId: number, attractionId: string, name: string, startTime = '09:00:00', endTime = '10:30:00') {
  return {
    item_id: itemId,
    start_time: startTime,
    end_time: endTime,
    travel_time_from_previous_min: null,
    travel_time_status: 'not_applicable' as const,
    travel_time_source: null,
    travel_time_estimate: null,
    priority: 'high' as const,
    locked: true,
    reminders: ['Respect local heritage rules.'],
    reminder_notes: [{ text: 'Respect local heritage rules.', source: 'M3 guidance' }],
    attraction: {
      attraction_id: attractionId,
      name,
      type: 'historical' as const,
      lat: 5.41,
      lng: 100.33,
      coordinates_status: 'available' as const,
      is_custom: false,
      opening_hours: null,
      opening_hours_status: 'unavailable' as const,
      visit_duration_min: 90,
      source: 'M3 catalog',
      retrieved_at: '2026-11-20T00:00:00Z',
      visit_duration_estimate: {
        minutes: 90,
        is_estimate: true as const,
        source: 'M3 catalog',
        retrieved_at: '2026-11-20T00:00:00Z',
      },
    },
  }
}

function makeOverviewItinerary(): Itinerary {
  return {
    trip_id: 7,
    version: 2,
    generated_at: '2026-11-20T08:00:00Z',
    timezone: 'Asia/Kuala_Lumpur',
    is_stale: false,
    conflicts: [],
    input_snapshot: {
      id: 7,
      origin: 'Kuala Lumpur',
      destination: 'Penang',
      start_date: '2026-11-20',
      end_date: '2026-11-21',
      travellers: 2,
      budget: 1500,
      currency: 'MYR',
      interests: ['heritage'],
      request_text: null,
      timezone: 'Asia/Kuala_Lumpur',
      updated_at: '2026-11-20T07:00:00Z',
    },
    generation_input: {
      attractions: [],
      preserve_locked: true,
      day_start_time: '09:00:00',
      day_end_time: '18:00:00',
      travel_mode: 'driving',
      overflow: 'keep',
    },
    unscheduled: [],
    change_kind: 'generated',
    days: [
      {
        date: '2026-11-20',
        items: [
          makeStopItem(101, 'khoo-kongsi', 'Khoo Kongsi', '09:00:00', '10:30:00'),
          {
            ...makeStopItem(102, 'george-town', 'George Town', '11:00:00', '12:30:00'),
            travel_time_from_previous_min: 10,
            travel_time_status: 'available',
            travel_time_source: 'openrouteservice',
            travel_time_estimate: {
              minutes: 10,
              is_estimate: true,
              source: 'openrouteservice',
              retrieved_at: '2026-11-20T00:00:00Z',
            },
          },
        ],
      },
      { date: '2026-11-21', items: [] },
    ],
  }
}

function makeFiveDayItinerary(): Itinerary {
  const base = makeOverviewItinerary()
  return {
    ...base,
    days: [
      { date: '2026-11-20', items: [makeStopItem(101, 'khoo-kongsi', 'Khoo Kongsi')] },
      { date: '2026-11-21', items: [makeStopItem(102, 'george-town', 'George Town')] },
      { date: '2026-11-22', items: [makeStopItem(103, 'chew-jetty', 'Chew Jetty')] },
      { date: '2026-11-23', items: [makeStopItem(104, 'penang-hill', 'Penang Hill')] },
      { date: '2026-11-24', items: [makeStopItem(105, 'kek-lok-si', 'Kek Lok Si Temple')] },
    ],
  }
}

function renderWithTrip(trip: TripRead) {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Outlet context={{ trip }} />}>
          <Route index element={<JournalPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

describe('JournalPage (Trip Overview + #42 Community, Trip Album & Multi-Step Undo)', () => {
  it('opens write & posts views on demand, creates Public/Private posts, shows active trip link, shares, revokes, and deletes after confirmation', async () => {
    const trip = { id: 7, destination: 'Penang' } as TripRead
    const entries: EntryRead[] = []
    const stamp = '2026-11-20T08:00:00Z'
    const book: JournalRead = { journal_id: 8, trip_id: 7, title: 'Penang', entries, created_at: stamp }
    let hasJournal = false
    let captionAttempts = 0
    let secondShare: string | null = null
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

    const fetchMock = vi.fn(async (path: string, request?: RequestInit) => {
      const method = request?.method ?? 'GET'
      if (path === '/api/journal/trip/7' && method === 'GET') {
        return hasJournal ? reply(book) : reply({ detail: 'Journal not found' }, 404)
      }
      if (path === '/api/journal/8/album-link') return reply({ url: '/api/journal/albums/active' })
      if (path === '/api/journal/entries/1' && method === 'DELETE') {
        entries.splice(0, 1)
        return new Response(null, { status: 204 })
      }
      if (path === '/api/journal/entries/2/share-link') {
        if (method === 'POST') secondShare = '/shared/second'
        if (method === 'DELETE') {
          secondShare = null
          return new Response(null, { status: 204 })
        }
        return reply({ url: secondShare })
      }
      if (path.endsWith('/share-link') && method === 'GET') {
        return reply({ url: path.includes('/entries/1/') ? '/shared/example' : null })
      }
      if (path === '/api/itinerary/7') {
        return reply(makeOverviewItinerary())
      }
      const fields = JSON.parse(String(request?.body))
      if (path === '/api/journal/trip/7/caption' && method === 'POST') {
        expect(fields).toEqual({ place: 'George Town', details: 'food, friends' })
        captionAttempts += 1
        return captionAttempts === 1
          ? reply({ detail: 'DeepSeek is unavailable. Try again shortly.' }, 503)
          : reply({ caption: 'A night out in George Town.' })
      }
      if (path === '/api/journal' && method === 'POST') {
        hasJournal = true
        return reply(book, 201)
      }
      if (path === '/api/journal/8/entries' && method === 'POST') {
        const entry: EntryRead = {
          entry_id: entries.length + 1,
          journal_id: 8,
          order: entries.length + 1,
          text: fields.text ?? '',
          notes: fields.notes ?? null,
          place_name: fields.place_name ?? null,
          in_moments: Boolean(fields.in_moments),
          public_moment: Boolean(fields.public_moment),
          photo_paths: [],
          is_shared: false,
          share_link_active: false,
          itinerary_item_id: fields.itinerary_item_id ?? null,
          itinerary_item_status: fields.itinerary_item_id ? 'current' : 'unlinked',
          created_at: stamp,
          updated_at: stamp,
        }
        entries.push(entry)
        return reply(entry, 201)
      }
      if (path === '/api/journal/entries/1' && method === 'PATCH') {
        expect(fields.photos).toBeUndefined()
        Object.assign(entries[0], fields)
        return reply(entries[0])
      }
      throw new Error(`Unexpected request to ${method} ${path}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    renderWithTrip(trip)
    const user = userEvent.setup()

    expect(await screen.findByText('Khoo Kongsi')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'New post' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'My posts (0)' }))
    expect(await screen.findByText('No posts yet')).toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Write a post' })[0])
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    expect(screen.queryByRole('radio', { name: 'Members only' })).toBeNull()
    expect(screen.getByRole('radio', { name: 'Private' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Public' }))
    await user.type(screen.getByLabelText('Post'), 'Morning walk')
    expect(screen.getByRole('button', { name: 'Post' })).toBeDisabled()
    await user.type(screen.getByLabelText('Place'), 'Penang Hill')
    await user.click(screen.getByRole('button', { name: 'Post' }))
    await screen.findByText('Morning walk', { selector: 'p' })
    expect(entries[0].in_moments).toBe(true)
    expect(entries[0].public_moment).toBe(true)
    expect(await screen.findByText('Trip link active')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Manage trip link' })).toHaveAttribute('aria-expanded', 'false')

    await user.click(screen.getAllByRole('button', { name: 'Write a post' })[0])
    expect(screen.getByRole('radio', { name: 'Private' })).toBeChecked()
    const post = screen.getByLabelText('Post')
    await user.type(post, 'food, friends')
    const generate = screen.getByRole('button', { name: 'Generate from details' })
    expect(generate).toBeDisabled()
    const placeField = await screen.findByRole('combobox', { name: 'Place' })
    const options = document.getElementById(placeField.getAttribute('list') ?? '')
    expect(options?.querySelector('option[value="George Town"]')).toBeInTheDocument()
    await user.type(placeField, 'George Town')
    await user.click(generate)
    expect(await screen.findByRole('alert')).toHaveTextContent('DeepSeek is unavailable.')
    expect(post).toHaveValue('food, friends')
    expect(screen.getByText('0/5 generated')).toBeInTheDocument()

    await user.click(generate)
    await waitFor(() => expect(post).toHaveValue('A night out in George Town.'))
    await user.click(screen.getByRole('button', { name: 'Undo caption generation' }))
    expect(post).toHaveValue('food, friends')
    expect(screen.getByText('1/5 generated')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo caption generation' })).toBeNull()

    await user.clear(post)
    await user.type(post, 'Night market')
    await user.click(screen.getByRole('button', { name: 'Post' }))
    await screen.findByText('Night market', { selector: 'p' })
    expect(screen.queryByText(/History \(/)).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Edit post 1' }))
    expect(screen.getByText('0/5 generated')).toBeInTheDocument()
    expect(screen.queryByText(/History \(/)).toBeNull()
    const editForm = screen.getByRole('form', { name: 'Edit post' })
    expect(within(editForm).getByRole('radio', { name: 'Public' })).toBeChecked()
    const text = within(editForm).getByLabelText('Post')
    await user.clear(text)
    await user.type(text, 'Sunrise walk')
    await user.click(within(editForm).getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Sunrise walk', { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByText('Night market', { selector: 'p' })).toBeInTheDocument()
    expect(entries[0].in_moments).toBe(true)
    expect(entries[0].public_moment).toBe(true)
    expect(fetchMock.mock.calls.filter(([path]) => path === '/api/journal')).toHaveLength(1)

    const secondPost = within(screen.getByRole('article', { name: 'Post 2' }))
    expect(secondPost.getByText('Private')).toBeInTheDocument()
    await user.click(secondPost.getByText('Share', { selector: 'summary' }))
    expect(secondPost.getByText('Public snapshot preview')).toBeInTheDocument()
    await user.click(await secondPost.findByRole('button', { name: 'Create share link' }))
    expect(await secondPost.findByText('Share link active')).toBeInTheDocument()
    await user.click(await secondPost.findByRole('button', { name: 'Revoke link' }))
    expect(await secondPost.findByText('Private')).toBeInTheDocument()

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    try {
      await user.click(screen.getByRole('button', { name: 'Delete post 2' }))
      await waitFor(() => expect(confirm).toHaveBeenNthCalledWith(1, 'Delete the post at George Town?'))
      expect(screen.getByText('Sunrise walk', { selector: 'p' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Delete post 1' }))
      expect(await screen.findByText('Post deleted.')).toBeInTheDocument()
      expect(screen.queryByText('Sunrise walk', { selector: 'p' })).toBeNull()
      expect(confirm).toHaveBeenNthCalledWith(2, 'Delete the post at Penang Hill?\n\nIts share link will stop working.')
    } finally {
      confirm.mockRestore()
    }
  })

  it('regenerates from original details, caps at 5/5, supports continuous multi-step Undo, preserves stop link, and isolates unselected drafts', async () => {
    const trip = { id: 7, destination: 'Penang' } as TripRead
    const captionRequests: unknown[] = []
    const savedBodies: unknown[] = []
    let failFirst = true
    const stamp = '2026-11-20T09:00:00Z'
    const entries: EntryRead[] = [
      {
        entry_id: 1,
        journal_id: 8,
        order: 1,
        text: 'OTHER_UNSHARED_POST_883',
        notes: null,
        place_name: 'Chowrasta Market',
        in_moments: false,
        public_moment: false,
        photo_paths: [],
        is_shared: false,
        share_link_active: false,
        itinerary_item_id: null,
        itinerary_item_status: 'unlinked',
        created_at: stamp,
        updated_at: stamp,
      },
    ]

    vi.stubGlobal('fetch', vi.fn(async (path: string, request?: RequestInit) => {
      const method = request?.method ?? 'GET'
      if (path === '/api/journal/trip/7' && method === 'GET') {
        return Response.json({ journal_id: 8, trip_id: 7, title: 'Penang', entries, created_at: stamp })
      }
      if (path === '/api/journal/8/album-link') return Response.json({ url: null })
      if (path === '/api/itinerary/7') {
        return Response.json(makeOverviewItinerary())
      }
      if (path === '/api/journal/trip/7/caption' && method === 'POST') {
        const body = JSON.parse(String(request?.body))
        if (failFirst) {
          failFirst = false
          return Response.json({ detail: 'DeepSeek temporary timeout.' }, { status: 503 })
        }
        captionRequests.push(body)
        const n = captionRequests.length
        return Response.json({ caption: n === 1 ? 'UNSELECTED_DRAFT_V1_882' : `Caption ${n}` })
      }
      if (path === '/api/journal/8/entries' && method === 'POST') {
        const body = JSON.parse(String(request?.body))
        savedBodies.push(body)
        const created: EntryRead = {
          entry_id: 2,
          journal_id: 8,
          order: 2,
          text: body.text,
          notes: body.notes,
          place_name: body.place_name,
          in_moments: Boolean(body.in_moments),
          public_moment: Boolean(body.public_moment),
          photo_paths: [],
          is_shared: false,
          share_link_active: false,
          itinerary_item_id: body.itinerary_item_id,
          itinerary_item_status: 'current',
          created_at: stamp,
          updated_at: stamp,
        }
        entries.push(created)
        return Response.json(created, { status: 201 })
      }
      if (path.endsWith('/share-link')) {
        return Response.json({ url: request?.method === 'POST' ? '/api/journal/shared/tok' : null })
      }
      throw new Error(`Unexpected request ${method} ${path}`)
    }))

    renderWithTrip(trip)
    const user = userEvent.setup()

    // Start from Stop A (Khoo Kongsi, item_id: 101)
    await user.click(await screen.findByRole('button', { name: 'Write about Khoo Kongsi' }))
    expect(screen.getByText('Linked to scheduled visit')).toBeInTheDocument()

    const post = screen.getByLabelText('Post')
    await user.type(post, 'Carved pillars')
    await user.type(screen.getByLabelText('Private notes (optional)'), 'SECRET_PRIVATE_NOTE_881')

    // First attempt fails -> 0/5 generated, text & Undo unaffected
    await user.click(screen.getByRole('button', { name: 'Generate from details' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('DeepSeek temporary timeout.')
    expect(screen.getByText('0/5 generated')).toBeInTheDocument()
    expect(post).toHaveValue('Carved pillars')
    expect(screen.queryByRole('button', { name: 'Undo caption generation' })).toBeNull()

    // Retry -> V1..V5 up to 5/5 cap
    await user.click(screen.getByRole('button', { name: 'Generate from details' }))
    await waitFor(() => expect(post).toHaveValue('UNSELECTED_DRAFT_V1_882'))
    for (let i = 2; i <= 5; i += 1) {
      await user.click(screen.getByRole('button', { name: 'Regenerate' }))
      await waitFor(() => expect(post).toHaveValue(`Caption ${i}`))
    }
    expect(screen.getByText('5/5 generated')).toBeInTheDocument()
    const regenBtn = screen.getByRole('button', { name: 'Regenerate' })
    expect(regenBtn).toBeDisabled()
    await user.click(regenBtn)
    expect(captionRequests).toHaveLength(5)
    expect(captionRequests).toEqual(Array(5).fill({ place: 'Khoo Kongsi', details: 'Carved pillars' }))

    // Continuous multi-step Undo across all 5 generated versions back to original text (#42 undoStack)
    for (const expected of ['Caption 4', 'Caption 3', 'Caption 2', 'UNSELECTED_DRAFT_V1_882', 'Carved pillars']) {
      await user.click(screen.getByRole('button', { name: 'Undo caption generation' }))
      expect(post).toHaveValue(expected)
    }
    expect(screen.queryByRole('button', { name: 'Undo caption generation' })).toBeNull()

    // Switch across History versions + manual edit + multi-step Undo; stop link stays intact!
    await user.click(screen.getByText('History (5)'))
    await user.click(screen.getByRole('button', { name: 'Use Version 2' }))
    await user.type(post, ' edited')
    await user.click(screen.getByRole('button', { name: 'Use Original details' }))
    expect(post).toHaveValue('Carved pillars')
    await user.click(screen.getByRole('button', { name: 'Use Version 3' }))
    expect(post).toHaveValue('Caption 3')
    await user.click(screen.getByRole('button', { name: 'Undo caption generation' }))
    expect(post).toHaveValue('Carved pillars')
    await user.click(screen.getByRole('button', { name: 'Undo caption generation' }))
    expect(post).toHaveValue('Caption 2 edited')
    await user.click(screen.getByRole('button', { name: 'Use Version 3' }))
    expect(screen.getByText('Linked to scheduled visit')).toBeInTheDocument()

    // Manual edit at 5/5 + Save
    await user.type(post, '!')
    await user.click(screen.getByRole('button', { name: 'Post' }))
    await waitFor(() => expect(savedBodies).toHaveLength(1))
    expect(savedBodies[0]).toEqual({
      place_name: 'Khoo Kongsi',
      text: 'Caption 3!',
      notes: 'SECRET_PRIVATE_NOTE_881',
      in_moments: false,
      public_moment: false,
      itinerary_item_id: 101,
      verify_itinerary_item: true,
    })

    // Verify saved Post 2 share preview & caption contain ONLY 'Caption 3!', never unselected draft V1 or private note
    const savedArticle = within(await screen.findByRole('article', { name: 'Post 2' }))
    await user.click(savedArticle.getByText('Share', { selector: 'summary' }))
    expect(savedArticle.getByLabelText('Social media caption')).toHaveValue('Caption 3!')
    expect(savedArticle.queryByText(/UNSELECTED_DRAFT_V1_882/)).toBeNull()
    expect(savedArticle.queryByText(/OTHER_UNSHARED_POST_883/)).toBeNull()

    // Reopening write view starts fresh at 0/5 with no History
    await user.click(screen.getAllByRole('button', { name: 'Write a post' })[0])
    expect(screen.getByText('0/5 generated')).toBeInTheDocument()
    expect(screen.queryByText(/History \(/)).toBeNull()
  })

  it.each([true, false])('confirms withdrawal from Moments and keeps cancelled drafts (public=%s)', async (isPublic) => {
    const user = userEvent.setup()
    const entry: EntryRead = {
      entry_id: 1,
      journal_id: 8,
      order: 1,
      text: 'Morning',
      notes: null,
      place_name: 'Beach',
      photo_paths: [],
      is_shared: false,
      share_link_active: false,
      itinerary_item_id: null,
      itinerary_item_status: 'unlinked',
      in_moments: true,
      public_moment: isPublic,
      created_at: '2026-12-01T08:00:00Z',
      updated_at: '2026-12-01T08:00:00Z',
    }
    const fetchMock = vi.fn(async (path: string, request?: RequestInit) => {
      const method = request?.method ?? 'GET'
      if (path === '/api/journal/trip/7') {
        return Response.json({ journal_id: 8, trip_id: 7, title: 'Trip', entries: [entry], created_at: entry.created_at })
      }
      if (path === '/api/itinerary/7') return Response.json({ days: [] })
      if (path === '/api/journal/8/album-link') return Response.json({ url: null })
      if (path === '/api/journal/entries/1' && method === 'PATCH') {
        Object.assign(entry, JSON.parse(String(request?.body)))
        return Response.json(entry)
      }
      throw new Error(path)
    })
    vi.stubGlobal('fetch', fetchMock)

    renderWithTrip({ id: 7, destination: 'Penang' } as TripRead)
    await user.click(await screen.findByRole('button', { name: 'My posts (1)' }))
    await user.click(await screen.findByRole('button', { name: 'Edit post 1' }))
    const editForm = screen.getByRole('form', { name: 'Edit post' })
    expect(within(editForm).getByRole('radio', { name: isPublic ? 'Public' : 'Private' })).toBeChecked()
    await user.click(within(editForm).getByRole('radio', { name: 'Private' }))
    const text = within(editForm).getByLabelText('Post')
    await user.clear(text)
    await user.type(text, 'Sunrise walk')
    const photo = new File(['draft'], 'beach.jpg', { type: 'image/jpeg' })
    await user.upload(within(editForm).getByLabelText('Choose photos'), photo)
    const draft = await within(editForm).findByAltText('Preview 1')
    const save = within(editForm).getByRole('button', { name: 'Save changes' })
    const withdraw = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const patches = () => fetchMock.mock.calls.filter(([, request]) => request?.method === 'PATCH')
    try {
      await user.click(save)
      expect(withdraw).toHaveBeenCalledWith(expect.stringContaining('permanently clears its likes and comments'))
      expect(patches()).toHaveLength(0)
      expect(text).toHaveValue('Sunrise walk')
      expect(draft).toBeInTheDocument()
      expect(within(editForm).getByRole('radio', { name: 'Private' })).toBeChecked()
      await user.click(save)
      expect(withdraw).toHaveBeenCalledTimes(2)
      expect(patches()).toHaveLength(1)
      expect(JSON.parse(String(patches()[0][1]?.body))).toMatchObject({
        in_moments: false,
        public_moment: false,
        text: 'Sunrise walk',
        photos: [draft.getAttribute('src')],
      })
    } finally {
      withdraw.mockRestore()
    }

    expect(await screen.findByText('Sunrise walk', { selector: 'p' })).toBeInTheDocument()
    expect(entry.in_moments).toBe(false)
    expect(entry.public_moment).toBe(false)
  })

  it('isolates caption sessions across stops/modes, ignores late async caption responses, and keeps draft on save failure (§3.4 row 3)', async () => {
    const trip = { id: 7, destination: 'Penang' } as TripRead
    let pendingResolve: ((res: Response) => void) | null = null
    let failFirstSave = true
    const stamp = '2026-11-20T10:00:00Z'
    const entries: EntryRead[] = []

    vi.stubGlobal('fetch', vi.fn(async (path: string, request?: RequestInit) => {
      const method = request?.method ?? 'GET'
      if (path === '/api/journal/trip/7' && method === 'GET') {
        return Response.json({ journal_id: 8, trip_id: 7, title: 'Penang', entries, created_at: stamp })
      }
      if (path === '/api/journal/8/album-link') return Response.json({ url: null })
      if (path === '/api/itinerary/7') {
        return Response.json(makeOverviewItinerary())
      }
      if (path === '/api/journal/trip/7/caption' && method === 'POST') {
        const body = JSON.parse(String(request?.body))
        if (body.details === 'Slow request from Stop A') {
          return new Promise<Response>((resolve) => {
            pendingResolve = resolve
          })
        }
        return Response.json({ caption: `Fresh for ${body.place}` })
      }
      if (path === '/api/journal/8/entries' && method === 'POST') {
        if (failFirstSave) {
          failFirstSave = false
          return Response.json({ detail: 'Temporary storage error.' }, { status: 500 })
        }
        const body = JSON.parse(String(request?.body))
        const created: EntryRead = {
          entry_id: 1,
          journal_id: 8,
          order: 1,
          text: body.text,
          notes: body.notes,
          place_name: body.place_name,
          in_moments: Boolean(body.in_moments),
          public_moment: Boolean(body.public_moment),
          photo_paths: [],
          is_shared: false,
          share_link_active: false,
          itinerary_item_id: body.itinerary_item_id,
          itinerary_item_status: 'current',
          created_at: stamp,
          updated_at: stamp,
        }
        entries.push(created)
        return Response.json(created, { status: 201 })
      }
      throw new Error(`Unexpected ${method} ${path}`)
    }))

    renderWithTrip(trip)
    const user = userEvent.setup()

    // Start on Stop A with an in-flight caption request
    await user.click(await screen.findByRole('button', { name: 'Write about Khoo Kongsi' }))
    await user.type(screen.getByLabelText('Post'), 'Slow request from Stop A')
    await user.click(screen.getByRole('button', { name: 'Generate from details' }))
    expect(pendingResolve).not.toBeNull()

    // Switch directly to Stop B while Stop A's caption request is still in flight!
    await user.click(screen.getByRole('button', { name: 'Write about George Town' }))
    expect(screen.getByLabelText('Place')).toHaveValue('George Town')
    expect(screen.getByLabelText('Post')).toHaveValue('')
    expect(screen.getByText('0/5 generated')).toBeInTheDocument()

    // Resolve Stop A's late response -> MUST be ignored by Stop B's session!
    await act(async () => {
      pendingResolve?.(Response.json({ caption: 'LATE_LEAKED_CAPTION_FROM_A' }))
    })
    expect(screen.getByLabelText('Post')).toHaveValue('')
    expect(screen.getByText('0/5 generated')).toBeInTheDocument()
    expect(screen.queryByText(/History \(/)).toBeNull()

    // Generate on Stop B, then test save failure preserves draft + History
    await user.type(screen.getByLabelText('Post'), 'Street art walk')
    await user.click(screen.getByRole('button', { name: 'Generate from details' }))
    await waitFor(() => expect(screen.getByLabelText('Post')).toHaveValue('Fresh for George Town'))
    expect(screen.getByText('1/5 generated')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Post' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Temporary storage error.')
    expect(screen.getByLabelText('Post')).toHaveValue('Fresh for George Town')
    expect(screen.getByText('1/5 generated')).toBeInTheDocument()
    expect(screen.getByText('History (1)')).toBeInTheDocument()

    // Retry save succeeds -> clears session and shows saved post
    await user.click(screen.getByRole('button', { name: 'Post' }))
    expect(await screen.findByRole('article', { name: 'Post 1' })).toBeInTheDocument()
  })

  it('preserves historical stop link on edit, reorders a Public post via order-only PATCH without clearing visibility, and jumps across 5-day groups to Day 5 stop', async () => {
    const trip = {
      id: 7,
      destination: 'Penang',
      start_date: '2026-11-20',
      end_date: '2026-11-24',
    } as TripRead
    const stamp = '2026-11-20T09:00:00Z'
    let failFirstReorder = true
    const patchPayloads: Record<number, unknown[]> = { 10: [], 11: [] }

    // Entry 10 has historical item_id 55 AND is Public! Reordering must send ONLY { order } and keep Public + item_id 55!
    const entries: EntryRead[] = [
      {
        entry_id: 10,
        journal_id: 8,
        order: 1,
        text: 'Earlier visit notes',
        notes: null,
        place_name: 'Khoo Kongsi',
        in_moments: true,
        public_moment: true,
        photo_paths: [],
        is_shared: false,
        share_link_active: false,
        itinerary_item_id: 55,
        itinerary_item_status: 'historical',
        created_at: stamp,
        updated_at: stamp,
      },
      {
        entry_id: 11,
        journal_id: 8,
        order: 2,
        text: 'Day 5 temple climb',
        notes: null,
        place_name: 'Kek Lok Si Temple',
        in_moments: false,
        public_moment: false,
        photo_paths: [],
        is_shared: false,
        share_link_active: false,
        itinerary_item_id: 105,
        itinerary_item_status: 'current',
        created_at: stamp,
        updated_at: stamp,
      },
    ]

    vi.stubGlobal('fetch', vi.fn(async (path: string, request?: RequestInit) => {
      const method = request?.method ?? 'GET'
      if (path === '/api/journal/trip/7' && method === 'GET') {
        return Response.json({ journal_id: 8, trip_id: 7, title: 'Penang', entries, created_at: stamp })
      }
      if (path === '/api/journal/8/album-link') return Response.json({ url: null })
      if (path === '/api/itinerary/7') {
        return Response.json(makeFiveDayItinerary())
      }
      if (path === '/api/journal/trip/7/caption' && method === 'POST') {
        return Response.json({ caption: 'Polished historical memory.' })
      }
      if (path === '/api/journal/entries/10' && method === 'PATCH') {
        const body = JSON.parse(String(request?.body))
        patchPayloads[10].push(body)
        if ('order' in body) {
          if (failFirstReorder) {
            failFirstReorder = false
            return Response.json({ detail: 'Reorder lock conflict.' }, { status: 500 })
          }
          const moved = entries.splice(0, 1)[0]
          entries.splice(1, 0, moved)
          entries.forEach((item, idx) => {
            item.order = idx + 1
          })
          return Response.json(moved)
        }
        Object.assign(entries[0], body)
        return Response.json(entries[0])
      }
      throw new Error(`Unexpected ${method} ${path}`)
    }))

    renderWithTrip(trip)
    const user = userEvent.setup()

    expect(await screen.findByText('Khoo Kongsi')).toBeInTheDocument()
    expect(screen.queryByText('Kek Lok Si Temple')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'My posts (2)' }))
    const post1 = within(await screen.findByRole('article', { name: 'Post 1' }))
    expect(post1.getByText('From an earlier itinerary version')).toBeInTheDocument()
    expect(post1.getByText('Public')).toBeInTheDocument()
    expect(post1.queryByRole('button', { name: 'View stop in overview' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Edit post 1' }))
    expect(screen.getByText('Linked to an earlier itinerary version')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Public' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Generate from details' }))
    await waitFor(() => expect(screen.getByLabelText('Post')).toHaveValue('Polished historical memory.'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    // Verify PATCH preserved Public visibility AND did NOT overwrite historical itinerary_item_id 55
    await waitFor(() => expect(patchPayloads[10]).toHaveLength(1))
    expect(patchPayloads[10][0]).toEqual({
      place_name: 'Khoo Kongsi',
      text: 'Polished historical memory.',
      notes: null,
      in_moments: true,
      public_moment: true,
    })

    // First Move up fails -> shows alert and keeps posts operable; second Move up succeeds with ONLY { order: 2 }!
    await user.click(await screen.findByRole('button', { name: 'Move post 1 up' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Reorder lock conflict.')
    await user.click(screen.getByRole('button', { name: 'Move post 1 up' }))
    await waitFor(() => expect(patchPayloads[10]).toHaveLength(3))
    expect(patchPayloads[10][2]).toEqual({ order: 2 })

    // Reordered entry 10 (now Post 2) is STILL Public and STILL linked to earlier itinerary version!
    const movedPublicPost = within(await screen.findByRole('article', { name: 'Post 2' }))
    expect(movedPublicPost.getByText('Public')).toBeInTheDocument()
    expect(movedPublicPost.getByText('From an earlier itinerary version')).toBeInTheDocument()

    // Locate current stop (item_id 105 on Day 5) -> switches to overview, auto-pages to Day 5, and focuses button!
    const currentPostArticle = within(await screen.findByRole('article', { name: 'Post 1' }))
    await user.click(currentPostArticle.getByRole('button', { name: 'View stop in overview' }))
    await waitFor(() => expect(screen.getByText('Kek Lok Si Temple')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Write about Kek Lok Si Temple' })).toHaveFocus()
  })

  it('coalesces contiguous manual edits into one Undo step so D0 -> V1 -> M1 -> V2 unwinds cleanly as M1 -> V1 -> D0 (TC-14)', async () => {
    const trip = { id: 7, destination: 'Penang' } as TripRead
    const captionPayloads: unknown[] = []
    let generationIndex = 0

    vi.stubGlobal('fetch', vi.fn(async (path: string, request?: RequestInit) => {
      const method = request?.method ?? 'GET'
      if (path === '/api/journal/trip/7' && method === 'GET') {
        return Response.json({ detail: 'Journal not found' }, { status: 404 })
      }
      if (path === '/api/itinerary/7') {
        return Response.json(makeOverviewItinerary())
      }
      if (path === '/api/journal/trip/7/caption' && method === 'POST') {
        const body = JSON.parse(String(request?.body))
        captionPayloads.push(body)
        generationIndex += 1
        return Response.json({ caption: `AI Draft V${generationIndex}` })
      }
      throw new Error(`Unexpected ${method} ${path}`)
    }))

    renderWithTrip(trip)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Write about Khoo Kongsi' }))
    const post = screen.getByLabelText('Post')
    const notesField = screen.getByLabelText('Private notes (optional)')

    // Step 1: Enter D0 and private note
    await user.type(post, 'D0 heritage courtyard')
    await user.type(notesField, 'PRIVATE_NOTE_NEVER_SENT_771')
    expect(screen.queryByRole('button', { name: 'Undo caption generation' })).toBeNull()

    // Step 2: Generate V1
    await user.click(screen.getByRole('button', { name: 'Generate from details' }))
    await waitFor(() => expect(post).toHaveValue('AI Draft V1'))
    expect(screen.getByText('1/5 generated')).toBeInTheDocument()

    // Step 3: Multi-keystroke manual edit from V1 into M1 (coalesced into a single Undo checkpoint)
    await user.clear(post)
    await user.type(post, 'M1 custom traveller edit')
    expect(post).toHaveValue('M1 custom traveller edit')

    // Step 4: Regenerate V2 (still uses original D0 details, never private notes)
    await user.click(screen.getByRole('button', { name: 'Regenerate' }))
    await waitFor(() => expect(post).toHaveValue('AI Draft V2'))
    expect(screen.getByText('2/5 generated')).toBeInTheDocument()
    expect(captionPayloads).toEqual([
      { place: 'Khoo Kongsi', details: 'D0 heritage courtyard' },
      { place: 'Khoo Kongsi', details: 'D0 heritage courtyard' },
    ])

    // Step 5: Three consecutive Undo clicks restore M1 -> V1 -> D0 in exact order!
    await user.click(screen.getByRole('button', { name: 'Undo caption generation' }))
    expect(post).toHaveValue('M1 custom traveller edit')

    await user.click(screen.getByRole('button', { name: 'Undo caption generation' }))
    expect(post).toHaveValue('AI Draft V1')

    await user.click(screen.getByRole('button', { name: 'Undo caption generation' }))
    expect(post).toHaveValue('D0 heritage courtyard')
    expect(screen.queryByRole('button', { name: 'Undo caption generation' })).toBeNull()

    // Step 6: Manual edit after Undo / History selection also starts a fresh single Undo group
    await user.click(screen.getByText('History (2)'))
    await user.click(screen.getByRole('button', { name: 'Use Version 2' }))
    expect(post).toHaveValue('AI Draft V2')
    await user.type(post, ' + M2')
    expect(post).toHaveValue('AI Draft V2 + M2')
    await user.click(screen.getByRole('button', { name: 'Undo caption generation' }))
    expect(post).toHaveValue('AI Draft V2')
    await user.click(screen.getByRole('button', { name: 'Undo caption generation' }))
    expect(post).toHaveValue('D0 heritage courtyard')
  })
})
