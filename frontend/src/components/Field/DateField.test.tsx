import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DateField } from './DateField'

describe('DateField', () => {
  it('renders a labelled date input with an ISO value', () => {
    render(<DateField label="Start date" value="2026-11-01" onChange={() => {}} error="Too early" />)
    const input = screen.getByLabelText('Start date')
    expect(input).toHaveAttribute('type', 'text')
    expect(input).toHaveValue('01/11/2026')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Choose a date')).toHaveAttribute('type', 'date')
    expect(screen.getByLabelText('Choose a date')).toHaveValue('2026-11-01')
  })

  it('formats the date in Chinese year-month-day order when requested', () => {
    render(<DateField label="开始日期" value="2026-11-01" language="zh" onChange={() => {}} />)
    expect(screen.getByLabelText('开始日期')).toHaveValue('2026/11/01')
    expect(screen.getByLabelText('选择日期')).toHaveAttribute('lang', 'zh-CN')
  })
})
