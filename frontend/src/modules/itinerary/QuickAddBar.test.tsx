import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CustomPlaceRead } from '../../api/client'
import { QuickAddBar } from './QuickAddBar'
import { makeAttraction } from './testData'

const catalog = [
  makeAttraction('penang-hill', 'Penang Hill', 'natural'),
  makeAttraction('khoo-kongsi', 'Khoo Kongsi', 'historical'),
]

const customPlaces: CustomPlaceRead[] = [
  {
    id: 1,
    trip_id: 7,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
    attraction: makeAttraction('custom-1', 'Hotel Rest', 'other', {
      is_custom: true,
      custom_place_id: 1,
      visit_duration_min: 60,
    }),
  },
]

describe('QuickAddBar', () => {
  it('expands from collapsed trigger button and adds a filtered catalog or custom place', () => {
    const onExpandChange = vi.fn()
    const onAddPlace = vi.fn()
    const { rerender } = render(
      <QuickAddBar
        dayDate="2026-11-20"
        dayNumber={1}
        attractions={catalog}
        customPlaces={customPlaces}
        plannedCatalogDays={new Map([['khoo-kongsi', 2]])}
        isExpanded={false}
        onExpandChange={onExpandChange}
        onAddPlace={onAddPlace}
        onQuickCreateCustom={vi.fn()}
        onOpenCustomDetails={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Add place to Day 1/ }))
    expect(onExpandChange).toHaveBeenCalledWith(true)

    rerender(
      <QuickAddBar
        dayDate="2026-11-20"
        dayNumber={1}
        attractions={catalog}
        customPlaces={customPlaces}
        plannedCatalogDays={new Map([['khoo-kongsi', 2]])}
        isExpanded={true}
        onExpandChange={onExpandChange}
        onAddPlace={onAddPlace}
        onQuickCreateCustom={vi.fn()}
        onOpenCustomDetails={vi.fn()}
      />,
    )

    const input = screen.getByRole('combobox', { name: /Search or create a place for Day 1/ })
    fireEvent.change(input, { target: { value: 'Penang' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onAddPlace).toHaveBeenCalledWith(catalog[0], '2026-11-20')
  })

  it('creates a brand-new custom place in 1 keystroke on Enter or opens details on Shift+Enter', async () => {
    const onQuickCreateCustom = vi.fn().mockResolvedValue(undefined)
    const onOpenCustomDetails = vi.fn()
    render(
      <QuickAddBar
        dayDate="2026-11-21"
        dayNumber={2}
        attractions={catalog}
        customPlaces={[]}
        plannedCatalogDays={new Map()}
        isExpanded={true}
        onExpandChange={vi.fn()}
        onAddPlace={vi.fn()}
        onQuickCreateCustom={onQuickCreateCustom}
        onOpenCustomDetails={onOpenCustomDetails}
      />,
    )

    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'Uncle Lim Cafe' } })
    expect(screen.getByText(/Create & add/)).toBeInTheDocument()

    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(onOpenCustomDetails).toHaveBeenCalledWith('Uncle Lim Cafe', '2026-11-21')

    fireEvent.keyDown(input, { key: 'Enter' })
    await vi.waitFor(() =>
      expect(onQuickCreateCustom).toHaveBeenCalledWith('Uncle Lim Cafe', '2026-11-21'),
    )
  })
})
