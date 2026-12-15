import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DestinationChatPage as DestinationPage } from './DestinationChatPage'

const { getMock, postMock, useApiMock } = vi.hoisted(() => ({
  getMock: vi.fn(), postMock: vi.fn(), useApiMock: vi.fn(),
}))
vi.mock('../../api/client', () => ({
  apiGet: getMock,
  apiPost: (path: string, payload: { texts?: string[] }) => path === '/api/destination/translate'
    ? Promise.resolve({ translations: payload.texts ?? [] })
    : postMock(path, payload),
}))
vi.mock('../../api/useApi', () => ({ useApi: useApiMock }))

function enterStartDate(value: string) {
  const input = screen.getByLabelText(/Start date/)
  const displayedValue = input.getAttribute('type') === 'date'
    ? value
    : `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`
  fireEvent.change(input, { target: { value: displayedValue } })
}

const catalog = { algorithm_version: 'weighted-v1', factors: [
  { name: 'natural_attractions', category: 'natural', description: 'Nature', default_weight: 0.25, supported: false },
  { name: 'cultural_sites', category: 'cultural', description: 'Culture', default_weight: 0.25, supported: false },
  { name: 'weather', category: 'weather', description: 'Weather', default_weight: 0.25, supported: false },
  { name: 'safety_news', category: 'news', description: 'Safety', default_weight: 0.25, supported: false },
] }
describe('DestinationPage chat prototype', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getMock.mockResolvedValue(catalog)
    postMock.mockResolvedValue({ reply: 'Try Penang in December.', trip_info: { origin: 'Singapore, Singapore', destination: 'Penang' } })
    useApiMock.mockReturnValue({ data: catalog, error: null, isLoading: false, reload: vi.fn() })
  })

  it('calls the consultation API and offers an explicit Module 2 handoff', async () => {
    postMock.mockResolvedValueOnce({ reply: 'Try Penang in December.', goal_status: 'confirmed', goals: ['visit cherry blossoms'], analysis_status: 'complete', overall_score: 80, goal_analyses: [{ goal: 'visit cherry blossoms', status: 'scored', natural_score: 80, cultural_score: 80, factor_weights: { natural: 0.5, cultural: 0.5 }, score: 80, explanation: 'Seasonal fit.' }], factor_analyses: [], trip_info: { origin: 'Singapore, Singapore', destination: 'Penang' } })
    render(<MemoryRouter initialEntries={['/destination']}><Routes><Route path='/destination' element={<DestinationPage />} /><Route path='/trips/new' element={<p>Module 2 new trip form</p>} /></Routes></MemoryRouter>)
    expect(screen.getByRole('button', { name: 'Ask a question' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'When is cherry blossom season?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('region', { name: 'Recommendation analysis' })).toBeInTheDocument()
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/api/destination/consult', expect.objectContaining({ messages: [{ role: 'user', content: 'When is cherry blossom season?' }], selected_factors: ['weather', 'safety_news'], language: 'en', mode: 'conversation' })))
    expect(screen.getAllByText('Reasonable').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Continue to trip details' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Continue to trip details' }))
    expect(await screen.findByText('Module 2 new trip form')).toBeInTheDocument()
  })

  it('shows parsed goals for confirmation and sends confirmation as a new chat turn', async () => {
    postMock
      .mockResolvedValueOnce({ reply: 'Premature suitability analysis must be hidden.', goal_status: 'ready_for_confirmation', goals: ['吃榴莲', '体验海岛跳岛'], trip_info: { origin: 'Singapore, Singapore', destination: 'Langkawi' } })
      .mockResolvedValueOnce({ reply: 'Goal 1: Durian availability may be limited. Goal 2: Island hopping suits the destination.', goal_status: 'confirmed', goals: ['吃榴莲', '体验海岛跳岛'], analysis_status: 'complete', overall_score: 62.67, goal_analyses: [{ goal: '吃榴莲', status: 'scored', natural_score: 40, cultural_score: 50, factor_weights: { natural: 0.9, cultural: 0.1 }, score: 41, explanation: '供给有限。' }, { goal: '体验海岛跳岛', status: 'scored', natural_score: 90, cultural_score: 60, factor_weights: { natural: 0.9, cultural: 0.1 }, score: 87, explanation: '地点地貌适合。' }], factor_analyses: [{ name: 'weather', status: 'available', score: 60, explanation: '全程天气概况。' }, { name: 'safety_news', status: 'unavailable', score: null, explanation: '无实时数据。' }], trip_info: { origin: 'Singapore, Singapore', destination: 'Langkawi' } })
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '我想吃榴莲，也想体验海岛跳岛。' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/Goal 1: 吃榴莲/)).toBeInTheDocument()
    expect(screen.getByText(/Goal 2: 体验海岛跳岛/)).toBeInTheDocument()
    expect(screen.queryByText(/Premature suitability analysis/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Modify goals' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm goals' }))
    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(2))
    const messages = postMock.mock.calls[1][1].messages
    expect(messages).toHaveLength(3)
    expect(messages[2].content).toBe('I confirm these goals.')
    expect(messages[1].content).toContain('吃榴莲; 体验海岛跳岛')
    expect(messages[1].content).not.toContain('Premature suitability analysis')
    expect(await screen.findByRole('region', { name: 'Recommendation analysis' })).toBeInTheDocument()
    expect(screen.queryByText(/Durian availability may be limited/)).not.toBeInTheDocument()
    expect(screen.getByText('Reasonable')).toBeInTheDocument()
    fireEvent.click(screen.getAllByText('Analysis')[0])
    expect(screen.getByText('供给有限。')).toBeInTheDocument()
    expect(screen.getAllByText(/Goal 1: 吃榴莲/)).toHaveLength(2)
  })

  it('lets the user revise the original natural-language goals without replacing chat history', async () => {
    postMock
      .mockResolvedValueOnce({ reply: 'Please confirm or revise the goals.', goal_status: 'ready_for_confirmation', goals: ['吃榴莲'], trip_info: {} })
      .mockResolvedValueOnce({ reply: 'Please confirm or revise the updated goals.', goal_status: 'ready_for_confirmation', goals: ['体验文化活动'], trip_info: {} })
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '我想吃榴莲。' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await screen.findByText(/Goal 1: 吃榴莲/)

    fireEvent.click(screen.getByRole('button', { name: 'Modify goals' }))
    const goalEditor = await screen.findByLabelText('Goals')
    expect(goalEditor).toHaveValue('我想吃榴莲。')
    fireEvent.change(goalEditor, { target: { value: '我想体验当地文化活动。' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm changes' }))

    await screen.findByText(/Goal 1: 体验文化活动/)
    const revisedConversation = postMock.mock.calls[1][1].messages
    expect(revisedConversation).toHaveLength(3)
    expect(revisedConversation[0].content).toBe('我想吃榴莲。')
    expect(revisedConversation[2].content).toBe('我想体验当地文化活动。')
  })

  it('lets the user keep an unanalyzable goal without counting it in the final score', async () => {
    postMock
      .mockResolvedValueOnce({ reply: '一个目标无法分析。', goal_status: 'confirmed', goals: ['跳岛游', '私人安排'], analysis_status: 'needs_goal_disposition', goal_analyses: [
        { goal: '跳岛游', status: 'scored', natural_score: 90, cultural_score: 80, factor_weights: { natural: 0.9, cultural: 0.1 }, score: null, explanation: '可评估。' },
        { goal: '私人安排', status: 'unanalyzable', natural_score: null, cultural_score: null, factor_weights: null, score: null, explanation: '目标含义不明确。' },
      ], factor_analyses: [], trip_info: {} })
      .mockResolvedValueOnce({ reply: '已保留未评分目标，并完成其他项目的分析。', goal_status: 'confirmed', goals: ['跳岛游', '私人安排'], analysis_status: 'complete', overall_score: 89, goal_analyses: [
        { goal: '跳岛游', status: 'scored', natural_score: 90, cultural_score: 80, factor_weights: { natural: 0.9, cultural: 0.1 }, score: 89, explanation: '可评估。' },
        { goal: '私人安排', status: 'unanalyzable_kept', natural_score: null, cultural_score: null, factor_weights: null, score: null, explanation: '目标含义不明确。' },
      ], factor_analyses: [], trip_info: {} })
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '我确认以上目标。' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/私人安排/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Keep without scoring' }))

    expect((await screen.findAllByText('Very reasonable')).length).toBeGreaterThan(0)
    expect(screen.getByText(/Unanalyzable \(not scored\)/)).toBeInTheDocument()
  })

  it('offers a low-score choice and recalculates after removing low-scoring goals', async () => {
    postMock
      .mockResolvedValueOnce({ reply: '建议复核目标。', goal_status: 'confirmed', goals: ['吃榴莲', '跳岛游'], analysis_status: 'complete', overall_score: 50, goal_analyses: [
        { goal: '吃榴莲', status: 'scored', natural_score: 50, cultural_score: 40, factor_weights: { natural: 0.9, cultural: 0.1 }, score: 49, explanation: '供应偏少。' },
        { goal: '跳岛游', status: 'scored', natural_score: 71, cultural_score: 71, factor_weights: { natural: 0.9, cultural: 0.1 }, score: 71, explanation: '条件较好。' },
      ], factor_analyses: [{ name: 'weather', status: 'available', score: 30, explanation: '全程天气影响。' }], trip_info: {} })
      .mockResolvedValueOnce({ goals: ['跳岛游'], goal_analyses: [
        { goal: '跳岛游', status: 'scored', natural_score: 71, cultural_score: 71, factor_weights: { natural: 0.9, cultural: 0.1 }, score: 71, explanation: '条件较好。' },
      ], factor_analyses: [{ name: 'weather', status: 'available', score: 30, explanation: '全程天气影响。' }], excluded_goals: ['吃榴莲'], overall_score: 50.5 })
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '我想吃榴莲并体验跳岛。' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect((await screen.findAllByText('Unreasonable')).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Remove and recalculate' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove and recalculate' }))

    expect(await screen.findByText('Reasonable')).toBeInTheDocument()
    await waitFor(() => expect(postMock).toHaveBeenLastCalledWith('/api/destination/consult/recalculate', {
      goal_analyses: expect.arrayContaining([expect.objectContaining({ goal: '吃榴莲', score: 49 })]),
      factor_analyses: [expect.objectContaining({ name: 'weather', score: 30 })],
      excluded_goals: ['吃榴莲'],
    }))
  })

  it('offers a keep and optimize action for a low-scoring goal', async () => {
    postMock.mockResolvedValueOnce({ reply: '建议复核目标。', goal_status: 'confirmed', goals: ['吃榴莲'], analysis_status: 'complete', overall_score: 49, goal_analyses: [
      { goal: '吃榴莲', status: 'scored', natural_score: 50, cultural_score: 40, factor_weights: { natural: 0.9, cultural: 0.1 }, score: 49, explanation: '供应偏少。' },
    ], factor_analyses: [], trip_info: {} })
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '我想吃榴莲。' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect((await screen.findAllByText('Unreasonable')).length).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: 'Keep and optimize' }))

    expect(await screen.findByText(/I will focus on/)).toBeInTheDocument()
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the fixed goal factors and lets the user toggle standalone checks', async () => {
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.click(screen.getByRole('button', { name: 'Plan a trip' }))
    const weather = screen.getByRole('checkbox', { name: 'Weather' })
    const currentAffairs = screen.getByRole('checkbox', { name: 'Safety and current affairs' })
    expect(screen.getByText(/Always included/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Natural factors \/ 自然因素/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Cultural factors \/ 人文因素/ })).not.toBeInTheDocument()
    expect(weather).toBeChecked()
    fireEvent.click(weather)
    fireEvent.click(currentAffairs)
    expect(weather).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
    expect(postMock).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(/Nationality country/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure city/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Destination country or region/), { target: { value: 'Malaysia' } })
    fireEvent.change(screen.getByLabelText(/City or popular destination/), { target: { value: 'Penang' } })
    enterStartDate('2026-12-10')
    fireEvent.change(screen.getByLabelText(/Trip duration/), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/Goals and preferences/), { target: { value: 'Food' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/api/destination/consult', expect.objectContaining({ selected_factors: [], language: 'en', mode: 'planning' })))
    expect(postMock).not.toHaveBeenCalledWith('/api/trips', expect.anything())
  })

  it('shows submitted details as an editable table and sends a concise seasonal-analysis request', async () => {
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.click(screen.getByRole('button', { name: 'Plan a trip' }))
    fireEvent.change(screen.getByLabelText(/Nationality country/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure country or region/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure city/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Destination country or region/), { target: { value: 'Malaysia' } })
    fireEvent.change(screen.getByLabelText(/City or popular destination/), { target: { value: 'Penang' } })
    enterStartDate('2026-12-10')
    fireEvent.change(screen.getByLabelText(/Trip duration/), { target: { value: '3' } })
    expect(screen.getByText(/Calculated end date.*2026-12-12/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Goals and preferences/), { target: { value: 'Nature and food' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/api/destination/consult', expect.objectContaining({
      messages: [{ role: 'user', content: expect.stringContaining('Start date / 开始日期: 2026-12-10\nTrip duration / 行程持续天数: 3 days; calculated end date / 自动计算结束日期: 2026-12-12') }],
      selected_factors: ['weather', 'safety_news'],
      language: 'en',
      mode: 'planning',
      nationality_country: 'Singapore',
    })))
    expect(await screen.findByText('Try Penang in December.')).toBeInTheDocument()
    const sentFormMessage = postMock.mock.calls.find(([path]) => path === '/api/destination/consult')?.[1]?.messages[0].content as string
    expect(sentFormMessage).toContain('Departure country or region / 出发国家或地区: Singapore')
    expect(sentFormMessage).toContain('Origin city / 出发城市: Singapore')
    expect(screen.getAllByText('Singapore', { selector: 'td' })).toHaveLength(3)
    expect(sentFormMessage).toContain('Country or region / 国家或地区: Malaysia')
    expect(sentFormMessage).toContain('City or popular destination / 城市或热门目的地: Penang')
    expect(sentFormMessage).toContain('Interests and goals / 兴趣与目标: Nature and food')
    expect(sentFormMessage).not.toContain('Weight:')
    expect(screen.getByRole('table', { name: 'Submitted trip details' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit details' })).toBeInTheDocument()
    expect(postMock).not.toHaveBeenCalledWith('/api/trips', expect.anything())
  })

  it('edits an earlier form by appending a new user entry and keeping its original details', async () => {
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.click(screen.getByRole('button', { name: 'Plan a trip' }))
    fireEvent.change(screen.getByLabelText(/Nationality country/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure country or region/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure city/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Destination country or region/), { target: { value: 'Malaysia' } })
    fireEvent.change(screen.getByLabelText(/City or popular destination/), { target: { value: 'Penang' } })
    enterStartDate('2026-12-10')
    fireEvent.change(screen.getByLabelText(/Trip duration/), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/Goals and preferences/), { target: { value: 'Food' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Try Penang in December.')

    fireEvent.click(screen.getByRole('button', { name: 'Edit details' }))
    fireEvent.change(screen.getByLabelText(/City or popular destination/), { target: { value: 'Langkawi' } })
    fireEvent.change(screen.getByLabelText(/Goals and preferences/), { target: { value: 'Island activities' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm changes and analyze' }))

    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(2))
    const revisedConversation = postMock.mock.calls[1][1].messages
    expect(revisedConversation).toHaveLength(3)
    expect(revisedConversation[0].content).toContain('Country or region / 国家或地区: Malaysia')
    expect(revisedConversation[0].content).toContain('City or popular destination / 城市或热门目的地: Penang')
    expect(revisedConversation[1].role).toBe('assistant')
    expect(revisedConversation[2].content).toContain('修改后重新提交')
    expect(revisedConversation[2].content).toContain('City or popular destination / 城市或热门目的地: Langkawi')
    expect(screen.getAllByRole('table', { name: 'Submitted trip details' })).toHaveLength(2)
    expect(screen.getAllByText('Malaysia', { selector: 'td' })).toHaveLength(2)
    expect(screen.getByText('Penang', { selector: 'td' })).toBeInTheDocument()
    expect(screen.getByText('Langkawi', { selector: 'td' })).toBeInTheDocument()
    expect(postMock).not.toHaveBeenCalledWith('/api/trips', expect.anything())
  })

  it('keeps history in memory and supports reopening and renaming chats', async () => {
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Trip ideas for Langkawi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    const history = await screen.findByRole('button', { name: /Trip ideas for Langkawi/ })
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    fireEvent.click(history)
    expect(screen.getAllByText(/Trip ideas for Langkawi/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    fireEvent.change(screen.getByLabelText('Rename chat'), { target: { value: 'Langkawi ideas' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('button', { name: /Langkawi ideas/ })).toBeInTheDocument()
  })

  it('does not request four-factor weights before the goals are confirmed', async () => {
    render(<DestinationPage />, { wrapper: MemoryRouter })
    fireEvent.click(screen.getByRole('button', { name: 'Plan a trip' }))
    expect(screen.getByText(/Always included/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Analyze trip details and suggest weights/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Use suggested weights/ })).not.toBeInTheDocument()
    expect(postMock).not.toHaveBeenCalled()
  })
})
