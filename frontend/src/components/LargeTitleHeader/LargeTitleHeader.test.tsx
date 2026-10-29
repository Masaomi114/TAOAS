import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { LargeTitleHeader } from './LargeTitleHeader'

describe('LargeTitleHeader', () => {
  it('renders the title as the page heading and sets the document title', () => {
    render(
      <MemoryRouter>
        <LargeTitleHeader title="My Trips" subtitle="2 trips" back={{ to: '/', label: 'Home' }} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'My Trips' })).toBeInTheDocument()
    expect(screen.getByText('2 trips')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/')
    expect(document.title).toBe('My Trips · TAOAS')
  })
})
