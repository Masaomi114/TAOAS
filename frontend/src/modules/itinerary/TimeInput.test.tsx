import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { withSeconds } from './labels'
import { TimeInput } from './TimeInput'

describe('TimeInput', () => {
  it('shows HH:MM and reports HH:MM:SS', () => {
    const onChange = vi.fn()
    render(<TimeInput label="Start" value="09:00:00" onChange={onChange} />)
    const input = screen.getByLabelText('Start')
    expect(input).toHaveValue('09:00')
    fireEvent.change(input, { target: { value: '10:30' } })
    expect(onChange).toHaveBeenCalledWith('10:30:00')
  })

  it('keeps values that already have seconds', () => {
    expect(withSeconds('08:15:00')).toBe('08:15:00')
    expect(withSeconds('08:15')).toBe('08:15:00')
  })
})
