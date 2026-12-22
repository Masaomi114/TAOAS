import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { DestinationPicker } from './DestinationPicker'

function optionNames() {
  return within(screen.getByRole('listbox'))
    .getAllByRole('option')
    .map((option) => option.querySelector('span span')?.textContent)
}

function setup(props: Partial<Parameters<typeof DestinationPicker>[0]> = {}) {
  const onSelect = vi.fn()
  const onClear = vi.fn()
  const onCancel = vi.fn()
  render(<DestinationPicker value={null} onSelect={onSelect} onClear={onClear} onCancel={onCancel} {...props} />)
  return { onSelect, onClear, onCancel, input: screen.getByRole('combobox', { name: 'Search Malaysian destinations' }) }
}

/** A picker that keeps its value, like a page would. */
function Controlled({ initial = null as string | null }) {
  const [value, setValue] = useState<string | null>(initial)
  return (
    <>
      <DestinationPicker value={value} onSelect={setValue} onClear={() => setValue(null)} />
      <p data-testid="value">{value ?? 'none'}</p>
    </>
  )
}

describe('DestinationPicker', () => {
  it('starts with the four quick choices and nothing chosen', () => {
    setup()
    expect(optionNames()).toEqual(['Langkawi', 'Penang', 'Kuala Lumpur', 'Ipoh'])
  })

  it('filters while typing without choosing anything', async () => {
    const { onSelect, input } = setup()
    await userEvent.type(input, 'KL')
    expect(optionNames()).toEqual(['Kuala Lumpur'])
    await userEvent.clear(input)
    await userEvent.type(input, 'Kla')
    expect(optionNames()).toEqual(['Klang'])
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('finds a destination by its alias and chooses its standard name', async () => {
    const { onSelect, input } = setup()
    await userEvent.type(input, 'Pulau Pinang')
    expect(optionNames()).toEqual(['Penang'])
    expect(screen.getByText('Also called Pulau Pinang')).toBeInTheDocument()
    await userEvent.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledWith('Penang')

    await userEvent.type(input, 'Georgetown')
    await userEvent.click(screen.getByRole('option', { name: /George Town/ }))
    expect(onSelect).toHaveBeenLastCalledWith('George Town')
  })

  it('shows an empty state for places outside Malaysia and can clear the search', async () => {
    const { onSelect, input } = setup()
    for (const text of ['Russia', 'Ukraine', 'Penang, Russia']) {
      await userEvent.clear(input)
      await userEvent.type(input, text)
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent(`No Malaysian destination matches “${text}”`)
    }
    await userEvent.keyboard('{Enter}')
    expect(onSelect).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(input).toHaveValue('')
    expect(optionNames()).toEqual(['Langkawi', 'Penang', 'Kuala Lumpur', 'Ipoh'])
  })

  it('moves the highlight with the arrow keys and chooses with Enter', async () => {
    const { onSelect, input } = setup()
    await userEvent.click(input)
    expect(input).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[0].id)
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    expect(screen.getAllByRole('option')[2]).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{ArrowUp}{Enter}')
    expect(onSelect).toHaveBeenCalledWith('Penang')
  })

  it('does not choose while an input method is composing', () => {
    const { onSelect, input } = setup()
    fireEvent.change(input, { target: { value: 'Ipoh' } })
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith('Ipoh')
  })

  it('browses the 16 states; a state opens its places with the state itself first', async () => {
    const { onSelect } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Browse all destinations' }))
    expect(screen.getAllByRole('option')).toHaveLength(16)
    await userEvent.click(screen.getByRole('option', { name: /^Perak/ }))
    expect(optionNames()).toEqual(['Perak', 'Ipoh', 'Taiping', 'Pangkor'])
    expect(screen.getByText('All of Perak')).toBeInTheDocument()
    expect(onSelect).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('option', { name: /^Taiping/ }))
    expect(onSelect).toHaveBeenCalledWith('Taiping')
  })

  it('uses Esc to clear the search, then close a state, then cancel', async () => {
    const { onCancel, input } = setup({ view: 'browse' })
    await userEvent.click(screen.getByRole('option', { name: /^Sabah/ }))
    await userEvent.type(input, 'kota')
    await userEvent.keyboard('{Escape}')
    expect(input).toHaveValue('')
    expect(optionNames()[0]).toBe('Sabah')
    await userEvent.keyboard('{Escape}')
    expect(screen.getAllByRole('option')).toHaveLength(16)
    expect(onCancel).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('keeps clearing the search apart from clearing the chosen destination', async () => {
    render(<Controlled initial="Penang" />)
    const input = screen.getByRole('combobox')
    const chosen = () => screen.queryByText('Destination')?.parentElement
    expect(chosen()).toHaveTextContent('Penang')
    await userEvent.type(input, 'Ipo')
    await userEvent.click(screen.getByRole('button', { name: 'Clear search text' }))
    expect(input).toHaveValue('')
    expect(screen.getByTestId('value')).toHaveTextContent('Penang')
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.getByTestId('value')).toHaveTextContent('none')
    expect(chosen()).toBeUndefined()
  })

  it('marks the current destination in the list and collapses after choosing', async () => {
    render(<Controlled initial="Ipoh" />)
    expect(within(screen.getByRole('option', { name: /Ipoh/ })).getByLabelText('Current destination')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('combobox'), 'lang')
    await userEvent.click(screen.getByRole('option', { name: /Langkawi/ }))
    expect(screen.getByTestId('value')).toHaveTextContent('Langkawi')
    expect(screen.getByRole('combobox')).toHaveValue('')
    expect(optionNames()).toEqual(['Langkawi', 'Penang', 'Kuala Lumpur', 'Ipoh'])
  })
})
