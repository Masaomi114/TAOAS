import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { NumberField } from './NumberField'

function Example() {
  const [value, setValue] = useState('1')
  return <NumberField label="Travellers" value={value} onChange={setValue} min={1} />
}

describe('NumberField', () => {
  it('keeps the typed text so the field can be cleared', async () => {
    render(<Example />)
    const input = screen.getByLabelText('Travellers')
    await userEvent.clear(input)
    expect(input).toHaveValue(null)
    await userEvent.type(input, '3')
    expect(input).toHaveValue(3)
  })
})
