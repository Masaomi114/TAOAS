import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { MomentsPage } from './MomentsPage'

afterEach(() => vi.unstubAllGlobals())

it('shows a member post and updates only confirmed likes', async () => {
  const user = userEvent.setup()
  const item = {
    entry_id: 4, author_name: 'Maya', place_name: 'Penang Hill', text: 'Morning light',
    photo_paths: ['/api/journal/moments/4/photos/example'], published_at: '2026-12-20T13:00:00Z',
    liked: false, like_count: 2,
  }
  const fetchMock = vi.fn(async (path: string, request: RequestInit) => {
    if (path === '/api/journal/moments?page=1') return Response.json({ items: [item], has_more: false })
    if (path === '/api/journal/moments/4/like' && request.method === 'PATCH') {
      const { liked } = JSON.parse(String(request.body))
      return Response.json({ liked, like_count: liked ? 3 : 2 })
    }
    throw new Error(path)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<MemoryRouter><MomentsPage /></MemoryRouter>)
  expect(await screen.findByText('Maya')).toBeInTheDocument()
  expect(screen.getByText('Penang Hill')).toBeInTheDocument()
  expect(screen.getByText('Morning light')).toBeInTheDocument()
  expect(screen.getByAltText('Travel photo 1')).toHaveAttribute('src', item.photo_paths[0])
  await user.click(screen.getByRole('button', { name: 'Like' }))
  expect(await screen.findByText('3 likes')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Unlike' }))
  expect(await screen.findByText('2 likes')).toBeInTheDocument()
})

it('offers a path to trips when the feed is empty', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ items: [], has_more: false }))
  render(<MemoryRouter><MomentsPage /></MemoryRouter>)
  expect(await screen.findByText('No moments here yet')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'My trips' })).toHaveAttribute('href', '/trips')
})
