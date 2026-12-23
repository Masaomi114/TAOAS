import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AnalysisStatus } from './AnalysisStatus'

afterEach(() => { vi.useRealTimers() })

it('replaces the initial status after ten seconds and starts fresh on retry', () => {
  vi.useFakeTimers()
  const request = render(<AnalysisStatus initial="Checking trip goals…" />)
  act(() => vi.advanceTimersByTime(9999))
  expect(screen.getByRole('status')).toHaveTextContent('Checking trip goals…')
  act(() => vi.advanceTimersByTime(1))
  expect(screen.getByRole('status')).toHaveTextContent('Still analyzing your trip. Thanks for your patience.')
  request.unmount()
  const retry = render(<AnalysisStatus />)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  retry.unmount()
  expect(vi.getTimerCount()).toBe(0)
})
