// Owner: itinerary teammate. Readable names shared by the itinerary components.

import { ApiError, type Itinerary, type ItineraryItem } from '../../api/client'
import type { SegmentedOption } from '../../components'

/** Readable names for the attraction types in the contract. */
export const ATTRACTION_TYPE_LABELS: Record<ItineraryItem['attraction']['type'], string> = {
  cultural: 'Cultural',
  historical: 'Historical',
  natural: 'Nature',
  protected_area: 'Protected area',
  wildlife: 'Wildlife',
  market: 'Market',
  other: 'Other',
}

export const PRIORITY_LABELS: Record<ItineraryItem['priority'], string> = {
  high: 'High priority',
  medium: 'Medium priority',
  low: 'Low priority',
}

/** How a version was made, as shown next to its number. */
export const CHANGE_KIND_LABELS: Record<Itinerary['change_kind'], string> = {
  generated: 'Generated',
  item_updated: 'Edited',
  item_added: 'Visit added',
  item_removed: 'Visit removed',
  schedule_updated: 'Schedule edited',
}

/** Common 1-click stay duration presets (in minutes) shown on stop cards and custom places. */
export const DURATION_PRESETS_MIN = [30, 60, 90, 120] as const

/** "auto" lets the backend decide from the trip's interests; "1" is high, "3" is low. */
export type PriorityChoice = 'auto' | '1' | '2' | '3'

export const PRIORITY_OPTIONS: SegmentedOption<PriorityChoice>[] = [
  { value: 'auto', label: 'Auto' },
  { value: '1', label: 'High' },
  { value: '2', label: 'Medium' },
  { value: '3', label: 'Low' },
]

/** Turn a failed save into a sentence the traveller understands. */
export function saveErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return 'Could not save the itinerary. Please try again.'
  }
  if (error.message === 'Itinerary version conflict') {
    return 'This itinerary was changed in another window. The latest version has been loaded; please try again.'
  }
  if (error.message === 'Locked itinerary items cannot fit the trip') {
    return 'Some locked visits are outside the trip dates or overlap each other. Unlock or move them, then generate again.'
  }
  if (error.message === 'Attraction is already in the itinerary') {
    return 'This place is already in the itinerary. Move the existing visit instead.'
  }
  if (error.message.startsWith('Trip changed')) {
    return 'The trip changed after this itinerary was made. Generate it again before editing.'
  }
  if (error.kind === 'validation') {
    if ('start_time' in error.fieldErrors) {
      return 'The visit would end after midnight. Choose an earlier start time.'
    }
    if ('day' in error.fieldErrors) {
      return 'Choose a day within the trip dates.'
    }
    if ('attraction_id' in error.fieldErrors) {
      return 'This place is not in the attraction list of this destination.'
    }
    if (
      'destination' in error.fieldErrors ||
      ('trip_id' in error.fieldErrors && error.message.toLowerCase().includes('unsupported destination'))
    ) {
      return 'This destination is outside the Malaysia itinerary catalog. Choose a Malaysian destination in Edit trip first.'
    }
  }
  return error.message
}

/** "09:30" -> "09:30:00"; the browser's time input has no seconds. */
export function withSeconds(value: string): string {
  return value.length === 5 ? `${value}:00` : value
}
