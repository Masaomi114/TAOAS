import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TextArea } from './TextArea'

describe('TextArea', () => {
  it('renders a labelled multi-line input', () => {
    render(<TextArea label="Request" value="Quiet beaches" onChange={() => {}} />)
    const textarea = screen.getByLabelText('Request')
    expect(textarea.tagName).toBe('TEXTAREA')
    expect(textarea).toHaveValue('Quiet beaches')
  })
})
