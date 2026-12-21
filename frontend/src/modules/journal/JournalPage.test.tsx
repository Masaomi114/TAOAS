import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import type { EntryRead, JournalRead, TripRead } from '../../api/client'
import { JournalPage } from './JournalPage'

afterEach(() => vi.unstubAllGlobals())

it('creates the journal, edits a post, and deletes it only after confirmation', async () => {
  const trip = { id: 7, destination: 'Penang' } as TripRead
  const entries: EntryRead[] = []
  const stamp = '2026-11-20T08:00:00Z'
  const book: JournalRead = { journal_id: 8, trip_id: 7, title: 'Penang', entries, created_at: stamp }
  let hasJournal = false
  let captionAttempts = 0
  let secondShare: string | null = null
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const fetchMock = vi.fn(async (path: string, request: RequestInit) => {
    if (path === '/api/journal/trip/7' && request.method === 'GET') {
      return hasJournal ? reply(book) : reply({ detail: 'Journal not found' }, 404)
    }
    if (path === '/api/journal/8/album-link') return reply({ url: '/api/journal/albums/active' })
    if (path === '/api/journal/entries/1' && request.method === 'DELETE') {
      entries.splice(0, 1)
      return new Response(null, { status: 204 })
    }
    if (path === '/api/journal/entries/2/share-link') {
      if (request.method === 'POST') secondShare = '/shared/second'
      if (request.method === 'DELETE') {
        secondShare = null
        return new Response(null, { status: 204 })
      }
      return reply({ url: secondShare })
    }
    if (path.endsWith('/share-link') && request.method === 'GET') {
      return reply({ url: path.includes('/entries/1/') ? '/shared/example' : null })
    }
    if (path === '/api/itinerary/7') {
      return reply({ days: [{ items: [{ attraction: { name: 'George Town' } }] }] })
    }
    const fields = JSON.parse(String(request.body))
    if (path === '/api/journal/trip/7/caption' && request.method === 'POST') {
      expect(fields).toEqual({ place: 'George Town', details: 'food, friends' })
      captionAttempts += 1
      return captionAttempts === 1
        ? reply({ detail: 'DeepSeek is unavailable. Try again shortly.' }, 503)
        : reply({ caption: 'A night out in George Town.' })
    }
    if (path === '/api/journal' && request.method === 'POST') {
      hasJournal = true
      return reply(book, 201)
    }
    if (path === '/api/journal/8/entries' && request.method === 'POST') {
      const entry = {
        ...fields, entry_id: entries.length + 1, journal_id: 8, order: entries.length + 1,
        photo_paths: [], is_shared: false, itinerary_item_id: null, created_at: stamp, updated_at: stamp,
      }
      entries.push(entry)
      return reply(entry, 201)
    }
    if (path === '/api/journal/entries/1' && request.method === 'PATCH') {
      Object.assign(entries[0], fields)
      return reply(entries[0])
    }
    throw new Error(`Unexpected request to ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)

  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Outlet context={{ trip }} />}>
          <Route index element={<JournalPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  const user = userEvent.setup()
  await screen.findByText('No posts yet')
  expect(screen.getAllByRole('radio')).toHaveLength(2)
  expect(screen.queryByRole('radio', { name: 'Members only' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Polish text' })).toBeNull()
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
  expect(screen.getByRole('radio', { name: 'Private' })).toBeChecked()
  const post = screen.getByLabelText('Post')
  await user.type(post, 'food, friends')
  const generate = screen.getByRole('button', { name: 'Generate from details' })
  expect(generate).toBeDisabled()
  const placeField = await screen.findByRole('combobox', { name: 'Place' })
  const options = document.getElementById(placeField.getAttribute('list') ?? '')
  expect(options?.querySelector('option[value="George Town"]')).toBeInTheDocument()
  await user.type(placeField, 'George Town')
  expect(screen.getByLabelText('Place')).toHaveValue('George Town')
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
  expect(screen.queryByLabelText('Generated caption')).toBeNull()
  await user.clear(post)
  await user.paste('Night market')
  expect(screen.getByLabelText('Post')).toHaveValue('Night market')
  await user.click(screen.getByRole('button', { name: 'Post' }))
  await screen.findByText('Night market', { selector: 'p' })

  expect(screen.queryByText(/History \(/)).toBeNull()
  expect(screen.getByText('0/5 generated')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Edit post 1' }))
  const editForm = screen.getByRole('form', { name: 'Edit post' })
  expect(within(editForm).getByRole('radio', { name: 'Public' })).toBeChecked()
  const text = within(editForm).getByLabelText('Post')
  await user.clear(text)
  await user.paste('Sunrise walk')
  await user.click(within(editForm).getByRole('button', { name: 'Save changes' }))

  expect(await screen.findByText('Sunrise walk', { selector: 'p' })).toBeInTheDocument()
  expect(screen.getByText('Night market', { selector: 'p' })).toBeInTheDocument()
  expect(entries[0].in_moments).toBe(true)
  expect(entries[0].public_moment).toBe(true)
  expect(screen.getByRole('heading', { name: 'Penang Hill' })).toBeInTheDocument()
  expect(fetchMock.mock.calls.filter(([path]) => path === '/api/journal')).toHaveLength(1)
  const secondPost = within(screen.getByRole('article', { name: 'Post 2' }))
  expect(secondPost.getByText('Private')).toBeInTheDocument()
  await user.click(secondPost.getByText('Share', { selector: 'summary' }))
  await user.click(await secondPost.findByRole('button', { name: 'Create share link' }))
  expect(await secondPost.findByText('Share link active')).toBeInTheDocument()
  await user.click(await secondPost.findByRole('button', { name: 'Revoke link' }))
  expect(await secondPost.findByText('Private')).toBeInTheDocument()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  try {
    await user.click(screen.getByRole('button', { name: 'Delete post 2' }))
    await waitFor(() => expect(confirm).toHaveBeenNthCalledWith(1, 'Delete the post at George Town?'))
    expect(screen.getByText('Sunrise walk', { selector: 'p' })).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([path, request]) => request.method === 'DELETE' && !path.endsWith('/share-link'))).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Delete post 1' }))
    expect(await screen.findByText('Post deleted.')).toBeInTheDocument()
    expect(screen.queryByText('Sunrise walk', { selector: 'p' })).toBeNull()
    expect(screen.getByText('Night market', { selector: 'p' })).toBeInTheDocument()
    expect(confirm).toHaveBeenNthCalledWith(2, 'Delete the post at Penang Hill?\n\nIts share link will stop working.')
  } finally {
    confirm.mockRestore()
  }
})

it('regenerates from the original, caps at five and lets the author choose or undo a version', async () => {
  const requests: unknown[] = []
  const saved: unknown[] = []
  vi.stubGlobal('fetch', async (path: string, request: RequestInit) => {
    if (path === '/api/journal/trip/7') {
      return Response.json({ journal_id: 8, trip_id: 7, title: 'Penang', entries: [] })
    }
    if (path === '/api/itinerary/7') return Response.json({ days: [] })
    if (path === '/api/journal/trip/7/caption') {
      requests.push(JSON.parse(String(request.body)))
      return Response.json({ caption: 'Caption ' + requests.length })
    }
    if (path === '/api/journal/8/entries') {
      saved.push(JSON.parse(String(request.body)))
      return Response.json({}, { status: 201 })
    }
    throw new Error('Unexpected request ' + path)
  })
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Outlet context={{ trip: { id: 7, destination: 'Penang' } }} />}>
          <Route index element={<JournalPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
  const user = userEvent.setup()
  const post = await screen.findByLabelText('Post')
  await user.type(screen.getByLabelText('Place'), 'Beach')
  await user.type(post, 'Sunset')
  await user.type(screen.getByLabelText('Private notes (optional)'), 'Private')
  const button = (name: string) => screen.getByRole('button', { name })
  await user.click(button('Generate from details'))
  for (let i = 2; i <= 5; i++) {
    await user.click(button('Regenerate'))
    expect(post).toHaveValue('Caption ' + i)
  }
  expect(screen.getByText('5/5 generated')).toBeInTheDocument()
  expect(button('Regenerate')).toBeDisabled()
  await user.click(button('Regenerate'))
  for (const previous of ['Caption 4', 'Caption 3', 'Caption 2', 'Caption 1', 'Sunset']) {
    await user.click(button('Undo caption generation'))
    expect(post).toHaveValue(previous)
  }
  expect(screen.queryByRole('button', { name: 'Undo caption generation' })).toBeNull()
  expect(screen.getByText('5/5 generated')).toBeInTheDocument()
  expect(button('Regenerate')).toBeDisabled()
  await user.click(screen.getByText('History (5)'))
  await user.click(button('Use Version 1'))
  await user.type(post, ' edited')
  await user.click(button('Use Original details'))
  expect(post).toHaveValue('Sunset')
  await user.click(button('Use Version 2'))
  expect(post).toHaveValue('Caption 2')
  await user.click(button('Undo caption generation'))
  expect(post).toHaveValue('Sunset')
  await user.click(button('Undo caption generation'))
  expect(post).toHaveValue('Caption 1 edited')
  await user.click(button('Use Version 3'))
  expect(button('Regenerate')).toBeDisabled()
  expect(requests).toEqual(Array(5).fill({ place: 'Beach', details: 'Sunset' }))
  await user.type(post, '!')
  await user.click(button('Post'))
  expect(saved).toEqual([{ place_name: 'Beach', text: 'Caption 3!', notes: 'Private', in_moments: false, public_moment: false }])
  expect(await screen.findByText('0/5 generated')).toBeInTheDocument()
  expect(screen.queryByText('History (5)')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Undo caption generation' })).toBeNull()
  expect(button('Generate from details')).toBeDisabled()
})

it.each([true, false])('confirms withdrawal and keeps cancelled drafts (public=%s)', async (isPublic) => {
  const user = userEvent.setup()
  const entry = {
    entry_id: 1, journal_id: 8, order: 1, text: 'Morning', place_name: 'Beach', photo_paths: [],
    in_moments: true, public_moment: isPublic, created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z',
  }
  const fetchMock = vi.fn(async (path: string, request: RequestInit) => {
    if (path === '/api/journal/trip/7') return Response.json({ journal_id: 8, title: 'Trip', entries: [entry] })
    if (path === '/api/itinerary/7') return Response.json({ days: [] })
    if (path === '/api/journal/8/album-link') return Response.json({ url: null })
    if (path === '/api/journal/entries/1' && request.method === 'PATCH') {
      Object.assign(entry, JSON.parse(String(request.body)))
      return Response.json(entry)
    }
    throw new Error(path)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<MemoryRouter><Routes>
    <Route path="/" element={<Outlet context={{ trip: { id: 7, destination: 'Penang' } }} />}>
      <Route index element={<JournalPage />} />
    </Route>
  </Routes></MemoryRouter>)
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
  const patches = () => fetchMock.mock.calls.filter(([, request]) => request.method === 'PATCH')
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
    expect(JSON.parse(String(patches()[0][1].body))).toMatchObject({
      in_moments: false, public_moment: false, text: 'Sunrise walk', photos: [draft.getAttribute('src')],
    })
  } finally {
    withdraw.mockRestore()
  }

  expect(await screen.findByText('Sunrise walk', { selector: 'p' })).toBeInTheDocument()
  expect(entry.in_moments).toBe(false)
  expect(entry.public_moment).toBe(false)
})
