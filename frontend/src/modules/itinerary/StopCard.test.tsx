import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StopCard } from './StopCard'
import { makeAttraction, makeItem } from './testData'

describe('StopCard', () => {
  it('renders custom badge, traveller note, and 1-click micro-controls when selected', () => {
    const onNudgeTime = vi.fn()
    const onAdjustDuration = vi.fn()
    const onToggleLock = vi.fn()
    const onChangePriority = vi.fn()
    const onEditCustomPlace = vi.fn()
    const onRemove = vi.fn()

    const customStop = makeItem({
      item_id: 42,
      priority: 'medium',
      locked: false,
      attraction: makeAttraction('custom-2', 'Tek Sen Restaurant', 'market', {
        is_custom: true,
        custom_place_id: 2,
        visit_duration_min: 60,
        notes: 'Book 6pm table ahead',
      }),
    })

    render(
      <StopCard
        item={customStop}
        dayDate="2026-11-20"
        isSelected={true}
        hasConflict={false}
        canEdit={true}
        onSelect={vi.fn()}
        onNudgeTime={onNudgeTime}
        onAdjustDuration={onAdjustDuration}
        onToggleLock={onToggleLock}
        onChangePriority={onChangePriority}
        onEditCustomPlace={onEditCustomPlace}
        onRemove={onRemove}
      />,
    )

    expect(screen.getByText('Custom')).toBeInTheDocument()
    expect(screen.getByText('Book 6pm table ahead')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Start Tek Sen Restaurant 15 minutes later/ }))
    expect(onNudgeTime).toHaveBeenCalledWith(15)

    fireEvent.click(screen.getByRole('button', { name: '90m' }))
    expect(onAdjustDuration).toHaveBeenCalledWith(90)

    fireEvent.click(screen.getByRole('button', { name: 'High' }))
    expect(onChangePriority).toHaveBeenCalledWith('high')

    fireEvent.click(screen.getByRole('button', { name: 'Lock' }))
    expect(onToggleLock).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Edit place' }))
    expect(onEditCustomPlace).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })
})
