import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Badge } from './Badge'

describe('Badge', () => {
  it('shows its text and reads the title to screen readers', () => {
    render(<Badge title="Visible to people you share with">Shared</Badge>)
    expect(screen.getByText('Shared')).toBeInTheDocument()
    expect(screen.getByText(/Visible to people you share with/)).toHaveClass('visually-hidden')
  })
})
