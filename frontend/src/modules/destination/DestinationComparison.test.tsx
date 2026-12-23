import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { apiPost, type Schemas } from '../../api/client'
import { DestinationComparison } from './DestinationComparison'

vi.mock('../../api/client', () => ({ apiPost: vi.fn() }))

const analysis: Schemas['DestinationConsultResponse'] = {
  reply: 'Done', goal_status: 'confirmed', analysis_status: 'complete', overall_score: 85,
  trip_info: { origin: 'China', destination: 'Penang', start_date: '2027-02-01', end_date: '2027-02-03' },
  goal_analyses: [{ goal: 'Beach', status: 'scored', score: 85, explanation: 'Beach access',
    natural_score: 90, cultural_score: 70, factor_weights: { natural: 0.75, cultural: 0.25 } }],
  factor_analyses: [],
}
const result = {
  original_score: 85, original_score_status: 'available', ranked: [], compared_count: 7,
  skipped_count: 0, source: 'DeepSeek', is_estimate: true, retrieved_at: '2026-12-01T00:00:00Z',
}
const compare = () => fireEvent.click(screen.getByRole('button', { name: 'Compare destinations' }))
beforeEach(() => vi.resetAllMocks())

it('offers a comparison for a poor fit without starting a search', () => {
  const low = { ...analysis, overall_score: 49, goal_analyses: [{ ...analysis.goal_analyses![0], score: 10 }] }
  render(<DestinationComparison analysis={low} language="en" />)
  expect(screen.getByText('Keep your goals and compare other destinations?')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Keep current plan' }))
  expect(screen.queryByText('Keep your goals and compare other destinations?')).toBeNull()
  expect(apiPost).not.toHaveBeenCalled()
})

it('does not request or rank anything when the original plan is kept', () => {
  render(<DestinationComparison analysis={analysis} language="en" />)
  fireEvent.click(screen.getByRole('button', { name: 'Keep current plan' }))
  expect(apiPost).not.toHaveBeenCalled()
  expect(screen.queryByRole('list')).toBeNull()
})

it('compares high scores on demand with the original inputs and shows ranked gains', async () => {
  vi.mocked(apiPost).mockResolvedValue({ ...result, ranked: [
    { destination: 'Langkawi', score: 95, factors: [], goals: [{ goal: 'Beach', score: 95, explanation: 'Long sandy beaches' }] },
    { destination: 'Kuching', score: 90, factors: [], goals: [{ goal: 'Beach', score: 90, explanation: 'Nearby coves' }] },
  ] })
  render(<DestinationComparison analysis={analysis} language="en" />)
  compare()
  expect(await screen.findByText('Long sandy beaches')).toBeInTheDocument()
  expect(screen.queryByText('Choose Langkawi')).toBeNull()
  expect(apiPost).toHaveBeenCalledExactlyOnceWith('/api/destination/consult/compare', {
    trip_info: analysis.trip_info, goal_analyses: analysis.goal_analyses, factor_analyses: [],
    allow_destination_changes: true, language: 'en',
  })
  const rows = screen.getAllByRole('listitem')
  expect(rows[0]).toHaveTextContent('1. Langkawi95 (+10.00)')
  expect(rows[1]).toHaveTextContent('2. Kuching90 (+5.00)')
  expect(screen.getByText('Estimated')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Keep current plan' }))
  expect(screen.queryByRole('list')).toBeNull()
  expect(apiPost).toHaveBeenCalledTimes(1)
})

it('distinguishes a failed search from no better result and allows retry', async () => {
  vi.mocked(apiPost).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(result)
  render(<DestinationComparison analysis={analysis} language="en" />)
  compare()
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: 'Retry comparison' }))
  expect(await screen.findByText('No better alternative found.')).toBeInTheDocument()
})

it('does not claim the original won if coverage was missing', async () => {
  vi.mocked(apiPost).mockResolvedValue({ ...result, compared_count: 0, skipped_count: 7 })
  render(<DestinationComparison analysis={analysis} language="en" />)
  compare()
  expect(await screen.findByText('Insufficient data to compare destinations.')).toBeInTheDocument()
  expect(screen.queryByText('No better alternative found.')).toBeNull()
})
