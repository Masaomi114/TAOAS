import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SegmentedControl } from './SegmentedControl'

const options = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
  { value: 'c', label: 'Gamma' },
]

/** A small wrapper that keeps the selected value in state, like a real page. */
function Example({ onChange = () => {} }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState('a')
  return (
    <SegmentedControl
      ariaLabel="Example"
      options={options}
      value={value}
      onChange={(next) => {
        setValue(next)
        onChange(next)
      }}
    />
  )
}

describe('SegmentedControl', () => {
  it('is a labelled radio group with the selected option checked', () => {
    render(<Example />)
    expect(screen.getByRole('radiogroup', { name: 'Example' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Alpha' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveAttribute('aria-checked', 'false')
  })

  it('keeps only the selected segment in the tab order', () => {
    render(<Example />)
    expect(screen.getByRole('radio', { name: 'Alpha' })).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveAttribute('tabindex', '-1')
  })

  it('selects an option on click', async () => {
    const onChange = vi.fn()
    render(<Example onChange={onChange} />)
    await userEvent.click(screen.getByRole('radio', { name: 'Gamma' }))
    expect(onChange).toHaveBeenCalledWith('c')
    expect(screen.getByRole('radio', { name: 'Gamma' })).toHaveAttribute('aria-checked', 'true')
  })

  it('moves the selection and focus with the arrow keys, wrapping around', async () => {
    render(<Example />)
    await userEvent.tab()
    expect(screen.getByRole('radio', { name: 'Alpha' })).toHaveFocus()

    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: 'Beta' })).toHaveFocus()

    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(screen.getByRole('radio', { name: 'Gamma' })).toHaveAttribute('aria-checked', 'true')
  })

  it('supports Home and End', async () => {
    render(<Example />)
    await userEvent.tab()
    await userEvent.keyboard('{End}')
    expect(screen.getByRole('radio', { name: 'Gamma' })).toHaveAttribute('aria-checked', 'true')
    await userEvent.keyboard('{Home}')
    expect(screen.getByRole('radio', { name: 'Alpha' })).toHaveAttribute('aria-checked', 'true')
  })

  it('shows disabled options that cannot be chosen by click or keyboard', async () => {
    const onChange = vi.fn()
    render(
      <SegmentedControl
        ariaLabel="Provider"
        options={[
          { value: 'a', label: 'Alpha' },
          { value: 'b', label: 'Beta', disabled: true, description: 'Coming soon' },
          { value: 'c', label: 'Gamma' },
        ]}
        value="a"
        onChange={onChange}
      />,
    )
    const beta = screen.getByRole('radio', { name: 'Beta, Coming soon' })
    expect(beta).toBeDisabled()
    expect(beta).toHaveAttribute('title', 'Coming soon')

    await userEvent.click(beta)
    expect(onChange).not.toHaveBeenCalled()

    // The arrow key skips the disabled option.
    await userEvent.tab()
    await userEvent.keyboard('{ArrowRight}')
    expect(onChange).toHaveBeenCalledWith('c')
  })
})
