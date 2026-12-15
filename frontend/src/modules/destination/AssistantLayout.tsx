import { Outlet } from 'react-router'

/**
 * Shared parent of the travel assistant (/destination) and the trip form
 * (/trips/new), so both pages can later share one chat session and one trip
 * draft while the user moves between them.
 *
 * For now it only renders the active page. Task B02 adds the chat session
 * state here, and task A03 mounts the trip-draft provider around it.
 */
export function AssistantLayout() {
  return <Outlet />
}
