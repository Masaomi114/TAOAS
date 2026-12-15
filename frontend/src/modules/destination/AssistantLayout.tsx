import { useMemo, useState, type ReactNode } from 'react'
import { Outlet } from 'react-router'
import { ChatSessionContext, newChatValue, type Chat, type ChatSession } from './chatSession'

/**
 * Shared parent of the travel assistant (/destination) and the trip form
 * (/trips/new). App.tsx mounts TripDraftProvider around it, and it keeps the
 * assistant's chats (messages, active chat, unsent text), so going to the
 * form and back returns to the same conversation. Everything is dropped when
 * the user leaves both pages; nothing is stored in the URL or the browser.
 */
export function AssistantLayout() {
  return (
    <ChatSessionProvider>
      <Outlet />
    </ChatSessionProvider>
  )
}

/** Holds the chat session; also used on its own in tests. */
export function ChatSessionProvider({ children, initialChat }: { children: ReactNode; initialChat?: Chat }) {
  const [chats, setChats] = useState<Chat[]>(() => [initialChat ?? newChatValue(1)])
  const [activeId, setActiveId] = useState(initialChat?.id ?? 1)
  const [chatId, setChatId] = useState(2)
  const [messageId, setMessageId] = useState(1)
  const [unsent, setUnsent] = useState<Record<number, string>>({})
  const session = useMemo<ChatSession>(
    () => ({ chats, setChats, activeId, setActiveId, chatId, setChatId, messageId, setMessageId, unsent, setUnsent }),
    [chats, activeId, chatId, messageId, unsent],
  )
  return <ChatSessionContext.Provider value={session}>{children}</ChatSessionContext.Provider>
}
