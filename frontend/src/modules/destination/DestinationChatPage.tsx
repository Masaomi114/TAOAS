import { useState } from 'react'
import { useNavigate } from 'react-router'
import type { components as TargetComponents } from '../../api/target-schema'
import { apiGet, apiPost, type Schemas } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Button, DateField, EstimatedBadge, NumberField, SourceInfo, TextArea, TextField } from '../../components'
import styles from './DestinationChatPage.module.css'

type Mode = 'conversation' | 'form'
type Catalog = TargetComponents['schemas']['FactorCatalog']
type Context = { nationalityCountry: string; originCountry: string; originCity: string; country: string; destination: string; start: string; duration: string; preferences: string; includedFactors: string[] }
type GoalStatus = NonNullable<Schemas['DestinationConsultResponse']['goal_status']>
type Message = { id: number; role: 'user' | 'assistant'; text: string; displayText?: string; displayLanguage?: 'en' | 'zh'; displayFormContext?: Context; formContext?: Context; goalStatus?: GoalStatus; goals?: string[]; analysis?: Schemas['DestinationConsultResponse']; scoreDecision?: 'kept' | 'removed'; goalDecisions?: Record<string, 'kept' | 'removed'>; focusGoals?: string[]; alternativesPrompt?: 'dates' | 'destinations' | 'declined'; alternatives?: Schemas['DestinationAlternativePlanResponse'] }
type TripDraft = Schemas['DestinationTripInfoDraft']
type Chat = { id: number; title: string; displayTitle?: string; displayLanguage?: 'en' | 'zh'; mode: Mode; messages: Message[]; saved: boolean; context: Context; tripInfo?: TripDraft; goalsConfirmed?: boolean }
type GoalEditor = { messageId: number; text: string; targetGoal?: string; siblingGoals?: string[] }

