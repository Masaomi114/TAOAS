import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { OutlinedTextField } from './OutlinedTextField'

function Controlled(props: { type: 'email' | 'password'; error?: string; passwordToggle?: boolean }) {
  const [value, setValue] = useState('')
  return (
    <OutlinedTextField
      label={props.type === 'email' ? 'Email' : 'Password'}
      autoComplete="off"
      value={value}
      onChange={setValue}
      {...props}
    />
  )
}

describe('OutlinedTextField', () => {
  it('labels the input and keeps what is typed', async () => {
    render(<Controlled type="email" />)
    const input = screen.getByLabelText('Email')
    await userEvent.type(input, 'a@b.co')
    expect(input).toHaveValue('a@b.co')
    expect(input).toHaveAttribute('aria-invalid', 'false')
  })

  it('shows an error message linked to the input', () => {
    render(<Controlled type="email" error="Enter an email address" />)
    const input = screen.getByLabelText('Email')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('Enter an email address')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter an email address')
  })

  it('shows and hides a password with the eye button', async () => {
    render(<Controlled type="password" passwordToggle />)
    const input = screen.getByLabelText('Password')
    expect(input).toHaveAttribute('type', 'password')
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(input).toHaveAttribute('type', 'text')
    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(input).toHaveAttribute('type', 'password')
  })

  it('has no eye button unless asked for', () => {
    render(<Controlled type="password" />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
