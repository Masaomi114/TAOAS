import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { JournalShareActions } from './JournalShareActions'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ url: null }))))
})
afterEach(() => vi.unstubAllGlobals())

const props = { postId: 7, text: 'Caught the sunrise.', place: 'Penang Hill', photos: ['/api/journal/photos/example'] }

it('copies the caption and provides a download for each photo', async () => {
  const user = userEvent.setup()
  render(<JournalShareActions {...props} />)
  await user.click(screen.getByText('Share', { selector: 'summary' }))
  await user.click(screen.getByRole('button', { name: 'Copy caption' }))
  expect(await screen.findByText('Caption copied.')).toHaveTextContent('Caption copied.')
  await expect(navigator.clipboard.readText()).resolves.toBe('Caught the sunrise.')
  const link = screen.getByRole('link', { name: 'Download photo 1' })
  expect(link).toHaveAttribute('href', props.photos[0])
  expect(link).toHaveAttribute('download', 'taoas-post-7-photo-1.webp')
})

it('shows the caption for manual copy when clipboard access fails', async () => {
  const user = userEvent.setup()
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Denied'))
  try {
    render(<JournalShareActions {...props} />)
    await user.click(screen.getByText('Share', { selector: 'summary' }))
    await user.click(screen.getByRole('button', { name: 'Copy caption' }))
    expect(await screen.findByLabelText('Social media caption')).toHaveValue('Caught the sunrise.')
  } finally {
    write.mockRestore()
  }
})


it('lets the user edit the saved caption before copying without regenerating', async () => {
  const user = userEvent.setup()
  render(<JournalShareActions {...props} />)
  await user.click(screen.getByText('Share', { selector: 'summary' }))
  expect(await screen.findByRole('button', { name: 'Create share link' })).toBeInTheDocument()
  const draft = screen.getByLabelText('Social media caption')
  expect(draft).toHaveValue('Caught the sunrise.')
  expect(screen.queryByRole('button', { name: 'Generate from details' })).toBeNull()
  await user.clear(draft)
  await user.type(draft, 'My edited caption')
  await user.click(screen.getByRole('button', { name: 'Copy caption' }))
  await expect(navigator.clipboard.readText()).resolves.toBe('My edited caption')
})


it('orders share actions and offers a ZIP for multiple photos', async () => {
  const user = userEvent.setup()
  render(<JournalShareActions {...props} photos={[...props.photos, '/api/journal/photos/second']} />)
  await user.click(screen.getByText('Share', { selector: 'summary' }))
  const copy = screen.getByRole('button', { name: 'Copy caption' })
  const all = screen.getByRole('link', { name: 'Download all' })
  const share = await screen.findByRole('button', { name: 'Create share link' })
  expect(all).toHaveAttribute('href', '/api/journal/entries/7/photos.zip')
  expect(copy.compareDocumentPosition(all) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(all.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})
