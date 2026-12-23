import { useEffect, useState, type KeyboardEvent } from 'react'
import { MessageCircle } from 'lucide-react'
import { useNavigate } from 'react-router'
import { ApiError, apiGet, apiPost, type Schemas } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Button, DateField, EstimatedBadge, NumberField, SourceInfo, TextArea, TextField, useWideLayout } from '../../components'
import { resolveDestination } from '../../lib/malaysiaDestinations'
import { tripInfoToDraftValues } from '../../lib/tripInfoDraft'
import { newTripState } from '../../pages/tripCreateOrigin'
import { useTripDraft } from '../../pages/tripDraftContext'
import { ChatWelcome } from './ChatWelcome'
import { DestinationComparison } from './DestinationComparison'
import { AnalysisStatus } from './AnalysisStatus'
import {
  OPTIONAL_FACTOR_NAMES,
  newChatValue,
  useChatSession,
  type Chat,
  type ChatTripInfo,
  type Context,
  type Message,
} from './chatSession'
import { TripDraftPanel } from './TripDraftPanel'
import styles from './DestinationChatPage.module.css'

type Catalog = Schemas['FactorCatalog']
type GoalEditor = { messageId: number; text: string; targetGoal?: string; siblingGoals?: string[] }

function initialDisplayLanguage(): 'en' | 'zh' {
  return 'en'
}
const DISPLAY_FORM_FIELDS: (keyof Context)[] = ['originCountry', 'country', 'destination', 'start', 'duration', 'preferences']
const GOALS_CONFIRMATION_MESSAGE = 'I confirm these goals.'
/** The backend accepts one user message of up to 4,000 characters. */
const MAX_MESSAGE_LENGTH = 4000
const titleOf = (value: string) => value.trim().replace(/\s+/g, ' ').slice(0, 32) || 'New chat'
const factorLabels: Record<string, string> = {
  natural_attractions: 'Natural factors / 自然因素',
  cultural_sites: 'Cultural factors / 人文因素',
  weather: 'Weather / 天气',
  safety_news: 'Safety and current affairs / 安全与时事政治',
}

function calculatedEndDate(start: string, duration: string): string {
  const days = Number(duration)
  if (!start || !Number.isInteger(days) || days < 1) return ''
  const [year, month, day] = start.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + days - 1)).toISOString().slice(0, 10)
}

/** Keep known trip details: an empty value from the model never clears one. */
function mergeTripInfo(previous: ChatTripInfo | undefined, next: ChatTripInfo | undefined): ChatTripInfo {
  const merged: ChatTripInfo = { ...(previous ?? {}) }
  for (const [key, value] of Object.entries(next ?? {})) {
    const empty = value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)
    if (!empty) (merged as Record<string, unknown>)[key] = value
  }
  return merged
}

/**
 * What an earlier assistant turn contributes to the next request. Long
 * structured analyses become a short summary (goal names, confirmation state,
 * scores) instead of serialised JSON, and plain text is capped, never cut in
 * the middle of JSON.
 */
function historyContent(item: Message): string {
  if (item.role === 'assistant' && item.goalStatus === 'ready_for_confirmation' && item.goals?.length) {
    return `I asked the user to confirm or revise these goals: ${item.goals.join('; ')}`
  }
  const analysis = item.analysis
  if (item.role === 'assistant' && item.goalStatus === 'confirmed' && analysis && analysis.analysis_status !== 'not_started') {
    const scores = (analysis.goal_analyses ?? [])
      .map((goal) => `${goal.goal}: ${goal.status === 'scored' ? goal.score : 'not scored'}`)
      .join('; ')
    return [
      `Confirmed goals: ${(analysis.goals ?? []).join('; ')}.`,
      `Analysis status: ${analysis.analysis_status}.`,
      analysis.overall_score === null || analysis.overall_score === undefined ? '' : `Overall score: ${analysis.overall_score}.`,
      scores ? `Goal scores: ${scores}.` : '',
    ].filter(Boolean).join(' ')
  }
  return item.text.length > MAX_MESSAGE_LENGTH ? `${item.text.slice(0, MAX_MESSAGE_LENGTH - 1)}…` : item.text
}

function displayDate(value: string, language: 'en' | 'zh'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  const [, year, month, day] = match
  return language === 'en' ? `${day}/${month}/${year}` : `${year}/${month}/${day}`
}

function feasibilityLabel(score: number | null | undefined, chinese = false): string {
  if (score === null || score === undefined) return chinese ? '需要核实' : 'Needs verification'
  if (score === 0) return chinese ? '不可能实现' : 'Impossible'
  if (score <= 60) return chinese ? '不合理' : 'Unreasonable'
  if (score <= 80) return chinese ? '合理' : 'Reasonable'
  return chinese ? '非常合理' : 'Very reasonable'
}

function statusChangeLabel(before: number | null | undefined, after: number | null | undefined, chinese = false): string {
  return `${feasibilityLabel(before, chinese)} → ${feasibilityLabel(after, chinese)}`
}

export function DestinationChatPage() {
  useWideLayout()
  useEffect(() => {
    document.title = 'Travel assistant · TAOAS'
  }, [])
  return <DestinationChat />
}

