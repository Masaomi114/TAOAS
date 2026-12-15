import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { Button, ButtonLink } from './Button'

describe('Button', () => {
  it('calls onClick', async () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Save</Button>)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('is disabled and busy while loading', async () => {
    const onClick = vi.fn()
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    await userEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('defaults to type="button" so it never submits a form by accident', () => {
    render(<Button>Cancel</Button>)
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveAttribute('type', 'button')
  })
})

describe('Button (MD3 variants)', () => {
  it.each(['filled', 'tonal', 'outlined', 'text'] as const)('renders the %s style at the single MD3 size', (variant) => {
    render(
      <Button variant={variant} size="large">
        Continue
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Continue' })
    expect(button).toHaveClass('button', variant, 'md3')
    // MD3 buttons have one size; the old size classes are not applied.
    expect(button).not.toHaveClass('large')
  })

  it('keeps the old variants and sizes working', () => {
    render(
      <Button variant="primary" size="small">
        Save
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toHaveClass('primary', 'small')
    expect(button).not.toHaveClass('md3')
  })

  it('makes an MD3 link button too', () => {
    render(
      <MemoryRouter>
        <ButtonLink variant="tonal" to="/trips/7/budget">
          Continue to budget
        </ButtonLink>
      </MemoryRouter>,
    )
    const link = screen.getByRole('link', { name: 'Continue to budget' })
    expect(link).toHaveAttribute('href', '/trips/7/budget')
    expect(link).toHaveClass('tonal', 'md3')
  })
})

describe('ButtonLink', () => {
  it('renders a link', () => {
    render(
      <MemoryRouter>
        <ButtonLink to="/trips/new">New Trip</ButtonLink>
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'New Trip' })).toHaveAttribute('href', '/trips/new')
  })
})
