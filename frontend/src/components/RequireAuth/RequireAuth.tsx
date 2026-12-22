import { Navigate, Outlet, useLocation } from 'react-router'
import { apiGet, type UserRead } from '../../api/client'
import { useApi } from '../../api/useApi'
import { ErrorState } from '../ErrorState/ErrorState'
import { LoadingState } from '../LoadingState/LoadingState'
import { CurrentUserContext } from './currentUser'

/**
 * Lets only signed-in users see the pages inside it.
 *
 * It asks the backend who is signed in (GET /api/users/me). Not signed in
 * (401) → go to /login, remembering this page in "?next=" so the user comes
 * back here after signing in. Signed in → the pages render, and they can read
 * the account with useCurrentUser().
 */
export function RequireAuth({ allowGuests = false }: { allowGuests?: boolean }) {
  const location = useLocation()
  const { data: user, error, reload } = useApi('current-user', () => apiGet<UserRead>('/api/users/me'))

  if (error?.kind === 'unauthorized') {
    if (allowGuests) return <Outlet />
    const next = `${location.pathname}${location.search}`
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />
  }
  if (error) {
    return <ErrorState title="Could not check your sign-in" message={error.message} onRetry={reload} />
  }
  if (!user) {
    return <LoadingState variant="spinner" label="Checking your sign-in…" />
  }
  return (
    <CurrentUserContext.Provider value={user}>
      <Outlet />
    </CurrentUserContext.Provider>
  )
}
