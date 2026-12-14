import { createContext, useContext } from 'react'
import type { UserRead } from '../../api/client'

/** The signed-in account, provided by <RequireAuth> to every page inside it. */
export const CurrentUserContext = createContext<UserRead | null>(null)

/** The signed-in account, or null outside <RequireAuth> (for example on /login). */
export function useCurrentUser(): UserRead | null {
  return useContext(CurrentUserContext)
}

/**
 * Where to go after signing in. Only paths inside this app are allowed
 * ("/trips/3"), never another site ("//evil.example" or "https://...").
 */
export function safeNextPath(next: string | null): string {
  if (next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login')) {
    return next
  }
  return '/trips'
}
