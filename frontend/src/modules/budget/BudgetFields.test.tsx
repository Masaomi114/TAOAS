import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { BudgetDateField, BudgetNumberField } from './BudgetFields'

function Fields() {
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState('2026-12-01')
  return <><BudgetNumberField label="Amount" value={amount} onChange={setAmount} allowDecimals error="Check amount" />
    <BudgetDateField label="Date" value={date} onChange={setDate} /></>
}

describe('budget fields', () => {
  it('labels numeric and date inputs and associates errors', async () => {
    const user = userEvent.setup()
    render(<Fields />)
    const amount = screen.getByLabelText('Amount')
    expect(amount).toHaveAccessibleDescription('Check amount')
    await user.type(amount, '0')
    expect(amount).toHaveValue(0)
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-01')
  })
})
