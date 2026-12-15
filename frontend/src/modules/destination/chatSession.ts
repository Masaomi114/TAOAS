import { createContext, useContext, type Dispatch, type SetStateAction } from 'react'
import type { Schemas } from '../../api/client'

/** How the user is talking to the assistant: free questions, or the goal-check form. */
export type Mode = 'conversation' | 'form' | 'planning'

/** The goal-check form ("Check trip goals"). Malaysia is fixed; departure country defaults to nationality. */
export type Context = {
  nationalityCountry: string
  originCountry: string
  originCity: string
  country: string
  destination: string
  start: string
  duration: string
  preferences: string
  includedFactors: string[]
}

export type GoalStatus = NonNullable<Schemas['DestinationConsultResponse']['goal_status']>

export type Message = {
  id: number
  role: 'user' | 'assistant'
  text: string
  displayText?: string
  displayLanguage?: 'en' | 'zh'
  displayFormContext?: Context
  formContext?: Context
  goalStatus?: GoalStatus
  goals?: string[]
  analysis?: Schemas['DestinationConsultResponse']
  scoreDecision?: 'kept' | 'removed'
  goalDecisions?: Record<string, 'kept' | 'removed'>
  focusGoals?: string[]
  alternativesPrompt?: 'dates' | 'destinations' | 'declined'
  alternatives?: Schemas['DestinationAlternativePlanResponse']
  /** The assistant could not be reached for this user message; it can be retried. */
  failed?: boolean
}

export type ChatTripInfo = Schemas['DestinationTripInfoDraft']

export type Chat = {
  id: number
  title: string
  displayTitle?: string
  displayLanguage?: 'en' | 'zh'
  mode: Mode
  messages: Message[]
  saved: boolean
  context: Context
  /** What the assistant understood, kept for the alternatives request. Merged field by field. */
  tripInfo?: ChatTripInfo
  goalsConfirmed?: boolean
  /** The shared trip draft this chat fills (useTripDraft). */
  draftId?: string
}

export const OPTIONAL_FACTOR_NAMES = ['weather', 'safety_news']

export const emptyContext = (): Context => ({
  nationalityCountry: '',
  originCountry: '',
  originCity: '',
  country: 'Malaysia',
  destination: '',
  start: '',
  duration: '',
  preferences: '',
  includedFactors: [...OPTIONAL_FACTOR_NAMES],
})

export const newChatValue = (id: number): Chat => ({
  id,
  title: 'New chat',
  mode: 'conversation',
  messages: [],
  saved: false,
  context: emptyContext(),
})

/**
 * The assistant's chats, kept by AssistantLayout so they survive a visit to
 * /trips/new and back. Dropped when the user leaves both pages.
 */
export interface ChatSession {
  chats: Chat[]
  setChats: Dispatch<SetStateAction<Chat[]>>
  activeId: number
  setActiveId: Dispatch<SetStateAction<number>>
  /** Next free chat id. */
  chatId: number
  setChatId: Dispatch<SetStateAction<number>>
  /** Next free message id. */
  messageId: number
  setMessageId: Dispatch<SetStateAction<number>>
  /** Text typed but not sent yet, per chat id. */
  unsent: Record<number, string>
  setUnsent: Dispatch<SetStateAction<Record<number, string>>>
}

export const ChatSessionContext = createContext<ChatSession | null>(null)

/** The assistant's chats. Only inside AssistantLayout. */
export function useChatSession(): ChatSession {
  const session = useContext(ChatSessionContext)
  if (session === null) {
    throw new Error('useChatSession() needs AssistantLayout (or ChatSessionProvider in tests).')
  }
  return session
}
