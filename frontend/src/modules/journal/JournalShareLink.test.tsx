import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { JournalShareLink } from './JournalShareLink'

afterEach(() => vi.unstubAllGlobals())

it('previews a post, copies its share link and lets the owner revoke it', async () => {
  const user = userEvent.setup()
  const share = '/api/journal/shared/sample'
  let url: string | null = null
  const fetchMock = vi.fn(async (_path: string, request: RequestInit) => {
    if (request.method === 'POST') url = share
    if (request.method === 'DELETE') {
      url = null
      return new Response(null, { status: 204 })
    }
    return new Response(JSON.stringify({ url }))
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<JournalShareLink postId={7} />)

  await user.click(await screen.findByRole('button', { name: 'Create share link' }))
  await user.click(await screen.findByRole('button', { name: 'Copy share link' }))
  await expect(navigator.clipboard.readText()).resolves.toBe(new URL(share, window.location.origin).href)
  await user.click(screen.getByRole('button', { name: 'Revoke link' }))
  expect(await screen.findByText('Share link revoked.')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Open shared post' })).toBeNull()
})
