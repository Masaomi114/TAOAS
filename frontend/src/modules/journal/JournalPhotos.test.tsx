import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import { PhotoPicker, PostPhotos } from './JournalPhotos'

it('reorders the preview, uses the first photo as cover, and removes the chosen photo', async () => {
  function Composer() {
    const [photos, setPhotos] = useState<string[]>([])
    const [busy, setBusy] = useState(false)
    return <PhotoPicker photos={photos} onChange={setPhotos} disabled={busy} onBusy={setBusy} />
  }
  render(<Composer />)
  const user = userEvent.setup()
  await user.upload(screen.getByLabelText('Choose photos'), [
    new File(['first'], 'first.png', { type: 'image/png' }),
    new File(['second'], 'second.webp', { type: 'image/webp' }),
  ])
  const second = await screen.findByAltText('Preview 2')
  const secondSource = second.getAttribute('src')
  expect(screen.getByRole('button', { name: 'Move photo 1 left' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Move photo 2 left' }))
  expect(screen.getByAltText('Preview 1')).toHaveAttribute('src', secondSource)
  expect(screen.getByText('Cover').closest('figure')).toContainElement(screen.getByAltText('Preview 1'))
  expect(screen.getByRole('button', { name: 'Move photo 2 right' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Remove photo 2' }))
  expect(screen.queryByAltText('Preview 2')).toBeNull()
  expect(screen.getByAltText('Preview 1')).toHaveAttribute('src', secondSource)
})

it('opens the chosen saved photo in the viewer', async () => {
  const first = '/api/journal/photos/00000000000000000000000000000001'
  const second = '/api/journal/photos/00000000000000000000000000000002'
  render(<PostPhotos photos={[first, second]} />)
  const dialog = screen.getByLabelText('Travel photo') as HTMLDialogElement
  dialog.showModal = vi.fn(() => dialog.setAttribute('open', ''))
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'View photo 2' }))
  expect(dialog.showModal).toHaveBeenCalledOnce()
  expect(screen.getByAltText('Full-size travel photo')).toHaveAttribute('src', second)
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Previous' }))
  expect(screen.getByAltText('Full-size travel photo')).toHaveAttribute('src', first)
  expect(screen.getByText('1 / 2')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByAltText('Full-size travel photo')).toHaveAttribute('src', second)
})
