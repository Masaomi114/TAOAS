// Owner: itinerary teammate. Every itinerary request of this module, in one place.

import {
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  type Attraction,
  type AttractionPage,
  type GenerateItineraryRequest,
  type ItemCreate,
  type ItemUpdate,
  type Itinerary,
  type ItineraryVersionPage,
  type ReplanItineraryRequest,
} from '../../api/client'

/** Travel modes the generator accepts. */
export type TravelMode = GenerateItineraryRequest['travel_mode']

/** Defaults used by the backend when the user changes nothing. */
export const DEFAULT_DAY_START = '09:00:00'
export const DEFAULT_DAY_END = '18:00:00'
export const DEFAULT_TRAVEL_MODE: TravelMode = 'driving'

/** What to do with chosen attractions that do not fit: keep them all, or leave the lowest-priority ones out. */
export type OverflowMode = GenerateItineraryRequest['overflow']
export const DEFAULT_OVERFLOW: OverflowMode = 'keep'

/** Load the whole attraction catalog of the trip's destination, page by page. */
export async function loadAllAttractions(tripId: number): Promise<Attraction[]> {
  const attractions: Attraction[] = []
  let cursor: string | null = null
  do {
    const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
    const page: AttractionPage = await apiGet<AttractionPage>(
      `/api/itinerary/attractions?trip_id=${tripId}&limit=100${query}`,
    )
    attractions.push(...page.items)
    cursor = page.next_cursor
  } while (cursor)
  return attractions
}

/** Plan the trip and save the result as the next version. */
export function generateItinerary(request: GenerateItineraryRequest): Promise<Itinerary> {
  return apiPost<Itinerary, GenerateItineraryRequest>('/api/itinerary/generate', request)
}

/** Release explicitly confirmed conflicting locked visits and save the replanned version. */
export function replanItinerary(tripId: number, request: ReplanItineraryRequest): Promise<Itinerary> {
  return apiPost<Itinerary, ReplanItineraryRequest>(`/api/itinerary/${tripId}/replan`, request)
}

/** Save a change to one item as the next version. */
export function updateItem(tripId: number, itemId: number, changes: ItemUpdate): Promise<Itinerary> {
  return apiPatch<Itinerary, ItemUpdate>(`/api/itinerary/${tripId}/items/${itemId}`, changes)
}

/** Add one catalog attraction as a locked visit; saves the next version. */
export function addItem(tripId: number, request: ItemCreate): Promise<Itinerary> {
  return apiPost<Itinerary, ItemCreate>(`/api/itinerary/${tripId}/items`, request)
}

/** Remove one visit; saves the next version. */
export function removeItem(tripId: number, itemId: number, expectedVersion: number): Promise<Itinerary> {
  return apiDelete<Itinerary>(`/api/itinerary/${tripId}/items/${itemId}?expected_version=${expectedVersion}`)
}

/** One page of saved versions, newest first. */
export function listVersions(tripId: number, cursor: string | null): Promise<ItineraryVersionPage> {
  const query = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
  return apiGet<ItineraryVersionPage>(`/api/itinerary/${tripId}/versions?limit=20${query}`)
}

/** The current itinerary (version null) or one saved version. */
export function loadItinerary(tripId: number, version: number | null): Promise<Itinerary> {
  const path = version === null ? `/api/itinerary/${tripId}` : `/api/itinerary/${tripId}/versions/${version}`
  return apiGet<Itinerary>(path as `/api/${string}`)
}
