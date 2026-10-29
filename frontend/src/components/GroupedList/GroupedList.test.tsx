import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { GroupedList, GroupedListRow } from './GroupedList'

describe('GroupedList', () => {
  it('renders a header and rows as a list', () => {
    render(
      <GroupedList header="Details">
        <GroupedListRow title="Travellers" value="2" />
        <GroupedListRow title="Budget" subtitle="Per trip" value="MYR 1,000" />
      </GroupedList>,
    )
    expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByText('Per trip')).toBeInTheDocument()
  })

  it('makes a row with `to` a link', () => {
    render(
      <MemoryRouter>
        <GroupedList>
          <GroupedListRow title="Penang" to="/trips/1" />
        </GroupedList>
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: /Penang/ })).toHaveAttribute('href', '/trips/1')
  })
})
