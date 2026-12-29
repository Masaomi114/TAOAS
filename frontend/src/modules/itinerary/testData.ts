// Owner: itinerary teammate. Example contract objects for the itinerary tests only.

import type { Attraction, Itinerary, ItineraryItem } from '../../api/client'

export function makeAttraction(
  id: string,
  name: string,
  type: Attraction['type'],
  overrides: Partial<Attraction> = {},
): Attraction {
  return {
    attraction_id: id,
    name,
    type,
    lat: 5.41,
    lng: 100.33,
    coordinates_status: 'available',
    is_custom: false,
    custom_place_id: null,
    notes: null,
    opening_hours: null,
    opening_hours_status: 'unavailable',
    visit_duration_min: 90,
    source: 'M3 curated Penang catalog',
    retrieved_at: '2026-12-05T00:00:00Z',
    visit_duration_estimate: {
      minutes: 90,
      is_estimate: true,
      source: 'M3 curated visit-duration estimate',
      retrieved_at: '2026-12-05T00:00:00Z',
    },
    ...overrides,
  }
}

export function makeItem(overrides: Partial<ItineraryItem> = {}): ItineraryItem {
  return {
    item_id: 1,
    start_time: '09:00:00',
    end_time: '10:30:00',
    travel_time_from_previous_min: null,
    travel_time_status: 'not_applicable',
    travel_time_source: null,
    travel_time_estimate: null,
    priority: 'high',
    locked: false,
    reminders: ['Take your rubbish with you.'],
    reminder_notes: [
      { text: 'Take your rubbish with you.', source: 'M3 responsible-travel guidance for this kind of place' },
    ],
    attraction: makeAttraction('chowrasta-market', 'Chowrasta Market', 'market'),
    ...overrides,
  }
}

interface ItineraryOptions {
  version?: number
  items?: ItineraryItem[]
  isStale?: boolean
}

/** A two-day itinerary (2026-11-20 and 2026-11-21); the items go on day 1. */
export function makeItinerary({ version = 1, items = [makeItem()], isStale = false }: ItineraryOptions = {}): Itinerary {
  return {
    trip_id: 7,
    version,
    generated_at: '2026-10-30T08:00:00Z',
    timezone: 'Asia/Kuala_Lumpur',
    is_stale: isStale,
    conflicts: [],
    input_snapshot: {
      id: 7,
      origin: 'Kuala Lumpur',
      destination: 'Penang',
      start_date: '2026-11-20',
      end_date: '2026-11-21',
      travellers: 2,
      budget: 1000,
      currency: 'MYR',
      interests: [],
      request_text: null,
      timezone: 'Asia/Kuala_Lumpur',
      updated_at: '2026-10-30T07:00:00Z',
    },
    generation_input: {
      attractions: [],
      preserve_locked: true,
      day_start_time: '09:00:00',
      day_end_time: '18:00:00',
      travel_mode: 'driving',
      overflow: 'keep',
    },
    unscheduled: [],
    change_kind: 'generated',
    days: [
      { date: '2026-11-20', items },
      { date: '2026-11-21', items: [] },
    ],
  }
}

export function makeUnscheduled(
  overrides: Partial<Itinerary['unscheduled'][number]> = {},
): Itinerary['unscheduled'][number] {
  return {
    attraction: makeAttraction('penang-bird-park', 'Penang Bird Park', 'wildlife'),
    priority: 'low',
    reason: 'no_room',
    message: 'Penang Bird Park did not fit: no day had a free slot.',
    ...overrides,
  }
}