function initialDisplayLanguage(): 'en' | 'zh' {
  return 'en'
}
const OPTIONAL_FACTOR_NAMES = ['weather', 'safety_news']
const DISPLAY_FORM_FIELDS: (keyof Context)[] = ['nationalityCountry', 'originCountry', 'originCity', 'country', 'destination', 'start', 'duration', 'preferences']
const GOALS_CONFIRMATION_MESSAGE = 'I confirm these goals.'
const emptyContext = (): Context => ({ nationalityCountry: '', originCountry: '', originCity: '', country: '', destination: '', start: '', duration: '', preferences: '', includedFactors: [...OPTIONAL_FACTOR_NAMES] })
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
  const language = initialDisplayLanguage()
  const isChinese = language === 'zh'
  const localize = (english: string, chinese: string) => isChinese ? chinese : english
  const singleLanguage = (value: string) => {
    const separator = value.indexOf(' / ')
    return separator < 0 ? value : isChinese ? value.slice(separator + 3) : value.slice(0, separator)
  }
  const [chats, setChats] = useState<Chat[]>([{ id: 1, title: 'New chat', mode: 'conversation', messages: [], saved: false, context: emptyContext() }])
  const [activeId, setActiveId] = useState(1)
  const [chatId, setChatId] = useState(2)
  const [messageId, setMessageId] = useState(1)
  const [message, setMessage] = useState('')
  const [goalEditor, setGoalEditor] = useState<GoalEditor | null>(null)
  const [editingFormMessageId, setEditingFormMessageId] = useState<number | null>(null)
  const [renameId, setRenameId] = useState<number | null>(null)
  const [renameText, setRenameText] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const navigate = useNavigate()
  const active = chats.find((chat) => chat.id === activeId) ?? chats[0]
  const { data: catalog, error: catalogError, isLoading, reload } = useApi<Catalog>(
    'destination-factor-catalog', () => apiGet<Catalog>('/api/destination/factors'),
  )
  const updateActive = (update: (chat: Chat) => Chat) =>
    setChats((items) => items.map((chat) => chat.id === activeId ? update(chat) : chat))
  const setContext = (field: 'nationalityCountry' | 'originCountry' | 'originCity' | 'country' | 'destination' | 'start' | 'duration' | 'preferences', value: string) =>
    updateActive((chat) => ({ ...chat, context: { ...chat.context, [field]: value } }))

  async function translateForDisplay(texts: string[], targetLanguage = language): Promise<string[]> {
    if (!texts.length) return []
    const result = await apiPost<{ translations: string[] }, { texts: string[]; language: 'en' | 'zh' }>(
      '/api/destination/translate', { texts, language: targetLanguage },
    )
    if (result.translations.length !== texts.length) throw new Error('The translation service returned an incomplete result.')
    return result.translations
  }

  function newChat() {
    const id = chatId
    setChatId((value) => value + 1)
    setChats((items) => [...items, { id, title: 'New chat', mode: 'conversation', messages: [], saved: false, context: emptyContext() }])
    setActiveId(id); setMessage(''); setGoalEditor(null); setError('')
  }
  async function send(text = message, formContext?: Context) {
    const value = text.trim()
    if (!value || sending) return
    const first = active.messages.length === 0
    setSending(true)
    let translated: string[]
    try {
      translated = await translateForDisplay([value, ...(formContext ? DISPLAY_FORM_FIELDS.map((field) => String(formContext[field])) : [])])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : localize('Could not translate the message.','无法翻译这条消息。'))
      setSending(false)
      return
    }
    const displayFormContext = formContext
      ? { ...formContext, ...Object.fromEntries(DISPLAY_FORM_FIELDS.map((key, index) => [key, translated[index + 1]])) } as Context
      : undefined
    const user: Message = { id: messageId, role: 'user', text: value, displayText: translated[0], displayLanguage: language, ...(formContext ? { formContext, displayFormContext } : {}) }
    const conversation = [...active.messages, user]
    updateActive((chat) => ({ ...chat,
      title: first ? titleOf(formContext?.destination || formContext?.country || value) : chat.title,
      displayTitle: first ? titleOf(displayFormContext?.destination || displayFormContext?.country || translated[0]) : chat.displayTitle,
      displayLanguage: language,
      messages: conversation,
      goalsConfirmed: false,
    }))
    setMessageId((id) => id + 1); setMessage(''); setGoalEditor(null); setError('')
    try {
      const result = await apiPost<Schemas['DestinationConsultResponse'], Schemas['DestinationConsultRequest']>(
        '/api/destination/consult',
        { messages: conversation.slice(-30).map((item) => ({
          role: item.role,
          content: item.role === 'assistant' && item.goalStatus === 'ready_for_confirmation' && item.goals?.length
            ? `I asked the user to confirm or revise these goals: ${item.goals.join('; ')}`
            : item.role === 'assistant' && item.goalStatus === 'confirmed' && item.analysis?.analysis_status !== 'not_started'
              ? `Structured analysis: ${JSON.stringify({ goals: item.analysis.goals, goal_analyses: item.analysis.goal_analyses, factor_analyses: item.analysis.factor_analyses, overall_score: item.analysis.overall_score, analysis_status: item.analysis.analysis_status })}`
              : item.text,
        })),
          mode: formContext || active.mode === 'form' ? 'planning' : 'conversation',
          selected_factors: (['weather', 'safety_news'] as const).filter((name) => active.context.includedFactors.includes(name)),
          language,
          ...(active.context.nationalityCountry.trim() ? { nationality_country: active.context.nationalityCountry.trim() } : {}),
        },
      )
      const assistant: Message = { id: messageId + 1, role: 'assistant', text: result.reply, goalStatus: result.goal_status, goals: result.goals, analysis: result }
      setChats((items) => items.map((chat) => chat.id === activeId
        ? { ...chat, messages: [...conversation, assistant], goalsConfirmed: result.goal_status === 'confirmed' && result.analysis_status === 'complete', tripInfo: {
          ...result.trip_info,
          ...(active.context.nationalityCountry.trim() ? { nationality_country: active.context.nationalityCountry.trim() } : {}),
          ...(formContext ? {
            origin: [formContext.originCity, formContext.originCountry.trim() || formContext.nationalityCountry.trim()].filter(Boolean).join(', '),
            destination: [formContext.destination, formContext.country].filter(Boolean).join(', '),
            start_date: formContext.start || result.trip_info.start_date,
            end_date: calculatedEndDate(formContext.start, formContext.duration) || result.trip_info.end_date,
            interests: formContext.preferences.trim() ? [formContext.preferences.trim()] : result.trip_info.interests,
            request_text: formContext.preferences.trim() || result.trip_info.request_text,
          } : {}),
        } }
        : chat))
      setMessageId((id) => id + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : localize('Could not contact the assistant.','无法连接助手。'))
      if (value === GOALS_CONFIRMATION_MESSAGE) {
        setChats((items) => items.map((chat) => chat.id === activeId
          ? { ...chat, messages: chat.messages.filter((item) => item.id !== user.id) }
          : chat))
      }
    } finally { setSending(false) }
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
    if (!catalog) { setError(singleLanguage('Load the factor catalog first. / 请先加载因素目录。')); return }
    if (!active.context.nationalityCountry.trim()) { setError(singleLanguage('Enter your nationality country. / 请填写国籍国。')); return }
    if (!active.context.originCity.trim()) { setError(singleLanguage('Enter your departure city. / 请填写出发城市。')); return }
    if (!active.context.country.trim()) { setError(singleLanguage('Enter the destination country or region. / 请填写目的地国家或地区。')); return }
    if (!active.context.destination.trim()) { setError(singleLanguage('Enter a city or popular destination. / 请填写城市或热门目的地。')); return }
    if (!active.context.start.trim()) { setError(singleLanguage('Enter the trip start date. / 请填写出发日期。')); return }
    if (!Number.isInteger(Number(active.context.duration)) || Number(active.context.duration) < 1) { setError(singleLanguage('Enter a trip duration of at least one day. / 请填写至少一天的行程天数。')); return }
    if (!active.context.preferences.trim()) { setError(singleLanguage('Enter at least one goal or preference. / 请填写至少一个目标或偏好。')); return }
    const context = active.context
    const endDate = calculatedEndDate(context.start, context.duration)
    const formSnapshot: Context = { ...context, includedFactors: [...context.includedFactors] }
    const analysisInstruction = editingFormMessageId === null ? '' : 'This is a revised trip form submitted for a new analysis. Treat these latest details as authoritative and keep earlier messages as history. / 这是修改后重新提交的行程信息，请以本条最新信息进行新分析，并保留之前的对话作为历史。\n'
    const request = [
      analysisInstruction,
      `Nationality country / 国籍国: ${context.nationalityCountry}`,
      `Departure country or region / 出发国家或地区: ${context.originCountry.trim() || context.nationalityCountry} ${context.originCountry.trim() ? '(different from nationality country / 与国籍国不同)' : '(same as nationality country / 与国籍国相同)'}`,
      `Origin city / 出发城市: ${context.originCity}`,
      context.country ? `Country or region / 国家或地区: ${context.country}` : '',
      context.destination ? `City or popular destination / 城市或热门目的地: ${context.destination}` : '',
      context.start ? `Start date / 开始日期: ${context.start}` : '',
      context.duration ? `Trip duration / 行程持续天数: ${context.duration} days; calculated end date / 自动计算结束日期: ${endDate}` : '',
      context.preferences ? `Interests and goals / 兴趣与目标: ${context.preferences}` : '',
    ].filter(Boolean).join('\n') || 'Submitted the travel form. / 已提交旅游信息表。'
    void send(request, formSnapshot)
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
    if (!analysis || !active.tripInfo) return
    setError(''); setSending(true)
    try {
      const result = await apiPost<
        Schemas['DestinationAlternativePlanResponse'],
        Schemas['DestinationAlternativePlanRequest']
      >('/api/destination/consult/alternatives', {
        trip_info: active.tripInfo,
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
    } finally { setSending(false) }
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
      .map((item) => item.text)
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
    const userText = localize(`I choose the proposed plan for ${plan.destination} (${plan.start_date ?? 'dates unchanged'} to ${plan.end_date ?? 'dates unchanged'}).`,`我选择前往${plan.destination}的方案（${plan.start_date ?? '日期不变'}至${plan.end_date ?? '日期不变'}）。`)
    const user: Message = { id: messageId, role: 'user', text: userText, displayText: userText, displayLanguage: language }
    const source = active.messages.filter((item) => item.analysis?.analysis_status === 'complete').at(-1)?.analysis
    const analysis = source ? { ...source, goal_analyses: plan.goal_analyses, factor_analyses: plan.factor_analyses, overall_score: plan.overall_score } : undefined
    const assistant: Message = { id: messageId + 1, role: 'assistant', text: localize('Plan selected. Review the updated goal scores below before continuing; any goal still at 60 or lower needs another decision.','已选择该方案。前往模块二前请查看更新后的目标评分；仍不高于60分的目标需要再次处理。'), goalStatus: analysis ? 'confirmed' : undefined, goals: analysis?.goals, analysis }
    setMessageId((value) => value + 2)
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

    setError(''); setSending(true)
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
    } finally { setSending(false) }
  }

  const formPanel = <div className={styles.form}>
    <h3 className="text-title3">{singleLanguage('Travel information / 旅游信息')}</h3>
    <div className={styles.dates}>
      <TextField label={singleLanguage('Nationality country * / 国籍国 *')} value={active.context.nationalityCountry} onChange={(v) => setContext('nationalityCountry', v)} required />
      <div className={!active.context.originCountry.trim() ? styles.defaultedOrigin : undefined}>
        <TextField
          label={singleLanguage('Departure country or region (optional) / 出发国家或地区（选填）')}
          value={active.context.originCountry || active.context.nationalityCountry}
          onChange={(v) => setContext('originCountry', v)}
        />
      </div>
    </div>
    <div className={styles.dates}>
      <TextField label={singleLanguage('Departure city * / 出发城市 *')} value={active.context.originCity} onChange={(v) => setContext('originCity', v)} required />
    </div>
    <TextField label={singleLanguage('Destination country or region * / 目的地国家或地区 *')} value={active.context.country} onChange={(v) => setContext('country', v)} required />
    <TextField label={singleLanguage('City or popular destination * / 城市或热门目的地 *')} value={active.context.destination} onChange={(v) => setContext('destination', v)} required />
    <div className={styles.dates}><DateField label={singleLanguage('Start date * / 开始日期 *')} value={active.context.start} onChange={(v) => setContext('start', v)} required /><NumberField label={singleLanguage('Trip duration (days) * / 行程持续天数 *')} value={active.context.duration} onChange={(v) => setContext('duration', v)} allowDecimals={false} min={1} required /></div>
    {calculatedEndDate(active.context.start, active.context.duration) && <p className="text-footnote text-secondary">{singleLanguage('Calculated end date (inclusive) / 自动计算的结束日期（含首日）')}: {calculatedEndDate(active.context.start, active.context.duration)}</p>}
    <TextArea label={singleLanguage('Goals and preferences * / 目标与偏好 *')} value={active.context.preferences} onChange={(v) => setContext('preferences', v)} required />
    <h3 className="text-title3">{singleLanguage('Factors / 分析因素')}</h3>
    {isLoading && <p>{singleLanguage('Loading factor catalog… / 正在加载因素目录…')}</p>}
    {catalogError && <div role="alert"><span>{catalogError.message}</span> <Button onClick={reload}>{singleLanguage('Retry / 重试')}</Button></div>}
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
      {editingFormMessageId !== null && <Button onClick={() => setEditingFormMessageId(null)}>{singleLanguage('Cancel / 取消')}</Button>}
      <Button variant="primary" onClick={submitForm} disabled={!catalog || isLoading || sending}>{singleLanguage(editingFormMessageId === null ? 'Continue / 使用这些信息继续' : 'Confirm changes and analyze / 确认修改并重新分析')}</Button>
    </div>
  </div>

  return <section className={styles.workspace} aria-label={localize('Destination recommendation chat','目的地推荐对话')}>
    <aside className={styles.sidebar} aria-label={localize('Chat history','聊天记录')}>
      <div className={styles.sidebarHeader}><h2 className={styles.smallHeading}>{localize('Chat history','聊天记录')}</h2><Button onClick={newChat}>{localize('New chat','新聊天')}</Button></div>
      <ul className={styles.history}>{chats.filter((chat) => chat.messages.length || chat.saved).map((chat) => <li key={chat.id}>
        {renameId === chat.id ? <div className={styles.rename}><input aria-label={localize('Rename chat','重命名对话')} value={renameText} onChange={(event) => setRenameText(event.target.value)} /><button type="button" onClick={finishRename}>{localize('Save','保存')}</button></div>
          : <><button className={chat.id === activeId ? styles.activeHistory : styles.historyButton} type="button" onClick={() => { setActiveId(chat.id); setMessage(''); setGoalEditor(null); setRenameId(null) }}>{chat.title === 'New chat' ? localize('New chat','新聊天') : chat.displayLanguage === language ? chat.displayTitle : chat.title}{chat.saved ? ` · ${localize('Saved','已保存')}` : ''}</button>
            <button className={styles.renameButton} type="button" onClick={() => { setRenameId(chat.id); setRenameText(chat.displayLanguage === language ? chat.displayTitle ?? chat.title : chat.title) }}>{localize('Rename','重命名')}</button></>}
      </li>)}</ul>
    </aside>
    <div className={styles.panel}>
      <header className={styles.header}><h1 className="text-title2">{localize('Destination assistant','目的地助手')}</h1></header>
      <div className={styles.conversation} aria-live="polite">
        {!active.messages.length ? <div className={styles.welcome}>
          <div className={styles.modes} role="group" aria-label={localize('Information collection mode','信息收集模式')}>
            <button type="button" className={active.mode === 'conversation' ? styles.selected : styles.mode} aria-pressed={active.mode === 'conversation'} onClick={() => updateActive((chat) => ({ ...chat, mode: 'conversation' }))}>{localize('Ask a question','自由对话')}</button>
            <button type="button" className={active.mode === 'form' ? styles.selected : styles.mode} aria-pressed={active.mode === 'form'} onClick={() => updateActive((chat) => ({ ...chat, mode: 'form' }))}>{localize('Plan a trip','填写行程')}</button>
          </div>
          {active.mode === 'form' && formPanel}
        </div> : <><ol className={styles.messages}>{active.messages.map((item, itemIndex) => {
          const shown: Message = item.role === 'user' && item.displayLanguage === language
            ? { ...item, text: item.displayText ?? item.text, formContext: item.displayFormContext ?? item.formContext }
            : item
          const shownGoals = shown.goals ?? item.goals ?? []
          return <li key={item.id} role="group" aria-label={item.role === 'user' ? localize('Your message','你的消息') : localize('Assistant response','助手回复')} className={item.role === 'user' ? styles.user : styles.assistant}>{item.formContext ? <><div className={styles.formSummary}>
          <table><caption>{localize('Submitted trip details','已提交的行程信息')}</caption><tbody>
            <tr><th>{localize('Nationality country','国籍国')}</th><td>{(shown.formContext?.nationalityCountry ?? item.formContext.nationalityCountry) || '—'}</td></tr>
            <tr><th>{localize('Departure country or region','出发国家或地区')}</th><td>{(shown.formContext?.originCountry ?? item.formContext.originCountry) || (shown.formContext?.nationalityCountry ?? item.formContext.nationalityCountry) || '—'}</td></tr>
            <tr><th>{localize('Departure city','出发城市')}</th><td>{(shown.formContext?.originCity ?? item.formContext.originCity) || '—'}</td></tr>
            <tr><th>{localize('Destination country or region','目的地国家或地区')}</th><td>{(shown.formContext?.country ?? item.formContext.country) || '—'}</td></tr>
            <tr><th>{localize('City or popular destination','城市或热门目的地')}</th><td>{(shown.formContext?.destination ?? item.formContext.destination) || '—'}</td></tr>
            <tr><th>{localize('Start date','开始日期')}</th><td>{item.formContext.start ? displayDate(item.formContext.start, language) : '—'}</td></tr>
            <tr><th>{localize('Duration','持续天数')}</th><td>{(shown.formContext?.duration ?? item.formContext.duration) || '—'}</td></tr>
            <tr><th>{localize('Calculated end','自动计算结束日期')}</th><td>{calculatedEndDate(item.formContext.start, item.formContext.duration) ? displayDate(calculatedEndDate(item.formContext.start, item.formContext.duration), language) : '—'}</td></tr>
            <tr><th>{localize('Preferences','偏好')}</th><td>{(shown.formContext?.preferences ?? item.formContext.preferences) || '—'}</td></tr>
          </tbody></table><Button onClick={() => editSubmittedForm(item.formContext!, item.id)}>{localize('Edit details','修改信息')}</Button>
        </div></> : <>{item.goalStatus === 'ready_for_confirmation' && item.goals?.length ? <div className={styles.suggestion} aria-label={localize('Goals for confirmation','待确认的目标')}>
          <strong>{localize('Confirm goals','确认目标')}</strong><ol>{shownGoals.map((goal, index) => <li key={`${item.id}-${index}`}>{localize(`Goal ${index + 1}`,`目标${index + 1}`)}: {goal}</li>)}</ol>
          {goalEditor?.messageId === item.id && !goalEditor.targetGoal ? <div className={styles.goalEditor}>
            <TextArea label={localize('Goals','目标')} value={goalEditor.text} onChange={(text) => setGoalEditor((current) => current ? { ...current, text } : current)} rows={4} />
            <div className={styles.goalEditorActions}>
              <Button disabled={sending} onClick={() => setGoalEditor(null)}>{localize('Cancel','取消')}</Button>
              <Button variant="primary" disabled={sending || !goalEditor.text.trim()} onClick={confirmGoalRevision}>{localize('Confirm changes','确认修改')}</Button>
            </div>
          </div> : <div className={styles.suggestionActions}>
            <Button variant="primary" disabled={sending} onClick={() => void send(GOALS_CONFIRMATION_MESSAGE)}>{localize('Confirm goals','确认目标')}</Button>
            <Button disabled={sending} onClick={() => editGoalsBeforeConfirmation(item.id, itemIndex)}>{localize('Modify goals','修改目标')}</Button>
          </div>}
        </div> : item.goalStatus === 'confirmed' && item.analysis?.analysis_status === 'needs_goal_disposition' ? <section className={styles.analysis} aria-label={localize('Unanalyzable goal decision','无法分析的目标决策')}>
          <p className={styles.messageText}>{shown.text}</p>
          {shown.analysis?.goal_analyses?.filter((goal) => goal.status === 'unanalyzable').map((goal) => <div className={styles.suggestion} key={`${item.id}-${goal.goal}`}>
            <strong>{singleLanguage('Cannot analyze / 暂时无法分析')}：{goal.goal}</strong><p>{goal.explanation}</p>
            <div className={styles.suggestionActions}><Button disabled={sending} onClick={() => chooseGoalDisposition(goal.goal, true)}>{singleLanguage('Discard goal / 舍弃目标')}</Button><Button variant="primary" disabled={sending} onClick={() => chooseGoalDisposition(goal.goal, false)}>{singleLanguage('Keep without scoring / 保留但不评分')}</Button></div>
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
                <Button disabled={sending} onClick={() => setGoalEditor(null)}>{localize('Cancel','取消')}</Button>
                <Button variant="primary" disabled={sending || !goalEditor.text.trim()} onClick={confirmGoalRevision}>{localize('Confirm changes','确认修改')}</Button>
              </div>
            </div> : <div className={styles.suggestionActions}>
              <Button disabled={sending} onClick={() => void removeLowScoringGoal(item, goal.goal)}>{singleLanguage('Remove and recalculate / 删除并重算')}</Button>
              <Button disabled={sending} onClick={() => void prepareGoalRevision(item.id, shown.analysis?.goal_analyses?.[goalIndex]?.goal ?? goal.goal, shownGoals)}>{singleLanguage('Revise goal / 修改目标')}</Button>
              <Button variant="primary" disabled={sending} onClick={() => keepLowScoringGoal(item, goal.goal)}>{singleLanguage('Keep and optimize / 保留并优化')}</Button>
            </div>}
          </div>)}
        </section> : <p className={styles.messageText}>{shown.text}</p>}</>}
        {(item.alternativesPrompt || item.alternatives) && <div className={styles.suggestion} aria-label={localize('Alternative plan actions','替代方案操作')}>
          {item.alternativesPrompt === 'dates' && <div className={styles.suggestionActions}>
            <Button variant="primary" disabled={sending} onClick={() => void requestAlternatives(item, false)}>{singleLanguage('Suggest date changes / 建议调整日期')}</Button>
            <Button disabled={sending} onClick={() => declineAlternatives(item)}>{singleLanguage('No, thanks / 暂不需要')}</Button>
          </div>}
          {item.alternativesPrompt === 'destinations' && <div className={styles.suggestionActions}>
            <Button variant="primary" disabled={sending} onClick={() => void requestAlternatives(item, true)}>{singleLanguage('Search other destinations / 检索其他目的地')}</Button>
            <Button disabled={sending} onClick={() => void prepareGoalRevision(item.id)}>{singleLanguage('Revise goals / 修改目标')}</Button>
          </div>}
          {item.alternativesPrompt === 'declined' && item.alternatives && <div className={styles.suggestionActions}>
            <Button variant="primary" onClick={() => void prepareGoalRevision(item.id)}>{singleLanguage('Revise goals / 修改目标')}</Button>
            {(item.analysis?.goal_analyses ?? []).filter((goal) => goal.status === 'scored' && goal.score !== null && goal.score !== undefined && goal.score <= 60).map((goal) => <Button key={goal.goal} onClick={() => void removeLowScoringGoal(item, goal.goal)}>{isChinese ? `删除目标：${goal.goal}` : `Remove goal: ${goal.goal}`}</Button>)}
          </div>}
          {goalEditor?.messageId === item.id && !goalEditor.targetGoal && (item.alternativesPrompt === 'destinations' || item.alternativesPrompt === 'declined') && <div className={styles.goalEditor}>
            <TextArea label={localize('Goals','目标')} value={goalEditor.text} onChange={(text) => setGoalEditor((current) => current ? { ...current, text } : current)} rows={4} />
            <div className={styles.goalEditorActions}>
              <Button onClick={() => setGoalEditor(null)}>{localize('Cancel','取消')}</Button>
              <Button variant="primary" disabled={!goalEditor.text.trim() || sending} onClick={confirmGoalRevision}>{localize('Confirm changes','确认修改')}</Button>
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
            <Button variant="primary" onClick={() => chooseAlternativePlan(item.alternatives!.plans[planIndex])}>{localize('Use this plan','采用此方案')}</Button>
          </li>)}</ol></section>)}</>}
        </div>}
      </li>})}</ol>{editingFormMessageId !== null && <section aria-label={localize('Edit submitted trip information','修改已提交的行程信息')}><h2 className="text-title3">{localize('Edit trip information','修改行程信息')}</h2>{formPanel}</section>}</>}
      </div>
      <footer className={styles.footer}>
         {!!active.messages.length && <div className={styles.toolbar}><Button onClick={() => updateActive((chat) => ({ ...chat, saved: true }))}>{active.saved ? localize('Saved','已保存') : localize('Save chat','保存聊天')}</Button></div>}
        <div className={styles.composer}><TextArea label={localize('Message','消息')} value={message} onChange={setMessage} placeholder={localize('Ask about a destination…','输入旅游问题…')} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send() } }} /><Button variant="primary" onClick={() => void send()} disabled={!message.trim() || sending} loading={sending}>{localize('Send','发送')}</Button></div>
        {error && <p role="alert">{error}</p>}
         {active.goalsConfirmed && active.tripInfo?.origin && active.tripInfo.destination && <div className={styles.handoff}><Button variant="primary" onClick={() => navigate('/trips/new', { state: { prefill: active.tripInfo } })}>{localize('Continue to trip details','继续填写行程')}</Button></div>}
      </footer>
    </div>
  </section>
}