export function DestinationChat({ embedded = false, savedTrip }: {
  embedded?: boolean
  savedTrip?: {
    destination: string
    start: string
    end: string
    choose: (destination: string, start?: string | null, end?: string | null) => void
  }
}) {
  const language = initialDisplayLanguage()
  const isChinese = language === 'zh'
  const localize = (english: string, chinese: string) => isChinese ? chinese : english
  const singleLanguage = (value: string) => {
    const separator = value.indexOf(' / ')
    return separator < 0 ? value : isChinese ? value.slice(separator + 3) : value.slice(0, separator)
  }
  // Chats live in AssistantLayout so they survive a visit to /trips/new.
  const { chats, setChats, activeId, setActiveId, chatId, setChatId, messageId, setMessageId, unsent, setUnsent } = useChatSession()
  const draft = useTripDraft()
  const message = unsent[activeId] ?? ''
  const setMessage = (text: string) => setUnsent((items) => ({ ...items, [activeId]: text }))
  const [goalEditor, setGoalEditor] = useState<GoalEditor | null>(null)
  const [editingFormMessageId, setEditingFormMessageId] = useState<number | null>(null)
  const [renameId, setRenameId] = useState<number | null>(null)
  const [renameText, setRenameText] = useState('')
  const [error, setError] = useState('')
  const [pendingChat, setPendingChat] = useState<number | null>(null)
  const sending = pendingChat !== null
  const navigate = useNavigate()
  const active = chats.find((chat) => chat.id === activeId) ?? chats[0]

  // Each chat fills its own trip draft. Make the open chat's draft the active
  // one, and give it a new draft if it has none or its trip was created.
  useEffect(() => {
    if (embedded) return
    const own = active.draftId ? draft.getDraft(active.draftId) : undefined
    if (own && !own.consumed) {
      if (draft.activeId !== own.id) draft.activate(own.id)
      return
    }
    const id = draft.startDraft()
    setChats((items) => items.map((chat) => (chat.id === active.id ? { ...chat, draftId: id } : chat)))
  }, [active.id, active.draftId, draft, embedded, setChats])
  const { data: catalog, error: catalogError, isLoading, reload } = useApi<Catalog | null>(
    'destination-factor-catalog', () => embedded ? Promise.resolve(null) : apiGet<Catalog>('/api/destination/factors'),
  )
  const updateActive = (update: (chat: Chat) => Chat) =>
    setChats((items) => items.map((chat) => chat.id === activeId ? update(chat) : chat))
  const setContext = (field: 'originCountry' | 'country' | 'destination' | 'start' | 'duration' | 'preferences', value: string) =>
    updateActive((chat) => ({ ...chat, context: { ...chat.context, [field]: value } }))

  async function translateForDisplay(texts: string[], targetLanguage = language): Promise<string[]> {
    if (!texts.length) return []
    const result = await apiPost<Schemas['DestinationTranslationResponse'], Schemas['DestinationTranslationRequest']>(
      '/api/destination/translate', { texts, language: targetLanguage },
    )
    if (result.translations.length !== texts.length) throw new Error('The translation service returned an incomplete result.')
    return result.translations
  }

  function newChat() {
    const id = chatId
    setChatId((value) => value + 1)
    setChats((items) => [...items, { ...newChatValue(id), draftId: draft.startDraft() }])
    setActiveId(id); setGoalEditor(null); setError('')
  }
  async function send(text = message, formContext?: Context) {
    const value = text.trim()
    if (!value || sending) return
    if (value.length > MAX_MESSAGE_LENGTH) {
      setError(localize('A message can be up to 4,000 characters.', '单条消息最多 4,000 个字符。'))
      return
    }
    const first = active.messages.length === 0
    // The original text goes to the assistant at once; a translation for
    // display is fetched afterwards and only replaces what is shown.
    const user: Message = { id: messageId, role: 'user', text: value, displayText: value, displayLanguage: language, ...(formContext ? { formContext, displayFormContext: formContext } : {}) }
    const history = active.messages.filter((item) => !item.failed)
    updateActive((chat) => ({ ...chat,
      mode: formContext ? 'planning' : chat.mode,
      title: first ? titleOf(formContext?.destination || value) : chat.title,
      displayTitle: first ? titleOf(formContext?.destination || value) : chat.displayTitle,
      displayLanguage: language,
      messages: [...chat.messages, user],
      goalsConfirmed: false,
    }))
    setMessageId((id) => id + 2); setMessage(''); setGoalEditor(null); setError('')
    if (!embedded || !formContext) void showTranslation(active.id, user, formContext)
    await consult(active.id, [...history, user], user, formContext)
  }

  /** Ask for a display translation of a sent message; on failure the original stays. */
  async function showTranslation(forChat: number, user: Message, formContext?: Context) {
    try {
      const translated = await translateForDisplay([user.text, ...(formContext ? DISPLAY_FORM_FIELDS.map((field) => String(formContext[field])) : [])])
      const displayFormContext = formContext
        ? { ...formContext, ...Object.fromEntries(DISPLAY_FORM_FIELDS.map((key, index) => [key, translated[index + 1]])) } as Context
        : undefined
      setChats((items) => items.map((chat) => chat.id === forChat ? {
        ...chat,
        messages: chat.messages.map((item) => item.id === user.id ? { ...item, displayText: translated[0], ...(displayFormContext ? { displayFormContext } : {}) } : item),
      } : chat))
    } catch {
      // Translation is optional: keep showing the original text.
    }
  }

  /**
   * Send a conversation that ends with `user` to the assistant. The answer is
   * applied to the chat (and its trip draft) that sent it, even if the user
   * has switched chats meanwhile.
   */
  async function consult(forChat: number, conversation: Message[], user: Message, formContext?: Context) {
    const chat = chats.find((item) => item.id === forChat) ?? active
    const draftId = chat.draftId
    const sentAtRevision = draftId ? draft.getDraft(draftId)?.revision ?? 0 : 0
    setPendingChat(forChat)
    try {
      const result = await apiPost<Schemas['DestinationConsultResponse'], Schemas['DestinationConsultRequest']>(
        '/api/destination/consult',
        { messages: conversation.slice(-30).map((item) => ({ role: item.role, content: historyContent(item) })),
          mode: formContext || chat.mode !== 'conversation' ? 'planning' : 'conversation',
          selected_factors: (['weather', 'safety_news'] as const).filter((name) => chat.context.includedFactors.includes(name)),
          language,
        },
      )
      // Freeze this turn's trip so a later conversation cannot change its comparison.
      const tripInfo = mergeTripInfo(chat.tripInfo, result.trip_info)
      if (embedded && savedTrip) {
        // Fill gaps from the saved trip only after ruling out conflicting evidence.
        if ((tripInfo.destination && resolveDestination(tripInfo.destination) !== savedTrip.destination)
          || (tripInfo.start_date && tripInfo.start_date !== savedTrip.start)
          || (tripInfo.end_date && tripInfo.end_date !== savedTrip.end)) {
          throw new Error(localize(
            'The analysis does not match your saved destination or dates. Please retry.',
            '分析结果与已保存的目的地或日期不一致，请重试。',
          ))
        }
        tripInfo.origin = chat.context.originCountry
        tripInfo.destination = savedTrip.destination
        tripInfo.start_date = savedTrip.start
        tripInfo.end_date = savedTrip.end
      }
      const assistant: Message = { id: user.id + 1, role: 'assistant', text: result.reply, goalStatus: result.goal_status, goals: result.goals, analysis: { ...result, trip_info: tripInfo } }
      setChats((items) => items.map((item) => item.id === forChat
        ? { ...item,
          messages: [...item.messages.map((message) => message.id === user.id ? { ...message, failed: false } : message), assistant],
          goalsConfirmed: result.goal_status === 'confirmed' && result.analysis_status === 'complete',
          tripInfo,
        }
        : item))
      // Fill the chat's draft field by field: what the user typed or cleared wins.
      if (draftId) draft.mergeSuggestion(draftId, tripInfoToDraftValues(result.trip_info), sentAtRevision)
    } catch (cause) {
      const unavailable = cause instanceof ApiError && (cause.status === 503 || cause.kind === 'network')
      setError(unavailable
        ? embedded ? localize('The assistant is unavailable. Please retry.', '助手暂时不可用，请重试。') : localize('The assistant is not available right now. You can retry, or plan by hand on the right.', '助手暂时不可用。你可以重试，或在右侧手动规划。')
        : cause instanceof Error ? cause.message : localize('Could not contact the assistant.','无法连接助手。'))
      setChats((items) => items.map((item) => item.id === forChat
        ? { ...item, messages: user.text === GOALS_CONFIRMATION_MESSAGE
          ? item.messages.filter((message) => message.id !== user.id)
          : item.messages.map((message) => message.id === user.id ? { ...message, failed: true } : message) }
        : item))
    } finally { setPendingChat(null) }
  }

  /** Send a failed message again without adding it twice. */
  function retry(user: Message) {
    if (sending) return
    setError('')
    const index = active.messages.findIndex((item) => item.id === user.id)
    const conversation = active.messages.slice(0, index + 1).filter((item) => !item.failed || item.id === user.id)
    void consult(active.id, conversation, user, user.formContext)
  }

  /** Enter sends; Shift+Enter starts a new line; nothing happens while an input method composes. */
  function handleComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    void send()
  }

  /** Open the review page with this chat's draft. */
  function reviewTrip() {
    navigate('/trips/new', { state: newTripState('assistant', active.draftId) })
  }

  function toggleFactor(name: string, included: boolean) {
    updateActive((chat) => {
      if (!OPTIONAL_FACTOR_NAMES.includes(name)) return chat
      const selected = chat.context.includedFactors
      return { ...chat, context: { ...chat.context, includedFactors: included ? [...selected, name] : selected.filter((factor) => factor !== name) } }
    })
  }
  function submitForm() {
    setError('')
    if (!embedded && !catalog) { setError(singleLanguage('Load the factor catalog first. / 请先加载因素目录。')); return }
    if (!active.context.originCountry.trim()) { setError(localize('Enter your departure country or region.', '请填写出发国家或地区。')); return }
    if (!active.context.destination.trim()) { setError(singleLanguage('Enter a destination in Malaysia. / 请填写马来西亚境内的目的地。')); return }
    const listed = resolveDestination(active.context.destination)
    if (!listed) { setError(singleLanguage('TAOAS plans trips within Malaysia. Choose a destination from the list, e.g. Penang. / TAOAS 只规划马来西亚境内的旅行，请从列表中选择目的地，例如 Penang。')); return }
    if (!active.context.start.trim()) { setError(singleLanguage('Enter the trip start date. / 请填写出发日期。')); return }
    if (!Number.isInteger(Number(active.context.duration)) || Number(active.context.duration) < 1) { setError(singleLanguage('Enter a trip duration of at least one day. / 请填写至少一天的行程天数。')); return }
    if (!active.context.preferences.trim()) { setError(singleLanguage('Enter at least one goal or preference. / 请填写至少一个目标或偏好。')); return }
    const context = { ...active.context, destination: listed, country: 'Malaysia' }
    const endDate = calculatedEndDate(context.start, context.duration)
    if (!embedded) {
      draft.setManual('origin', context.originCountry.trim())
      draft.selectDestination(listed)
      draft.setManual('start_date', context.start)
      if (endDate) draft.setManual('end_date', endDate)
      draft.setManual('interests', context.preferences.trim())
    }
    const analysisInstruction = editingFormMessageId === null ? '' : 'This is a revised trip form submitted for a new analysis. Treat these latest details as authoritative and keep earlier messages as history. / 这是修改后重新提交的行程信息，请以本条最新信息进行新分析，并保留之前的对话作为历史。\n'
    const request = [
      analysisInstruction,
      embedded
        ? `Departure location / 出发地: ${context.originCountry.trim()}`
        : `Departure country or region / 出发国家或地区: ${context.originCountry.trim()}`,
      context.country ? `Country or region / 国家或地区: ${context.country}` : '',
      context.destination ? `City or popular destination / 城市或热门目的地: ${context.destination}` : '',
      context.start ? `Start date / 开始日期: ${context.start}` : '',
      context.duration ? `Trip duration / 行程持续天数: ${context.duration} days; calculated end date / 自动计算结束日期: ${endDate}` : '',
      context.preferences ? `Interests and goals / 兴趣与目标: ${context.preferences}` : '',
    ].filter(Boolean).join('\n') || 'Submitted the travel form. / 已提交旅游信息表。'
    void send(request, context)
    setEditingFormMessageId(null)
  }
  function editSubmittedForm(context: Context, id: number) {
    updateActive((chat) => ({ ...chat, context: { ...context, includedFactors: [...context.includedFactors] } }))
    setEditingFormMessageId(id)
    updateActive((chat) => ({ ...chat, mode: 'form' }))
    setError('')
  }
  function finishRename() {
    const id = renameId
    if (renameText.trim() && id !== null) setChats((items) => items.map((chat) => chat.id === id ? { ...chat, title: renameText.trim(), displayTitle: renameText.trim(), displayLanguage: language } : chat))
    setRenameId(null)
  }
  async function editGoalsBeforeConfirmation(itemId: number, itemIndex: number) {
    if (embedded) {
      setGoalEditor({ messageId: itemId, text: active.messages[itemIndex].goals?.join('\n') ?? active.context.preferences })
      return
    }
    const originalWording = active.messages.slice(0, itemIndex)
      .filter((item) => item.role === 'user' && item.text !== GOALS_CONFIRMATION_MESSAGE)
      .map((item) => item.text)
      .join('\n')
    try {
      const [displayWording] = await translateForDisplay([originalWording])
      setGoalEditor({ messageId: itemId, text: displayWording ?? originalWording })
    } catch {
      setError(localize('Could not translate the original goals.','无法翻译原始目标。'))
      return
    }
  }
  function chooseGoalDisposition(goal: string, discard: boolean) {
    const choice = discard ? 'discard this goal' : 'keep this goal as unanalyzable and exclude it from scoring'
    void send(`I choose to ${choice}: ${goal}. Please continue the analysis for the remaining goals. / 我选择${discard ? '舍弃' : '保留但不评分'}此目标：${goal}。请继续分析其他目标。`)
  }
  function keepLowScoringGoal(item: Message, goal: string) {
    const userText = localize(`I want to keep this goal and improve it: ${goal}.`,`我决定保留此目标并尝试优化：${goal}。`)
    const assistantText = localize(`I will focus on “${goal}”, first by changing dates only, and will show how every other goal changes.`,`我将优先优化“${goal}”，先只调整日期，并展示其他目标的分数变化。`)
    const user: Message = { id: messageId, role: 'user', text: userText, displayText: userText, displayLanguage: language }
    const assistant: Message = { id: messageId + 1, role: 'assistant', text: assistantText, alternativesPrompt: 'dates', analysis: item.analysis, focusGoals: [goal] }
    setMessageId((value) => value + 2)
    setChats((items) => items.map((chat) => chat.id === activeId
      ? { ...chat, messages: [...chat.messages, user, assistant] }
      : chat))
  }
  async function requestAlternatives(prompt: Message, allowDestinationChanges: boolean) {
    const analysis = prompt.analysis
    if (!analysis?.trip_info) return
    setError(''); setPendingChat(activeId)
    try {
      const result = await apiPost<
        Schemas['DestinationAlternativePlanResponse'],
        Schemas['DestinationAlternativePlanRequest']
      >('/api/destination/consult/alternatives', {
        trip_info: analysis.trip_info,
        goal_analyses: analysis.goal_analyses ?? [],
        factor_analyses: analysis.factor_analyses ?? [],
        allow_destination_changes: allowDestinationChanges,
        focus_goals: prompt.focusGoals ?? [],
        language,
      })
      const previousPlans = allowDestinationChanges ? prompt.alternatives?.plans ?? [] : []
      const combinedPlans = [...previousPlans, ...result.plans]
        .sort((left, right) => (right.overall_score ?? 0) - (left.overall_score ?? 0))
        .slice(0, 4)
      const combinedResult = { ...result, plans: combinedPlans }
      const stage = result.destination_search_available ? 'destinations' as const : allowDestinationChanges && result.unresolved_low_score_goals.length ? 'declined' as const : undefined
      setChats((items) => items.map((chat) => chat.id === activeId ? {
        ...chat,
        messages: chat.messages.map((item) => item.id === prompt.id ? {
          ...item,
          alternatives: combinedResult,
          alternativesPrompt: stage,
          text: combinedPlans.length
            ? (allowDestinationChanges
              ? localize('Here are higher-scoring plans that keep your goals.','以下是保留全部目标且总分更高的方案。')
              : result.destination_search_available
                ? localize('I found some better date options, but fewer than three. Would you like me to search other destinations for more complete plans?','找到了一些更高分的日期方案，但不足三套。是否继续检索其他目的地，以寻找更多完整方案？')
                : localize('Date changes improved the overall score. Review the goal-by-goal tradeoffs below.','调整日期后总分有所提高，请查看各目标分数变化。'))
            : (allowDestinationChanges ? localize('No higher-scoring destination plan was found for these goals. You can revise or remove them.','未找到总分更高的目的地方案。你可以修改或删除这些目标。') : localize('No date-only plan improved the score. Would you like me to search other destinations while keeping all your goals?','仅调整日期未能提高总分。是否要在保留全部目标的前提下，检索其他目的地？')),
        } : item),
      } : chat))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : localize('Could not generate alternatives.','无法生成替代方案。'))
    } finally { setPendingChat(null) }
  }
  function declineAlternatives(prompt: Message) {
    setChats((items) => items.map((chat) => chat.id === activeId ? {
      ...chat,
      messages: chat.messages.map((item) => item.id === prompt.id ? {
        ...item,
        alternativesPrompt: 'declined' as const,
        text: localize('No alternatives requested. You can revise your goals or trip details whenever you wish.','已跳过替代方案。你可以随时修改目标或行程信息。'),
      } : item),
    } : chat))
  }
  async function prepareGoalRevision(messageId: number, goal?: string, siblingGoals?: string[]) {
    const originalWording = active.messages
      .filter((item) => item.role === 'user' && item.text !== GOALS_CONFIRMATION_MESSAGE)
      .map((item) => item.formContext?.preferences ?? item.text)
      .join('\n')
    try {
      const [displayText] = await translateForDisplay([goal ?? originalWording])
      const text = displayText ?? goal ?? originalWording
      setGoalEditor({ messageId, text, ...(goal ? { targetGoal: text, siblingGoals } : {}) })
    } catch {
      setError(localize('Could not translate the goals for editing.','无法翻译待修改的目标。'))
      return
    }
  }
  function confirmGoalRevision() {
    if (!goalEditor?.text.trim() || sending) return
    let revisedWording = goalEditor.text.trim()
    if (goalEditor.targetGoal && goalEditor.siblingGoals) {
      const goals = goalEditor.siblingGoals.map((goal) => goal === goalEditor.targetGoal ? revisedWording : goal)
      const numberedGoals = goals.map((goal, index) => `${index + 1}. ${goal}`).join('\n')
      revisedWording = localize(`Please re-analyze my updated travel goals:\n${numberedGoals}`, `请重新分析我修改后的旅行目标：\n${numberedGoals}`)
    }
    setGoalEditor(null)
    void send(revisedWording)
  }
  function chooseAlternativePlan(plan: Schemas['DestinationAlternativePlan']) {
    if (savedTrip) {
      savedTrip.choose(plan.destination, plan.start_date, plan.end_date)
      return
    }
    const userText = localize(`I choose the proposed plan for ${plan.destination} (${plan.start_date ?? 'dates unchanged'} to ${plan.end_date ?? 'dates unchanged'}).`,`我选择前往${plan.destination}的方案（${plan.start_date ?? '日期不变'}至${plan.end_date ?? '日期不变'}）。`)
    const user: Message = { id: messageId, role: 'user', text: userText, displayText: userText, displayLanguage: language }
    const source = active.messages.filter((item) => item.analysis?.analysis_status === 'complete').at(-1)?.analysis
    const analysis = source ? {
      ...source,
      trip_info: {
        ...source.trip_info,
        destination: plan.destination,
        start_date: plan.start_date ?? source.trip_info?.start_date,
        end_date: plan.end_date ?? source.trip_info?.end_date,
      },
      goal_analyses: plan.goal_analyses, factor_analyses: plan.factor_analyses, overall_score: plan.overall_score,
    } : undefined
    const assistant: Message = { id: messageId + 1, role: 'assistant', text: localize('Plan selected. Review the updated goal scores below before continuing; any goal still at 60 or lower needs another decision.','已选择该方案。前往模块二前请查看更新后的目标评分；仍不高于60分的目标需要再次处理。'), goalStatus: analysis ? 'confirmed' : undefined, goals: analysis?.goals, analysis }
    setMessageId((value) => value + 2)
    // The user picked this plan: its destination and dates become their own choice.
    const planDestination = resolveDestination(plan.destination)
    if (planDestination) draft.selectDestination(planDestination)
    if (plan.start_date) draft.setManual('start_date', plan.start_date)
    if (plan.end_date) draft.setManual('end_date', plan.end_date)
    setChats((items) => items.map((chat) => chat.id === activeId ? {
      ...chat,
      messages: [...chat.messages, user, assistant],
      tripInfo: chat.tripInfo ? {
        ...chat.tripInfo,
        destination: plan.destination,
        start_date: plan.start_date ?? chat.tripInfo.start_date,
        end_date: plan.end_date ?? chat.tripInfo.end_date,
      } : chat.tripInfo,
    } : chat))
  }
  async function removeLowScoringGoal(item: Message, goalToRemove: string) {
    const analysis = item.analysis
    if (!analysis) return
    const excludedGoals = [goalToRemove]
    if (!excludedGoals.length) return

    setError(''); setPendingChat(activeId)
    try {
      const result = await apiPost<
        Schemas['DestinationScoreRecalculationResponse'],
        Schemas['DestinationScoreRecalculationRequest']
      >('/api/destination/consult/recalculate', {
        goal_analyses: analysis.goal_analyses ?? [],
        factor_analyses: analysis.factor_analyses ?? [],
        excluded_goals: excludedGoals,
      })
      const recalculated: Schemas['DestinationConsultResponse'] = {
        ...analysis,
        goals: result.goals,
        goal_analyses: result.goal_analyses,
        factor_analyses: result.factor_analyses,
        overall_score: result.overall_score,
      }
      const userText = localize(`Remove this low-scoring goal and recalculate: ${goalToRemove}.`,`移除此低分目标并重新计算：${goalToRemove}。`)
      const user: Message = { id: messageId, role: 'user', text: userText, displayText: userText, displayLanguage: language }
      const assistant: Message = {
        id: messageId + 1,
        role: 'assistant',
        text: localize(`Removed ${result.excluded_goals.join(', ')} and recalculated the remaining goals.`,`已移除${result.excluded_goals.join('、')}并重新计算剩余目标。`),
        goalStatus: 'confirmed',
        goals: result.goals,
        analysis: recalculated,
      }
      setMessageId((value) => value + 2)
      setChats((items) => items.map((chat) => chat.id === activeId
        ? {
          ...chat,
          messages: [...chat.messages, user, assistant],
          tripInfo: chat.tripInfo ? { ...chat.tripInfo, interests: result.goals } : chat.tripInfo,
        }
        : chat))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : localize('Could not recalculate the score.','无法重新计算评分。'))
    } finally { setPendingChat(null) }
  }

  const formPanel = <div className={styles.form}>
    <h3 className="md-title-medium">{singleLanguage('Travel information / 旅游信息')}</h3>
    <TextField label={singleLanguage('Departure country or region * / 出发国家或地区 *')} required value={active.context.originCountry} onChange={(v) => setContext('originCountry', v)} />
    <p className="md-body-small">{singleLanguage('Country: Malaysia / 国家：马来西亚')}</p>
    <TextField label={singleLanguage('Destination in Malaysia * / 马来西亚目的地 *')} value={active.context.destination} onChange={(v) => setContext('destination', v)} required />
    <div className={styles.dates}><DateField label={singleLanguage('Start date * / 开始日期 *')} value={active.context.start} onChange={(v) => setContext('start', v)} required /><NumberField label={singleLanguage('Trip duration (days) * / 行程持续天数 *')} value={active.context.duration} onChange={(v) => setContext('duration', v)} allowDecimals={false} min={1} required /></div>
    {calculatedEndDate(active.context.start, active.context.duration) && <p className="md-body-small">{singleLanguage('Calculated end date (inclusive) / 自动计算的结束日期（含首日）')}: {calculatedEndDate(active.context.start, active.context.duration)}</p>}
    <TextArea label={singleLanguage('Goals and preferences * / 目标与偏好 *')} value={active.context.preferences} onChange={(v) => setContext('preferences', v)} required />
    <h3 className="md-title-medium">{singleLanguage('Factors / 分析因素')}</h3>
    {isLoading && <p>{singleLanguage('Loading factor catalog… / 正在加载因素目录…')}</p>}
    {catalogError && <div role="alert"><span>{catalogError.message}</span> <Button variant="tonal" onClick={reload}>{singleLanguage('Retry / 重试')}</Button></div>}
    {catalog && <>
      <div className={styles.factorGroups} aria-label={localize('Factors to include','纳入分析的因素')}>
        <div>
          <h4>{singleLanguage('Always included / 固定纳入')}</h4>
          <div className={styles.fixedFactors}>
            {(['natural_attractions', 'cultural_sites'] as const).map((name) => <span className={styles.fixedFactor} key={name}>{singleLanguage(factorLabels[name])}</span>)}
          </div>
        </div>
        <fieldset className={styles.optionalFactors}>
          <legend>{singleLanguage('Optional / 可选')}</legend>
          {catalog.factors.filter((factor) => OPTIONAL_FACTOR_NAMES.includes(factor.name)).map((factor) => <label className={styles.factorChoice} key={factor.name}>
            <input type="checkbox" checked={active.context.includedFactors.includes(factor.name)} onChange={(event) => toggleFactor(factor.name, event.target.checked)} />
            <span>{singleLanguage(factorLabels[factor.name] ?? factor.name)}</span>
          </label>)}
        </fieldset>
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
    <div className={styles.suggestionActions}>
      {editingFormMessageId !== null && <Button variant="tonal" onClick={() => setEditingFormMessageId(null)}>{singleLanguage('Cancel / 取消')}</Button>}
      <Button variant="filled" onClick={submitForm} disabled={!catalog || isLoading || sending}>{singleLanguage(editingFormMessageId === null ? 'Check goals / 检查目标' : 'Confirm changes and analyze / 确认修改并重新分析')}</Button>
    </div>
  </div>

  if (embedded && !active.messages.length) {
    const { originCountry, start, duration, preferences } = active.context
    if (!originCountry.trim() || !start || !Number.isInteger(Number(duration)) || Number(duration) < 1 || !preferences.trim()) {
      return <p role="status">{localize(
        'Complete the departure location, dates and at least one interest or special request in your trip before checking goals.',
        '请在行程中补齐出发地、日期和至少一项兴趣或特殊要求，再查看旅行目标。',
      )}</p>
    }
    return <>
      <Button variant="filled" icon={MessageCircle} onClick={submitForm} disabled={sending}>
        {localize('Check trip goals','查看旅行目标')}
      </Button>
      {error && <p role="alert">{error}</p>}
    </>
  }

  return <section className={embedded ? styles.embedded : styles.workspace} aria-label={localize('Destination recommendation chat','目的地推荐对话')}>
    {!embedded && <aside className={styles.sidebar} aria-label={localize('Chat history','聊天记录')}>
      <div className={styles.sidebarHeader}><h2 className={styles.smallHeading}>{localize('Chat history','聊天记录')}</h2><Button variant="tonal" onClick={newChat}>{localize('New chat','新聊天')}</Button></div>
      <ul className={styles.history}>{chats.filter((chat) => chat.messages.length || chat.saved).map((chat) => <li key={chat.id}>
        {renameId === chat.id ? <div className={styles.rename}><input aria-label={localize('Rename chat','重命名对话')} value={renameText} onChange={(event) => setRenameText(event.target.value)} /><button type="button" onClick={finishRename}>{localize('Save','保存')}</button></div>
          : <><button className={chat.id === activeId ? styles.activeHistory : styles.historyButton} type="button" onClick={() => { setActiveId(chat.id); setGoalEditor(null); setRenameId(null); setError('') }}>{chat.title === 'New chat' ? localize('New chat','新聊天') : chat.displayLanguage === language ? chat.displayTitle : chat.title}{chat.saved ? ` · ${localize('Saved','已保存')}` : ''}</button>
            <button className={styles.renameButton} type="button" onClick={() => { setRenameId(chat.id); setRenameText(chat.displayLanguage === language ? chat.displayTitle ?? chat.title : chat.title) }}>{localize('Rename','重命名')}</button></>}
      </li>)}</ul>
    </aside>}
    <div className={styles.panel}>
      {!embedded && <header className={styles.header}><h1 className="md-title-large">{localize('Destination assistant','目的地助手')}</h1></header>}
      <div className={styles.conversation} aria-live="polite">
        {!active.messages.length ? <div className={styles.welcome}>
          {active.mode === 'form' ? <section aria-label={localize('Check trip goals','检查行程目标')}>{formPanel}</section> : <ChatWelcome onStarter={setMessage} />}
        </div> : <><ol className={styles.messages}>{active.messages.map((item, itemIndex) => {
          if (embedded && item.formContext) {
            if (item.failed) return <li key={item.id}><Button variant="tonal" disabled={sending} onClick={() => retry(item)}>{localize('Retry','重试')}</Button></li>
            return null
          }
          const shown: Message = item.role === 'user' && item.displayLanguage === language
            ? { ...item, text: item.displayText ?? item.text, formContext: item.displayFormContext ?? item.formContext }
            : item
          const shownGoals = shown.goals ?? item.goals ?? []
          return <li key={item.id} role="group" aria-label={item.role === 'user' ? localize('Your message','你的消息') : localize('Assistant response','助手回复')} className={item.role === 'user' ? styles.user : styles.assistant}>{item.formContext ? <><div className={styles.formSummary}>
          <table><caption>{localize('Submitted trip details','已提交的行程信息')}</caption><tbody>
            <tr><th>{localize('Departure country or region','出发国家或地区')}</th><td>{shown.formContext?.originCountry ?? item.formContext.originCountry}</td></tr>
            <tr><th>{localize('Destination country or region','目的地国家或地区')}</th><td>{(shown.formContext?.country ?? item.formContext.country) || '—'}</td></tr>
            <tr><th>{localize('City or popular destination','城市或热门目的地')}</th><td>{(shown.formContext?.destination ?? item.formContext.destination) || '—'}</td></tr>
            <tr><th>{localize('Start date','开始日期')}</th><td>{item.formContext.start ? displayDate(item.formContext.start, language) : '—'}</td></tr>
            <tr><th>{localize('Duration','持续天数')}</th><td>{(shown.formContext?.duration ?? item.formContext.duration) || '—'}</td></tr>
            <tr><th>{localize('Calculated end','自动计算结束日期')}</th><td>{calculatedEndDate(item.formContext.start, item.formContext.duration) ? displayDate(calculatedEndDate(item.formContext.start, item.formContext.duration), language) : '—'}</td></tr>
            <tr><th>{localize('Preferences','偏好')}</th><td>{(shown.formContext?.preferences ?? item.formContext.preferences) || '—'}</td></tr>
          </tbody></table><Button variant="tonal" onClick={() => editSubmittedForm(item.formContext!, item.id)}>{localize('Edit details','修改信息')}</Button>
        </div></> : <>{item.goalStatus === 'ready_for_confirmation' && item.goals?.length ? <div className={styles.suggestion} aria-label={localize('Goals for confirmation','待确认的目标')}>
          <strong>{localize('Confirm goals','确认目标')}</strong><ol>{shownGoals.map((goal, index) => <li key={`${item.id}-${index}`}>{localize(`Goal ${index + 1}`,`目标${index + 1}`)}: {goal}</li>)}</ol>
          {goalEditor?.messageId === item.id && !goalEditor.targetGoal ? <div className={styles.goalEditor}>
            <TextArea label={localize('Goals','目标')} value={goalEditor.text} onChange={(text) => setGoalEditor((current) => current ? { ...current, text } : current)} rows={4} />
            <div className={styles.goalEditorActions}>
              <Button variant="tonal" disabled={sending} onClick={() => setGoalEditor(null)}>{localize('Cancel','取消')}</Button>
              <Button variant="filled" disabled={sending || !goalEditor.text.trim()} onClick={confirmGoalRevision}>{localize('Confirm changes','确认修改')}</Button>
            </div>
          </div> : <div className={styles.suggestionActions}>
            <Button variant="filled" disabled={sending} onClick={() => void send(GOALS_CONFIRMATION_MESSAGE)}>{localize('Confirm goals','确认目标')}</Button>
            <Button variant="tonal" disabled={sending} onClick={() => editGoalsBeforeConfirmation(item.id, itemIndex)}>{localize('Modify goals','修改目标')}</Button>
          </div>}
        </div> : item.goalStatus === 'confirmed' && item.analysis?.analysis_status === 'needs_goal_disposition' ? <section className={styles.analysis} aria-label={localize('Unanalyzable goal decision','无法分析的目标决策')}>
          {shown.analysis?.goal_analyses?.filter((goal) => goal.status === 'unanalyzable').map((goal) => <div className={styles.suggestion} key={`${item.id}-${goal.goal}`}>
            <strong>{singleLanguage('Cannot analyze / 暂时无法分析')}：{goal.goal}</strong><p>{goal.explanation}</p>
            <div className={styles.suggestionActions}><Button variant="tonal" disabled={sending} onClick={() => chooseGoalDisposition(goal.goal, true)}>{singleLanguage('Discard goal / 舍弃目标')}</Button><Button variant="filled" disabled={sending} onClick={() => chooseGoalDisposition(goal.goal, false)}>{singleLanguage('Keep without scoring / 保留但不评分')}</Button></div>
          </div>)}
        </section> : item.goalStatus === 'confirmed' && item.analysis?.analysis_status === 'complete' ? <section className={styles.analysis} aria-label={localize('Recommendation analysis','推荐分析')}>
          <div className={styles.scoreSummary}><strong>{localize('Overall suitability','总体适配度')}</strong><span>{feasibilityLabel(shown.analysis?.overall_score, isChinese)}</span></div>
          <ol className={styles.scoreList}>{(shown.analysis?.goal_analyses ?? []).map((goal, index) => <li key={`${item.id}-${index}`}>
            <div className={styles.scoreHeading}><strong>{localize(`Goal ${index + 1}`, `目标${index + 1}`)}: {goal.goal}</strong><span>{goal.status === 'scored' ? feasibilityLabel(goal.score, isChinese) : localize('Unanalyzable (not scored)','无法分析（未计分）')}</span></div>
            <details><summary>{localize('Analysis','分析依据')}</summary><p>{goal.explanation}</p></details>
          </li>)}</ol>
          {(shown.analysis?.factor_analyses?.length ?? 0) > 0 && <details><summary>{localize('Weather and current affairs','天气与时事政治分析')}</summary><ul>{shown.analysis?.factor_analyses?.map((factor) => <li key={factor.name}><strong>{localize(factor.name === 'weather' ? 'Weather factors' : 'Current affairs and political factors', factor.name === 'weather' ? '天气因素' : '时事政治因素')}: </strong>{factor.status === 'available' ? factor.explanation : `${localize('Unavailable','暂无可靠数据')} — ${factor.explanation}`}<SourceInfo source={factor.source} retrievedAt={factor.retrieved_at} /><EstimatedBadge isEstimate={factor.is_estimate} source={factor.source ?? undefined} /></li>)}</ul></details>}
          {(item.analysis.goal_analyses ?? []).map((goal, goalIndex) => ({ goal, goalIndex })).filter(({ goal }) => goal.status === 'scored' && goal.score !== null && goal.score !== undefined && goal.score <= 60).map(({ goal, goalIndex }) => <div className={styles.suggestion} aria-label={localize(`Low score decision for ${goal.goal}`,`低分目标操作：${goal.goal}`)} key={`${item.id}-decision-${goal.goal}`}>
            <strong>{localize('Goal needs reconsideration','建议重新考虑目标')}：{shown.analysis?.goal_analyses?.[goalIndex]?.goal ?? goal.goal}（{feasibilityLabel(goal.score, isChinese)}）</strong>
            {goalEditor?.messageId === item.id && goalEditor.targetGoal === (shown.analysis?.goal_analyses?.[goalIndex]?.goal ?? goal.goal) ? <div className={styles.goalEditor}>
              <TextArea label={localize('Revise this goal','修改此目标')} value={goalEditor.text} onChange={(text) => setGoalEditor((current) => current ? { ...current, text } : current)} rows={3} />
              <div className={styles.goalEditorActions}>
                <Button variant="tonal" disabled={sending} onClick={() => setGoalEditor(null)}>{localize('Cancel','取消')}</Button>
                <Button variant="filled" disabled={sending || !goalEditor.text.trim()} onClick={confirmGoalRevision}>{localize('Confirm changes','确认修改')}</Button>
              </div>
            </div> : <div className={styles.suggestionActions}>
              <Button variant="tonal" disabled={sending} onClick={() => void removeLowScoringGoal(item, goal.goal)}>{singleLanguage('Remove and recalculate / 删除并重算')}</Button>
              <Button variant="tonal" disabled={sending} onClick={() => void prepareGoalRevision(item.id, shown.analysis?.goal_analyses?.[goalIndex]?.goal ?? goal.goal, shownGoals)}>{singleLanguage('Revise goal / 修改目标')}</Button>
              <Button variant="filled" disabled={sending} onClick={() => keepLowScoringGoal(item, goal.goal)}>{singleLanguage('Keep and optimize / 保留并优化')}</Button>
            </div>}
          </div>)}
          <DestinationComparison key={`${activeId}-${item.id}`} analysis={item.analysis} language={language}
            onChoose={!sending && itemIndex === active.messages.length - 1 ? savedTrip?.choose : undefined} />
        </section> : <p className={styles.messageText}>{shown.text}</p>}
        {item.failed && <div className={styles.suggestionActions}><span>{localize('Not sent to the assistant.','未发送给助手。')}</span><Button variant="tonal" disabled={sending} onClick={() => retry(item)}>{localize('Retry','重试')}</Button></div>}</>}
        {(item.alternativesPrompt || item.alternatives) && <div className={styles.suggestion} aria-label={localize('Alternative plan actions','替代方案操作')}>
          {item.alternativesPrompt === 'dates' && <div className={styles.suggestionActions}>
            <Button variant="filled" disabled={sending} onClick={() => void requestAlternatives(item, false)}>{singleLanguage('Suggest date changes / 建议调整日期')}</Button>
            <Button variant="tonal" disabled={sending} onClick={() => declineAlternatives(item)}>{singleLanguage('No, thanks / 暂不需要')}</Button>
          </div>}
          {item.alternativesPrompt === 'destinations' && <div className={styles.suggestionActions}>
            <Button variant="filled" disabled={sending} onClick={() => void requestAlternatives(item, true)}>{singleLanguage('Search other destinations / 检索其他目的地')}</Button>
            <Button variant="tonal" disabled={sending} onClick={() => void prepareGoalRevision(item.id)}>{singleLanguage('Revise goals / 修改目标')}</Button>
          </div>}
          {item.alternativesPrompt === 'declined' && item.alternatives && <div className={styles.suggestionActions}>
            <Button variant="filled" onClick={() => void prepareGoalRevision(item.id)}>{singleLanguage('Revise goals / 修改目标')}</Button>
            {(item.analysis?.goal_analyses ?? []).filter((goal) => goal.status === 'scored' && goal.score !== null && goal.score !== undefined && goal.score <= 60).map((goal) => <Button variant="tonal" key={goal.goal} onClick={() => void removeLowScoringGoal(item, goal.goal)}>{isChinese ? `删除目标：${goal.goal}` : `Remove goal: ${goal.goal}`}</Button>)}
          </div>}
          {goalEditor?.messageId === item.id && !goalEditor.targetGoal && (item.alternativesPrompt === 'destinations' || item.alternativesPrompt === 'declined') && <div className={styles.goalEditor}>
            <TextArea label={localize('Goals','目标')} value={goalEditor.text} onChange={(text) => setGoalEditor((current) => current ? { ...current, text } : current)} rows={4} />
            <div className={styles.goalEditorActions}>
              <Button variant="tonal" onClick={() => setGoalEditor(null)}>{localize('Cancel','取消')}</Button>
              <Button variant="filled" disabled={!goalEditor.text.trim() || sending} onClick={confirmGoalRevision}>{localize('Confirm changes','确认修改')}</Button>
            </div>
          </div>}
          {shown.alternatives && shown.alternatives.unresolved_low_score_goals.length > 0 && <p>{localize('Still needs adjustment','仍需调整')}：{shown.alternatives.unresolved_low_score_goals.join(isChinese ? '、' : ', ')}</p>}
          {shown.alternatives && <>{Array.from(new Set(shown.alternatives.plans.map((plan) => plan.focus_goal))).map((focusGoal) => <section key={`${item.id}-focus-${focusGoal}`}>
            <h3>{localize('Plans focused on','针对目标')}：{focusGoal}</h3>
            <ol className={styles.scoreList}>{shown.alternatives!.plans.filter((plan) => plan.focus_goal === focusGoal).map((plan, planIndex) => <li key={`${item.id}-plan-${planIndex}`}>
            <div className={styles.scoreHeading}><strong>{localize(`Plan ${planIndex + 1}`,`方案${planIndex + 1}`)}: {plan.destination}</strong><span>{feasibilityLabel(plan.overall_score, isChinese)}</span></div>
            <p>{plan.start_date ?? '—'} – {plan.end_date ?? '—'}</p>
            <p><strong>{localize('Changes','修改')}：</strong>{plan.changes.join(isChinese ? '；' : '; ')}</p>
            <ul>{plan.goal_score_changes.map((change) => <li key={change.goal}>
              {change.goal}: {statusChangeLabel(change.original_score, change.proposed_score, isChinese)}
            </li>)}</ul>
            {plan.factor_analyses.map((factor) => <p key={factor.name}><strong>{singleLanguage(factorLabels[factor.name])}: </strong>{factor.status === 'available' ? factor.explanation : `${localize('Unavailable','暂无可靠数据')} — ${factor.explanation}`}<SourceInfo source={factor.source} retrievedAt={factor.retrieved_at} /><EstimatedBadge isEstimate={factor.is_estimate} source={factor.source ?? undefined} /></p>)}
            {!!plan.improvements.length && <p><strong>{localize('Improved','加分')}：</strong>{plan.improvements.join(isChinese ? '；' : '; ')}</p>}
            {!!plan.tradeoffs.length && <p><strong>{localize('Tradeoffs','代价')}：</strong>{plan.tradeoffs.join(isChinese ? '；' : '; ')}</p>}
            <Button variant="filled" disabled={sending || (!!savedTrip && itemIndex !== active.messages.length - 1)}
              onClick={() => chooseAlternativePlan(plan)}>{localize('Use this plan','采用此方案')}</Button>
          </li>)}</ol></section>)}</>}
        </div>}
      </li>})}</ol>{active.mode === 'form' && editingFormMessageId === null && <section aria-label={localize('Check trip goals','检查行程目标')}>{formPanel}</section>}{editingFormMessageId !== null && <section aria-label={localize('Edit submitted trip information','修改已提交的行程信息')}><h2 className="md-title-medium">{localize('Edit trip information','修改行程信息')}</h2>{formPanel}</section>}</>}
      </div>
      {pendingChat === activeId && (isChinese
        ? embedded && <p role="status">正在检查旅行目标…</p>
        : <AnalysisStatus initial={embedded ? 'Checking trip goals…' : ''} />)}
      <footer className={styles.footer}>
        {!embedded && <div className={styles.toolbar}>
          <Button variant="text" aria-expanded={active.mode === 'form'} onClick={() => updateActive((chat) => ({ ...chat, mode: chat.mode === 'form' ? (chat.messages.some((entry) => entry.formContext) ? 'planning' : 'conversation') : 'form' }))}>{active.mode === 'form' ? localize('Hide goal check','收起目标检查') : localize('Check trip goals','检查行程目标')}</Button>
          {!!active.messages.length && <Button variant="tonal" onClick={() => updateActive((chat) => ({ ...chat, saved: true }))}>{active.saved ? localize('Saved','已保存') : localize('Save chat','保存聊天')}</Button>}
        </div>}
        {(!embedded || active.messages.some((item) => item.role === 'assistant')) && <div className={styles.composer}><TextArea label={localize('Message','消息')} value={message} onChange={setMessage} placeholder={localize('Ask about a destination…','输入旅游问题…')} onKeyDown={handleComposerKey} /><Button variant="filled" onClick={() => void send()} disabled={!message.trim() || sending} loading={sending}>{localize('Send','发送')}</Button></div>}
        {error && <p role="alert">{error}</p>}
      </footer>
    </div>
    {!embedded && <aside className={styles.draftColumn} aria-label={localize('Trip draft','行程草稿')}>
      <TripDraftPanel stage={active.messages.length ? 'draft' : 'start'} onReview={reviewTrip} />
    </aside>}
  </section>
}
