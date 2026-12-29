import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ItineraryBoard } from './ItineraryBoard'
import { makeAttraction, makeItem } from './testData'

describe('ItineraryBoard', () => {
  it('renders parallel day columns and dispatches drag-and-drop onto another day slot', () => {
    const onDropStopAt = vi.fn()
    const visibleDays = [
      {
        dayNumber: 1,
        day: {
          date: '2026-11-20',
          items: [
            makeItem({
              item_id: 101,
              attraction: makeAttraction('khoo-kongsi', 'Khoo Kongsi', 'historical'),
            }),
          ],
        },
      },
      {
        dayNumber: 2,
        day: { date: '2026-11-21', items: [] },
      },
    ]

    const { container } = render(
      <ItineraryBoard
        visibleDays={visibleDays}
        selectedItemId={101}
        activeDayDate="2026-11-20"
        conflictItemIds={new Set()}
        canEdit={true}
        draggingItemId={101}
        expandedQuickAddDay={null}
        attractions={[]}
        customPlaces={[]}
        plannedCatalogDays={new Map()}
        onSelectStop={vi.fn()}
        onFocusDay={vi.fn()}
        onExpandQuickAdd={vi.fn()}
        onDragStartStop={vi.fn()}
        onDragEndStop={vi.fn()}
        onDropStopAt={onDropStopAt}
        onNudgeTime={vi.fn()}
        onSetStartTime={vi.fn()}
        onAdjustDuration={vi.fn()}
        onToggleLock={vi.fn()}
        onChangePriority={vi.fn()}
        onEditCustomPlace={vi.fn()}
        onInspectDetails={vi.fn()}
        onRemoveStop={vi.fn()}
        onAddPlaceToDay={vi.fn()}
        onQuickCreateCustom={vi.fn()}
        onOpenCustomDetails={vi.fn()}
        onJumpToPlanned={vi.fn()}
      />,
    )

    expect(screen.getByText('Khoo Kongsi')).toBeInTheDocument()
    const day2Drop = container.querySelector('[data-drop-day="2026-11-21"][data-drop-index="0"]')!
    fireEvent.drop(day2Drop)
    expect(onDropStopAt).toHaveBeenCalledWith(101, '2026-11-21', 0)
  })
})
