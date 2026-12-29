import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ItineraryDay } from '../../api/client'
import { ItineraryDayStrip } from './ItineraryDayStrip'
import { makeItem } from './testData'

const fiveDays: ItineraryDay[] = [
  { date: '2026-11-20', items: [makeItem({ item_id: 1 })] },
  { date: '2026-11-21', items: [] },
  { date: '2026-11-22', items: [] },
  { date: '2026-11-23', items: [] },
  { date: '2026-11-24', items: [] },
]

describe('ItineraryDayStrip', () => {
  it('navigates between day groups and accepts drops directly onto off-window day pills', () => {
    const onSelectDay = vi.fn()
    const onPageChange = vi.fn()
    const onDropOnDayPill = vi.fn()

    render(
      <ItineraryDayStrip
        days={fiveDays}
        conflictDays={new Set(['2026-11-20'])}
        pageStart={0}
        daysPerPage={3}
        activeDayDate="2026-11-20"
        draggingItemId={1}
        canEdit={true}
        onSelectDay={onSelectDay}
        onPageChange={onPageChange}
        onDropOnDayPill={onDropOnDayPill}
      />,
    )

    expect(screen.getByText('Day 1–3 of 5')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show next days' }))
    expect(onPageChange).toHaveBeenCalledWith(2)

    const day5Pill = screen.getByRole('button', { name: /Day 5/ })
    fireEvent.drop(day5Pill)
    expect(onDropOnDayPill).toHaveBeenCalledWith(1, '2026-11-24')
  })
})
