import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ItemEditor } from './ItemEditor'
import { makeItem } from './testData'

const dates = ['2026-11-20', '2026-11-21']

describe('ItemEditor', () => {
  it('locks an unlocked visit', async () => {
    const onSave = vi.fn(async () => {})
    render(<ItemEditor item={makeItem()} day="2026-11-20" dates={dates} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }))
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith({ locked: true }))
  })

  it('sends only the fields that changed when moving', async () => {
    const onSave = vi.fn(async () => {})
    render(<ItemEditor item={makeItem({ locked: true })} day="2026-11-20" dates={dates} onSave={onSave} />)
    expect(screen.getByText(/Locked visits stay/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-11-21' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith({ day: '2026-11-21' }))
    await vi.waitFor(() => expect(screen.queryByLabelText('Day')).not.toBeInTheDocument())
  })

  it('shows the error from a failed save and keeps the form open', async () => {
    const onSave = vi.fn(async () => {
      throw new Error('the visit would end after midnight')
    })
    render(<ItemEditor item={makeItem()} day="2026-11-20" dates={dates} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '23:30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('after midnight')
    expect(screen.getByLabelText('Start time')).toBeInTheDocument()
  })

  it('opens the move form with the latest time after the item was moved', async () => {
    const onSave = vi.fn(async () => {})
    const { rerender } = render(<ItemEditor item={makeItem()} day="2026-11-20" dates={dates} onSave={onSave} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '11:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await vi.waitFor(() => expect(screen.queryByLabelText('Start time')).not.toBeInTheDocument())

    // The page reloads; the saved time differs from what was typed (e.g. shifted for travel).
    rerender(
      <ItemEditor
        item={makeItem({ start_time: '11:10:00', end_time: '12:10:00' })}
        day="2026-11-20"
        dates={dates}
        onSave={onSave}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(screen.getByLabelText('Start time')).toHaveValue('11:10')
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-11-21' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    // Only the day changed, so the start time is not sent again.
    await vi.waitFor(() => expect(onSave).toHaveBeenLastCalledWith({ day: '2026-11-21' }))
  })

  it('removes a visit only after confirming', async () => {
    const onRemove = vi.fn(async () => {})
    render(<ItemEditor item={makeItem()} day="2026-11-20" dates={dates} onSave={vi.fn()} onRemove={onRemove} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.getByText(/Remove Chowrasta Market from the itinerary\?/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }))
    expect(onRemove).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove visit' }))
    await vi.waitFor(() => expect(onRemove).toHaveBeenCalledTimes(1))
  })

  it('shows why a removal failed', async () => {
    const onRemove = vi.fn(async () => {
      throw new Error('This itinerary was changed in another window.')
    })
    render(<ItemEditor item={makeItem()} day="2026-11-20" dates={dates} onSave={vi.fn()} onRemove={onRemove} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove visit' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('another window')
  })

  it('has no Remove button without onRemove', () => {
    render(<ItemEditor item={makeItem()} day="2026-11-20" dates={dates} onSave={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument()
  })

  it('cancels the move form on Escape and restores focus to Move', async () => {
    render(<ItemEditor item={makeItem()} day="2026-11-20" dates={dates} onSave={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    const startInput = screen.getByLabelText('Start time')
    fireEvent.keyDown(startInput, { key: 'Escape' })
    expect(screen.queryByLabelText('Start time')).not.toBeInTheDocument()
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Move' })).toHaveFocus())
  })
})
