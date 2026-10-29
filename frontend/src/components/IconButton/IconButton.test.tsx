import { render, screen } from '@testing-library/react'
import { Ellipsis } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { IconButton } from './IconButton'

describe('IconButton', () => {
  it('uses the label as its accessible name', () => {
    render(<IconButton icon={Ellipsis} label="More options" />)
    expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
  })
})
