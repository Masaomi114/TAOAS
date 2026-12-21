import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { CurrentUserContext } from '../../components/RequireAuth/currentUser'
import { MomentsPage } from './MomentsPage'

beforeAll(() => {
  // jsdom does not implement native modal dialogs.
  const proto = HTMLDialogElement.prototype
  if (typeof proto.showModal === 'function') return
  proto.showModal = function () { this.open = true }
  proto.close = function () { this.open = false }
  return () => {
    Reflect.deleteProperty(proto, 'showModal')
    Reflect.deleteProperty(proto, 'close')
  }
})

afterEach(() => vi.unstubAllGlobals())

const item = {
  entry_id: 4, author_name: 'Maya', place_name: 'Penang Hill', text: 'Morning light',
  photo_paths: ['/api/journal/moments/4/photos/example'], published_at: '2026-12-20T13:00:00Z',
  liked: false, like_count: 2, comment_count: 0, public_moment: true, sample_topic: 'Nature',
}

function setup(member = false, hasMore = false) {
  const comments: unknown[] = []
  const fetchMock = vi.fn(async (path: string, request: RequestInit) => {
    if (path === '/api/journal/moments?page=1') return Response.json({ items: [item], has_more: hasMore })
    if (path === '/api/journal/moments?page=2') {
      return Response.json({ items: [{ ...item, entry_id: 9, sample_topic: null, text: 'Local post' }], has_more: false })
    }
    if (path === '/api/journal/moments/4/like' && request.method === 'PATCH') {
      const { liked } = JSON.parse(String(request.body))
      return Response.json({ liked, like_count: liked ? 3 : 2 })
    }
    if (path === '/api/journal/moments/4/comments') {
      if (request.method === 'GET') return Response.json(comments)
      const posted = { id: 1, author_name: 'Alex', created_at: item.published_at, ...JSON.parse(String(request.body)) }
      comments.push(posted)
      return Response.json(posted)
    }
    throw new Error(path)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<MemoryRouter><Routes>
    <Route path="/" element={<CurrentUserContext.Provider value={member ? {
      id: 3, name: 'Alex', email: 'alex@example.com', created_at: item.published_at,
    } : null}><MomentsPage /></CurrentUserContext.Provider>} />
    <Route path="/login" element={<div>Login required</div>} />
  </Routes></MemoryRouter>)
  return fetchMock
}

it('shows photos, filters samples, and routes guest likes to login without posting', async () => {
  const user = userEvent.setup()
  const requests = setup()
  expect(await screen.findByText('Maya')).toBeInTheDocument()
  expect(screen.getByText('Penang Hill')).toBeInTheDocument()
  expect(screen.getByAltText('Travel photo 1')).toHaveAttribute('src', item.photo_paths[0])
  await user.click(screen.getByRole('button', { name: 'Community' }))
  expect(screen.getByText('No moments here yet')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Nature' }))
  await user.click(screen.getByRole('button', { name: 'Like' }))
  expect(await screen.findByText('Login required')).toBeInTheDocument()
  expect(requests).toHaveBeenCalledTimes(1)
})

it('shows the guest sign-in link without fetching member comments', async () => {
  const user = userEvent.setup()
  const requests = setup()
  await user.click(await screen.findByText('Morning light'))
  expect(screen.getByRole('link', { name: /Sign in to like/ })).toHaveAttribute('href', '/login?next=%2Fmoments%3Fpage%3D1%26post%3D4')
  expect(requests).toHaveBeenCalledTimes(1)
})

it('updates likes and lets a member add a trimmed comment', async () => {
  const user = userEvent.setup()
  setup(true)
  await user.click(await screen.findByRole('button', { name: 'Like' }))
  expect(screen.getByRole('button', { name: 'Unlike' })).toHaveTextContent('3')
  await user.click(screen.getByRole('button', { name: 'Unlike' }))
  expect(screen.getByRole('button', { name: 'Like' })).toHaveTextContent('2')
  await user.click(screen.getByRole('button', { name: 'View comments' }))
  const dialog = within(await screen.findByRole('dialog'))
  await user.type(dialog.getByRole('textbox', { name: 'Comment' }), ' Great trip! ')
  await user.click(dialog.getByRole('button', { name: 'Post' }))
  expect(await dialog.findByText('Great trip!')).toBeInTheDocument()
  await user.click(dialog.getByRole('button', { name: 'Close' }))
  expect(screen.getByRole('button', { name: 'View comments' })).toHaveTextContent('1')
})

it('shows community posts without stale sample filters on a page with no samples', async () => {
  const user = userEvent.setup()
  setup(false, true)
  await user.click(await screen.findByRole('button', { name: 'Nature' }))
  expect(screen.getByRole('searchbox', { name: 'Search stories' })).toHaveAttribute('placeholder', 'Filter stories on this page…')
  await user.click(screen.getByRole('button', { name: 'Older' }))
  expect(await screen.findByText('Local post')).toBeInTheDocument()
  expect(screen.queryByText(/Sample stories/)).toBeNull()
  for (const name of ['City walks', 'Islands', 'Nature', 'Food']) {
    expect(screen.queryByRole('button', { name })).toBeNull()
  }
})
