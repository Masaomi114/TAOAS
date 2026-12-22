import { createContext, useContext } from 'react'
import type { UserRead } from '../../api/client'

/** The signed-in account, provided by <RequireAuth> to every page inside it. */
export const CurrentUserContext = createContext<UserRead | null>(null)

/** The signed-in account, or null outside <RequireAuth> (for example on /login). */
export function useCurrentUser(): UserRead | null {
  return useContext(CurrentUserContext)
}

/** The signed-in home page: the travel assistant. */
export const HOME_PATH = '/destination'

/**
 * Where to go after signing in. A page inside this app ("/trips/3/journal")
 * wins, so deep links survive sign-in. Anything else (missing, another site
 * like "//evil.example" or "https://...", or /login itself) goes home.
 */
export function safeNextPath(next: string | null): string {
  if (next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login')) {
    return next
  }
  return HOME_PATH
}
