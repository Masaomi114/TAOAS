import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { JournalRead } from '../../api/client'
import { TripShare } from './TripShare'

afterEach(() => vi.unstubAllGlobals())

it('previews only selected posts, then creates, copies and revokes the album', async () => {
  const user = userEvent.setup()
  const date = '2026-12-12T17:30:00'
  const journal = {
    title: 'Trip', journal_id: 5,
    entries: [1, 2].map(entry_id => ({
      entry_id, public_moment: entry_id === 1, in_moments: entry_id === 1, text: 'Stop ' + entry_id, notes: 'Secret', photo_paths: [], created_at: date, updated_at: date,
    })),
  } as JournalRead
  let url: string | null = null
  let payload
  vi.stubGlobal('fetch', vi.fn(async (_path: string, request: RequestInit) => {
    if (request.method === 'POST') {
      payload = JSON.parse(String(request.body))
      url = '/api/journal/albums/test'
    }
    if (request.method === 'DELETE') {
      url = null
      return new Response(null, { status: 204 })
    }
    return new Response(JSON.stringify({ url }))
  }))
  render(<TripShare journal={journal} />)
  const click = async (name: string) => user.click(await screen.findByRole('button', { name }))
  await click('Share Entire Trip')
  expect(screen.getByRole('checkbox', { name: /Stop 1/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /Stop 2/ })).not.toBeChecked()
  await click('Select all')
  expect(screen.getByText('1 non-public post selected.')).toBeInTheDocument()
  await click('Clear all')
  expect(screen.getByRole('button', { name: 'Preview trip' })).toBeDisabled()
  await user.click(screen.getByRole('checkbox', { name: /Stop 2/ }))
  await click('Preview trip')
  expect(screen.getByText('1 non-public post selected.')).toBeInTheDocument()
  expect(screen.queryByText('Stop 1')).toBeNull()
  expect(screen.queryByText('Secret')).toBeNull()
  expect(screen.getByText('2026-12-13')).toBeInTheDocument()
  expect(payload).toBeUndefined()
  await click('Create trip link')
  expect(payload).toEqual({ posts: [{ entry_id: 2, updated_at: date }] })
  await click('Close trip sharing')
  expect(screen.getByText('Trip link active')).toBeInTheDocument()
  expect(screen.queryByLabelText('Trip link')).toBeNull()
  await click('Manage trip link')
  await click('Copy trip link')
  await expect(navigator.clipboard.readText()).resolves.toContain('/api/journal/albums/test')
  await click('Revoke trip link')
  await click('Confirm revocation')
  expect(await screen.findByText('Trip link revoked.')).toBeInTheDocument()
  expect(screen.queryByText('Trip link active')).toBeNull()
})
