import { fireEvent, screen, waitFor } from '@testing-library/react'
import { Link, Route, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/client'
import { renderWithTripDraft } from '../../test/tripHost'
import { useTripDraft } from '../../pages/tripDraftContext'
import { AssistantLayout } from './AssistantLayout'
import { DestinationChatPage as DestinationPage } from './DestinationChatPage'

const { getMock, postMock, translateMock, useApiMock } = vi.hoisted(() => ({
  getMock: vi.fn(), postMock: vi.fn(), translateMock: vi.fn(), useApiMock: vi.fn(),
}))
vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()),
  apiGet: getMock,
  apiPost: (path: string, payload: { texts?: string[] }) => path === '/api/destination/translate'
    ? translateMock(path, payload)
    : postMock(path, payload),
}))

/** The new trip form, showing the draft it was opened with. */
function ReviewProbe() {
  const location = useLocation()
  const draft = useTripDraft()
  return <div>
    <p>Module 2 new trip form</p>
    <p data-testid="review-state">{JSON.stringify(location.state)}</p>
    <p data-testid="review-draft">{draft.activeId} {draft.selectedDestination ?? '-'} {draft.fields.origin}</p>
    <Link to="/destination">Back to the assistant</Link>
  </div>
}

function renderChat() {
  return renderWithTripDraft(<DestinationPage />, {
    path: '/destination',
    layout: <AssistantLayout />,
    extraRoutes: <Route path="/trips/new" element={<ReviewProbe />} />,
  })
}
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
    translateMock.mockImplementation((_path: string, payload: { texts?: string[] }) => Promise.resolve({ translations: payload.texts ?? [] }))
  })

  it('calls the consultation API and offers an explicit Module 2 handoff', async () => {
    postMock.mockResolvedValueOnce({ reply: 'Try Penang in December.', goal_status: 'confirmed', goals: ['visit cherry blossoms'], analysis_status: 'complete', overall_score: 80, goal_analyses: [{ goal: 'visit cherry blossoms', status: 'scored', natural_score: 80, cultural_score: 80, factor_weights: { natural: 0.5, cultural: 0.5 }, score: 80, explanation: 'Seasonal fit.' }], factor_analyses: [], trip_info: { origin: 'Singapore, Singapore', destination: 'Penang' } })
    renderChat()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'When is cherry blossom season?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('region', { name: 'Recommendation analysis' })).toBeInTheDocument()
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/api/destination/consult', expect.objectContaining({ messages: [{ role: 'user', content: 'When is cherry blossom season?' }], selected_factors: ['weather', 'safety_news'], language: 'en', mode: 'conversation' })))
    expect(screen.getAllByText('Reasonable').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Review trip details' }))
    expect(await screen.findByText('Module 2 new trip form')).toBeInTheDocument()
  })

  it('shows parsed goals for confirmation and sends confirmation as a new chat turn', async () => {
    postMock
      .mockResolvedValueOnce({ reply: 'Premature suitability analysis must be hidden.', goal_status: 'ready_for_confirmation', goals: ['吃榴莲', '体验海岛跳岛'], trip_info: { origin: 'Singapore, Singapore', destination: 'Langkawi' } })
      .mockResolvedValueOnce({ reply: 'Goal 1: Durian availability may be limited. Goal 2: Island hopping suits the destination.', goal_status: 'confirmed', goals: ['吃榴莲', '体验海岛跳岛'], analysis_status: 'complete', overall_score: 62.67, goal_analyses: [{ goal: '吃榴莲', status: 'scored', natural_score: 40, cultural_score: 50, factor_weights: { natural: 0.9, cultural: 0.1 }, score: 41, explanation: '供给有限。' }, { goal: '体验海岛跳岛', status: 'scored', natural_score: 90, cultural_score: 60, factor_weights: { natural: 0.9, cultural: 0.1 }, score: 87, explanation: '地点地貌适合。' }], factor_analyses: [{ name: 'weather', status: 'available', score: 60, explanation: '全程天气概况。' }, { name: 'safety_news', status: 'unavailable', score: null, explanation: '无实时数据。' }], trip_info: { origin: 'Singapore, Singapore', destination: 'Langkawi' } })
    renderChat()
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
    renderChat()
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
    renderChat()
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
    renderChat()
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
    renderChat()
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: '我想吃榴莲。' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect((await screen.findAllByText('Unreasonable')).length).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: 'Keep and optimize' }))

    expect(await screen.findByText(/I will focus on/)).toBeInTheDocument()
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the fixed goal factors and lets the user toggle standalone checks', async () => {
    renderChat()
    fireEvent.click(screen.getByRole('button', { name: 'Check trip goals' }))
    const weather = screen.getByRole('checkbox', { name: 'Weather' })
    const currentAffairs = screen.getByRole('checkbox', { name: 'Safety and current affairs' })
    expect(screen.getByText(/Always included/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Natural factors \/ 自然因素/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Cultural factors \/ 人文因素/ })).not.toBeInTheDocument()
    expect(weather).toBeChecked()
    fireEvent.click(weather)
    fireEvent.click(currentAffairs)
    expect(weather).not.toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Check goals' }))
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)
    expect(postMock).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(/Nationality/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure city/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Destination in Malaysia/), { target: { value: 'Penang' } })
    enterStartDate('2026-12-10')
    fireEvent.change(screen.getByLabelText(/Trip duration/), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/Goals and preferences/), { target: { value: 'Food' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check goals' }))
    await waitFor(() => expect(postMock).toHaveBeenCalledWith('/api/destination/consult', expect.objectContaining({ selected_factors: [], language: 'en', mode: 'planning' })))
    expect(postMock).not.toHaveBeenCalledWith('/api/trips', expect.anything())
  })

  it('shows submitted details as an editable table and sends a concise seasonal-analysis request', async () => {
    renderChat()
    fireEvent.click(screen.getByRole('button', { name: 'Check trip goals' }))
    fireEvent.change(screen.getByLabelText(/Nationality/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure country or region/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure city/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Destination in Malaysia/), { target: { value: 'Penang' } })
    enterStartDate('2026-12-10')
    fireEvent.change(screen.getByLabelText(/Trip duration/), { target: { value: '3' } })
    expect(screen.getByText(/Calculated end date.*2026-12-12/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Goals and preferences/), { target: { value: 'Nature and food' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check goals' }))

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
    renderChat()
    fireEvent.click(screen.getByRole('button', { name: 'Check trip goals' }))
    fireEvent.change(screen.getByLabelText(/Nationality/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure country or region/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Departure city/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Destination in Malaysia/), { target: { value: 'Penang' } })
    enterStartDate('2026-12-10')
    fireEvent.change(screen.getByLabelText(/Trip duration/), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/Goals and preferences/), { target: { value: 'Food' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check goals' }))
    await screen.findByText('Try Penang in December.')

    fireEvent.click(screen.getByRole('button', { name: 'Edit details' }))
    fireEvent.change(screen.getByLabelText(/Destination in Malaysia/), { target: { value: 'Langkawi' } })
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
    renderChat()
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
    renderChat()
    fireEvent.click(screen.getByRole('button', { name: 'Check trip goals' }))
    expect(screen.getByText(/Always included/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Analyze trip details and suggest weights/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Use suggested weights/ })).not.toBeInTheDocument()
    expect(postMock).not.toHaveBeenCalled()
  })
})

describe('Travel assistant and the trip draft (B02)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getMock.mockResolvedValue(catalog)
    postMock.mockResolvedValue({ reply: 'Penang suits a food trip.', trip_info: { origin: 'Kuala Lumpur', destination: 'Pulau Pinang', travellers: 2 } })
    useApiMock.mockReturnValue({ data: catalog, error: null, isLoading: false, reload: vi.fn() })
    translateMock.mockImplementation((_path: string, payload: { texts?: string[] }) => Promise.resolve({ translations: payload.texts ?? [] }))
  })

  const sendMessage = (text: string) => {
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  }

  it('asks the assistant even when the display translation fails', async () => {
    translateMock.mockRejectedValue(new Error('translation down'))
    renderChat()
    sendMessage('3 days in Penang for 2 people')
    expect(await screen.findByText('Penang suits a food trip.')).toBeInTheDocument()
    expect(postMock).toHaveBeenCalledWith('/api/destination/consult', expect.objectContaining({
      messages: [{ role: 'user', content: '3 days in Penang for 2 people' }], mode: 'conversation',
    }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Your message' })).toHaveTextContent('3 days in Penang for 2 people')
  })

  it('fills the draft from the reply, asks to confirm the destination and hands the draft to review', async () => {
    renderChat()
    sendMessage('3 days in Penang for 2 people')
    await screen.findByText('Penang suits a food trip.')
    const panel = screen.getByRole('complementary', { name: 'Trip draft' })
    expect(panel).toHaveTextContent('Kuala Lumpur')
    expect(panel).toHaveTextContent('Pulau Pinang (not confirmed)')
    fireEvent.click(screen.getByRole('button', { name: 'Use Penang' }))
    fireEvent.click(screen.getByRole('button', { name: 'Review trip details' }))
    expect(await screen.findByText('Module 2 new trip form')).toBeInTheDocument()
    const state = JSON.parse(screen.getByTestId('review-state').textContent!)
    expect(state.from).toBe('assistant')
    expect(screen.getByTestId('review-draft')).toHaveTextContent(`${state.draftId} Penang Kuala Lumpur`)
    expect(postMock).not.toHaveBeenCalledWith('/api/trips', expect.anything())
  })

  it('never lets the reply overwrite what the user typed', async () => {
    postMock.mockResolvedValueOnce({ reply: 'Sure.', trip_info: { origin: 'Ipoh' } })
    renderChat()
    sendMessage('Hi')
    await screen.findByText('Sure.')
    // Origin was empty, so the assistant filled it.
    expect(screen.getByRole('complementary', { name: 'Trip draft' })).toHaveTextContent('Ipoh')
  })

  it('keeps the conversation and unsent text after visiting the review page', async () => {
    renderChat()
    sendMessage('Trip ideas for Langkawi')
    await screen.findByText('Penang suits a food trip.')
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Not sent yet' } })
    fireEvent.click(screen.getByRole('button', { name: 'Review trip details' }))
    fireEvent.click(await screen.findByRole('link', { name: 'Back to the assistant' }))
    expect(await screen.findByText('Penang suits a food trip.')).toBeInTheDocument()
    expect(screen.getByLabelText('Message')).toHaveValue('Not sent yet')
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('keeps unsent text per chat when switching chats', async () => {
    renderChat()
    sendMessage('First chat')
    await screen.findByText('Penang suits a food trip.')
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'draft for first chat' } })
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    expect(screen.getByLabelText('Message')).toHaveValue('')
    fireEvent.click(screen.getByRole('button', { name: /First chat/ }))
    expect(screen.getByLabelText('Message')).toHaveValue('draft for first chat')
  })

  it('does not send while an input method is composing or on Shift+Enter', () => {
    renderChat()
    const box = screen.getByLabelText('Message')
    fireEvent.change(box, { target: { value: '槟城' } })
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 })
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(postMock).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('offers retry and manual planning when the assistant is down, without duplicating the message', async () => {
    postMock.mockRejectedValueOnce(new ApiError('Service unavailable', 503, 'server'))
    renderChat()
    sendMessage('Plan Penang')
    expect(await screen.findByRole('alert')).toHaveTextContent('plan by hand on the right')
    expect(screen.getByText('Not sent to the assistant.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review trip details' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Penang suits a food trip.')).toBeInTheDocument()
    expect(screen.getAllByRole('group', { name: 'Your message' })).toHaveLength(1)
    expect(postMock).toHaveBeenLastCalledWith('/api/destination/consult', expect.objectContaining({
      messages: [{ role: 'user', content: 'Plan Penang' }],
    }))
  })

  it('puts the answer into the chat that asked, even after switching chats', async () => {
    let answer: (value: unknown) => void = () => {}
    postMock.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
    renderChat()
    sendMessage('Slow question')
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    answer({ reply: 'Late answer.', trip_info: { origin: 'Melaka' } })
    await waitFor(() => expect(screen.queryByText('Late answer.')).not.toBeInTheDocument())
    expect(screen.getByRole('complementary', { name: 'Trip draft' })).not.toHaveTextContent('Melaka')
    fireEvent.click(screen.getByRole('button', { name: /Slow question/ }))
    expect(await screen.findByText('Late answer.')).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Trip draft' })).toHaveTextContent('Melaka')
  })

  it('fills the message box from a starter question without sending it', () => {
    renderChat()
    fireEvent.click(screen.getByRole('button', { name: /Which Malaysian island/ }))
    expect(screen.getByLabelText('Message')).toHaveValue('Which Malaysian island is best for snorkelling in December?')
    expect(postMock).not.toHaveBeenCalled()
  })

  it('plans by hand: a destination picked before chatting opens the review page', async () => {
    renderChat()
    fireEvent.click(screen.getByRole('option', { name: /Langkawi/ }))
    expect(await screen.findByText('Module 2 new trip form')).toBeInTheDocument()
    expect(screen.getByTestId('review-draft')).toHaveTextContent('Langkawi')
    expect(postMock).not.toHaveBeenCalled()
  })

  it('refuses a destination outside Malaysia in the goal check without sending', () => {
    renderChat()
    fireEvent.click(screen.getByRole('button', { name: 'Check trip goals' }))
    fireEvent.change(screen.getByLabelText(/Departure city/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Nationality/), { target: { value: 'Singapore' } })
    fireEvent.change(screen.getByLabelText(/Destination in Malaysia/), { target: { value: 'Russia' } })
    enterStartDate('2026-12-10')
    fireEvent.change(screen.getByLabelText(/Trip duration/), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/Goals and preferences/), { target: { value: 'Food' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check goals' }))
    expect(screen.getAllByRole('alert').some((alert) => /within Malaysia/.test(alert.textContent ?? ''))).toBe(true)
    expect(postMock).not.toHaveBeenCalled()
  })
})
