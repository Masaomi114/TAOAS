import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Card } from './Card'

describe('Card', () => {
  it('shows its title and content', () => {
    render(<Card title="Score">82%</Card>)
    expect(screen.getByRole('heading', { name: 'Score' })).toBeInTheDocument()
    expect(screen.getByText('82%')).toBeInTheDocument()
  })
})
