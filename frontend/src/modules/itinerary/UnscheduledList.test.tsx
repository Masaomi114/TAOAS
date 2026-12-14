import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeAttraction, makeUnscheduled } from './testData'
import { UnscheduledList } from './UnscheduledList'

describe('UnscheduledList', () => {
  it('lists each left-out attraction with its priority and reason', () => {
    render(
      <UnscheduledList
        entries={[
          makeUnscheduled(),
          makeUnscheduled({
            attraction: makeAttraction('entopia', 'Entopia', 'wildlife'),
            priority: 'medium',
            message: 'Entopia did not fit.',
          }),
        ]}
      />,
    )

    expect(screen.getByText('2 attractions not scheduled')).toBeInTheDocument()
    expect(screen.getByText('Penang Bird Park')).toBeInTheDocument()
    expect(screen.getByText('Low priority')).toBeInTheDocument()
    expect(screen.getByText('Entopia did not fit.')).toBeInTheDocument()
    expect(screen.getByText('Medium priority')).toBeInTheDocument()
  })

  it('shows nothing when every attraction fitted', () => {
    const { container } = render(<UnscheduledList entries={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
