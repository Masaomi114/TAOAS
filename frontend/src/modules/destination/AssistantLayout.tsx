import { Outlet } from 'react-router'

/**
 * Shared parent of the travel assistant (/destination) and the trip form
 * (/trips/new), so both pages can later share one chat session and one trip
 * draft while the user moves between them.
 *
 * For now it only renders the active page. App.tsx mounts TripDraftProvider
 * around it (useTripDraft() works on both pages); task B02 adds the chat
 * session state here.
 */
export function AssistantLayout() {
  return <Outlet />
}
