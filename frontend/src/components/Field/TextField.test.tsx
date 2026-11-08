import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { TextField } from './TextField'

function Example({ error }: { error?: string }) {
  const [value, setValue] = useState('')
  return <TextField label="Destination" hint="A city or region" value={value} onChange={setValue} error={error} />
}

describe('TextField', () => {
  it('is labelled and described by its hint', () => {
    render(<Example />)
    const input = screen.getByLabelText('Destination')
    expect(input).toHaveAccessibleDescription('A city or region')
  })

  it('updates as the user types', async () => {
    render(<Example />)
    await userEvent.type(screen.getByLabelText('Destination'), 'Penang')
    expect(screen.getByLabelText('Destination')).toHaveValue('Penang')
  })

  it('shows an error and marks the input invalid', () => {
    render(<Example error="This field is required." />)
    const input = screen.getByLabelText('Destination')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription(/This field is required./)
  })
})
