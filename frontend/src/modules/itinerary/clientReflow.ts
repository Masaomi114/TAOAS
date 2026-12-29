// Owner: itinerary teammate.
// Pure client-side optimistic schedule transforms, Smart Auto-Reflow preview, and Undo/Redo stack.

import type {
  Attraction,
  Conflict,
  Itinerary,
  ItineraryDay,
  ItineraryItem,
  ScheduleSaveRequest,
  TripRead,
} from '../../api/client'
import { formatTime, formatWeekdayDate } from '../../lib/format'
import { DEFAULT_DAY_END, DEFAULT_DAY_START, DEFAULT_OVERFLOW, DEFAULT_TRAVEL_MODE } from './itineraryApi'

const LAST_SECOND_OF_DAY = 24 * 3600 - 1
const FALLBACK_GAP_SECONDS = 15 * 60
const MAX_ITEMS_PER_DAY = 4
export const MIN_DURATION_MIN = 15
export const MAX_DURATION_MIN = 720
export const MAX_UNDO_STEPS = 30

let nextOptimisticId = -1

/** Allocate a temporary negative item_id until the server assigns a real positive ID. */
export function allocateOptimisticItemId(): number {
  const allocated = nextOptimisticId
  nextOptimisticId -= 1
  return allocated
}

/** Parse "HH:MM:SS" or "HH:MM" into seconds after midnight. */
export function parseTimeSeconds(value: string): number {
  const parts = value.split(':').map((part) => Number(part) || 0)
  return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0)
}

/** Format seconds after midnight as "HH:MM:SS". */
export function formatSecondsToTime(totalSeconds: number): string {
  const clamped = Math.max(0, Math.min(LAST_SECOND_OF_DAY, Math.floor(totalSeconds)))
  const hours = Math.floor(clamped / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = clamped % 60
  return [hours, minutes, seconds].map((num) => String(num).padStart(2, '0')).join(':')
}

/** Clamp a start time in seconds so the visit finishes before midnight on the same day. */
export function clampStartSeconds(startSeconds: number, durationMin: number): number {
  const latest = Math.max(0, LAST_SECOND_OF_DAY - durationMin * 60)
  return Math.max(0, Math.min(Math.floor(startSeconds), latest))
}

/** Enumerate inclusive ISO dates ("YYYY-MM-DD") from startDate to endDate. */
export function enumerateTripDates(startDate: string, endDate: string): string[] {
  const dates: string[] = []
  const cursor = new Date(`${startDate}T00:00:00Z`)
  const last = new Date(`${endDate}T00:00:00Z`)
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(last.getTime()) || cursor > last) {
    return [startDate]
  }
  while (cursor <= last) {
    dates.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}

/** Construct a clean empty optimistic itinerary shell for manual board editing before Version 1 exists. */
export function buildEmptyItineraryShell(trip: TripRead): Itinerary {
  const dates = enumerateTripDates(trip.start_date, trip.end_date)
  return {
    trip_id: trip.id,
    version: 0,
    generated_at: trip.updated_at,
    timezone: 'Asia/Kuala_Lumpur',
    is_stale: false,
    conflicts: [],
    unscheduled: [],
    change_kind: 'schedule_updated',
    input_snapshot: {
      id: trip.id,
      origin: trip.origin,
      destination: trip.destination,
      start_date: trip.start_date,
      end_date: trip.end_date,
      travellers: trip.travellers,
      budget: trip.budget,
      currency: trip.currency,
      interests: trip.interests,
      request_text: trip.request_text ?? null,
      timezone: 'Asia/Kuala_Lumpur',
      updated_at: trip.updated_at,
    },
    generation_input: {
      attractions: [],
      preserve_locked: true,
      day_start_time: DEFAULT_DAY_START,
      day_end_time: DEFAULT_DAY_END,
      travel_mode: DEFAULT_TRAVEL_MODE,
      overflow: DEFAULT_OVERFLOW,
    },
    days: dates.map((date) => ({ date, items: [] })),
  }
}

function estimateGapSeconds(_prev: ItineraryItem, curr: ItineraryItem): number {
  if (
    curr.travel_time_status === 'available' &&
    typeof curr.travel_time_from_previous_min === 'number'
  ) {
    return curr.travel_time_from_previous_min * 60
  }
  return FALLBACK_GAP_SECONDS
}

/** Normalize first-stop travel fields and sort a day's items chronologically. */
function finalizeDayItems(items: ItineraryItem[], sortByTime: boolean): ItineraryItem[] {
  const working = sortByTime
    ? [...items].sort((a, b) => {
        const diff = parseTimeSeconds(a.start_time) - parseTimeSeconds(b.start_time)
        return diff !== 0 ? diff : a.item_id - b.item_id
      })
    : [...items]

  return working.map((item, index) => {
    if (index === 0) {
      return {
        ...item,
        travel_time_status: 'not_applicable',
        travel_time_from_previous_min: null,
        travel_time_source: null,
        travel_time_estimate: null,
      }
    }
    const prev = working[index - 1]
    const hasCoords =
      prev.attraction.coordinates_status !== 'unavailable' &&
      prev.attraction.lat !== null &&
      prev.attraction.lng !== null &&
      item.attraction.coordinates_status !== 'unavailable' &&
      item.attraction.lat !== null &&
      item.attraction.lng !== null
    if (!hasCoords || item.travel_time_status === 'not_applicable') {
      return {
        ...item,
        travel_time_status: 'unavailable',
        travel_time_from_previous_min: null,
        travel_time_source: null,
        travel_time_estimate: null,
      }
    }
    return item
  })
}

/** Client-side Smart Auto-Reflow mirroring backend scheduler.reflow_day_sequence. */
export function reflowDayItemsClient(
  orderedItems: ItineraryItem[],
  dayStartSeconds: number,
  pinnedItemIds: Set<number>,
): ItineraryItem[] {
  if (orderedItems.length === 0) return []

  const isPinned = (item: ItineraryItem) => item.item_id > 0 && pinnedItemIds.has(item.item_id)
  const firstPinnedIdx = orderedItems.findIndex(isPinned)

  let cursor = dayStartSeconds
  if (firstPinnedIdx > 0) {
    const anchor = orderedItems[firstPinnedIdx]
    const anchorStart = parseTimeSeconds(anchor.start_time)
    const prefix = orderedItems.slice(0, firstPinnedIdx)
    let span = prefix.reduce((sum, it) => sum + it.attraction.visit_duration_min * 60, 0)
    const chain = [...prefix, anchor]
    for (let i = 0; i < chain.length - 1; i += 1) {
      span += estimateGapSeconds(chain[i], chain[i + 1])
    }
    if (cursor + span > anchorStart) {
      cursor = Math.max(0, anchorStart - span)
    }
  }

  let previous: ItineraryItem | null = null
  const reflowed: ItineraryItem[] = []
  for (const item of orderedItems) {
    const durationMin = item.attraction.visit_duration_min
    let startSec: number
    if (isPinned(item)) {
      startSec = clampStartSeconds(parseTimeSeconds(item.start_time), durationMin)
    } else if (previous) {
      const prevEnd = parseTimeSeconds(previous.end_time)
      startSec = clampStartSeconds(Math.max(cursor, prevEnd + estimateGapSeconds(previous, item)), durationMin)
    } else {
      startSec = clampStartSeconds(cursor, durationMin)
    }
    const endSec = startSec + durationMin * 60
    const updated: ItineraryItem = {
      ...item,
      start_time: formatSecondsToTime(startSec),
      end_time: formatSecondsToTime(endSec),
    }
    cursor = Math.max(cursor, endSec)
    previous = updated
    reflowed.push(updated)
  }

  return finalizeDayItems(reflowed, true)
}

/** Recompute basic client-side conflict previews before the server response returns. */
export function computeClientConflicts(days: ItineraryDay[], dayStart: string, dayEnd: string): Conflict[] {
  const conflicts: Conflict[] = []
  const winStart = parseTimeSeconds(dayStart)
  const winEnd = parseTimeSeconds(dayEnd)

  for (const day of days) {
    const items = day.items
    if (items.length > MAX_ITEMS_PER_DAY) {
      conflicts.push({
        type: 'too_many_activities',
        item_ids: items.map((it) => it.item_id),
        message: `${items.length} activities on ${formatWeekdayDate(day.date)}; more than ${MAX_ITEMS_PER_DAY} makes the day very full.`,
      })
    }
    for (let i = 0; i < items.length; i += 1) {
      const first = items[i]
      const firstEnd = parseTimeSeconds(first.end_time)
      for (let j = i + 1; j < items.length; j += 1) {
        const second = items[j]
        if (parseTimeSeconds(second.start_time) < firstEnd) {
          conflicts.push({
            type: 'overlap',
            item_ids: [first.item_id, second.item_id],
            message: `${first.attraction.name} and ${second.attraction.name} overlap on ${formatWeekdayDate(day.date)}.`,
          })
        }
      }
    }
    for (const item of items) {
      const startSec = parseTimeSeconds(item.start_time)
      const endSec = parseTimeSeconds(item.end_time)
      const hours = item.attraction.opening_hours
      if (hours) {
        const openSec = parseTimeSeconds(hours.open_time)
        const closeSec = parseTimeSeconds(hours.close_time)
        if (startSec < openSec || endSec > closeSec) {
          conflicts.push({
            type: 'outside_opening_hours',
            item_ids: [item.item_id],
            message: `${item.attraction.name} is open ${formatTime(hours.open_time)}-${formatTime(hours.close_time)}, but the visit is ${formatTime(item.start_time)}-${formatTime(item.end_time)}.`,
          })
        }
      }
      if (startSec < winStart || endSec > winEnd) {
        conflicts.push({
          type: 'outside_day_window',
          item_ids: [item.item_id],
          message: `${item.attraction.name} is planned ${formatTime(item.start_time)}-${formatTime(item.end_time)} on ${formatWeekdayDate(day.date)}, outside the planned day ${formatTime(dayStart)}-${formatTime(dayEnd)}.`,
        })
      }
    }
  }
  return conflicts
}

function withRecalculatedConflicts(itinerary: Itinerary, days: ItineraryDay[]): Itinerary {
  return {
    ...itinerary,
    days,
    conflicts: computeClientConflicts(
      days,
      itinerary.generation_input.day_start_time ?? DEFAULT_DAY_START,
      itinerary.generation_input.day_end_time ?? DEFAULT_DAY_END,
    ),
  }
}

/** Collect positive server item_ids present in an authoritative Itinerary snapshot. */
export function collectItineraryItemIds(itinerary: Itinerary | undefined): Set<number> {
  const ids = new Set<number>()
  if (!itinerary) return ids
  for (const day of itinerary.days) {
    for (const item of day.items) {
      if (item.item_id > 0) ids.add(item.item_id)
    }
  }
  return ids
}

/** Build a backend ScheduleSaveRequest from an optimistic Itinerary state. */
export function buildScheduleRequest(
  itinerary: Itinerary,
  expectedVersion: number,
  autoReflowDays: string[] = [],
  movedItemIds: number[] = [],
  activeServerItemIds?: ReadonlySet<number>,
): ScheduleSaveRequest {
  const isKnownServerId = (id: number) =>
    id > 0 && (activeServerItemIds === undefined || activeServerItemIds.has(id))
  return {
    expected_version: expectedVersion,
    auto_reflow_days: autoReflowDays,
    moved_item_ids: movedItemIds.filter(isKnownServerId),
    days: itinerary.days.map((day) => ({
      date: day.date,
      items: day.items.map((item) => ({
        item_id: isKnownServerId(item.item_id) ? item.item_id : null,
        attraction_id: item.attraction.attraction_id,
        start_time: item.start_time,
        visit_duration_min: item.attraction.visit_duration_min,
        priority: item.priority,
        locked: item.locked,
      })),
    })),
  }
}

export interface OptimisticMutation {
  itinerary: Itinerary
  autoReflowDays: string[]
  movedItemIds: number[]
}

/** Drag or keyboard-move an item to targetDay at targetIndex (0..items.length) and Smart Auto-Reflow. */
export function moveStopOptimistic(
  itinerary: Itinerary,
  itemId: number,
  targetDay: string,
  targetIndex: number,
): OptimisticMutation | null {
  let sourceDayDate: string | null = null
  let sourceIndex = -1
  let movingItem: ItineraryItem | null = null

  for (const day of itinerary.days) {
    const idx = day.items.findIndex((it) => it.item_id === itemId)
    if (idx !== -1) {
      sourceDayDate = day.date
      sourceIndex = idx
      movingItem = day.items[idx]
      break
    }
  }
  if (!movingItem || !sourceDayDate) return null

  const dayStartSec = parseTimeSeconds(itinerary.generation_input.day_start_time ?? DEFAULT_DAY_START)
  const touchedDays = new Set<string>([sourceDayDate, targetDay])

  const nextDays: ItineraryDay[] = itinerary.days.map((day) => {
    if (day.date !== sourceDayDate && day.date !== targetDay) {
      return day
    }
    const withoutMoved = day.items.filter((it) => it.item_id !== itemId)
    if (day.date !== targetDay) {
      const pinned = new Set(withoutMoved.filter((it) => it.locked).map((it) => it.item_id))
      return {
        ...day,
        items: reflowDayItemsClient(withoutMoved, dayStartSec, pinned),
      }
    }
    const adjustedIndex =
      sourceDayDate === targetDay && sourceIndex < targetIndex
        ? Math.max(0, Math.min(withoutMoved.length, targetIndex - 1))
        : Math.max(0, Math.min(withoutMoved.length, targetIndex))
    if (sourceDayDate === targetDay && adjustedIndex === sourceIndex) {
      return day
    }
    const nextOrder = [
      ...withoutMoved.slice(0, adjustedIndex),
      movingItem,
      ...withoutMoved.slice(adjustedIndex),
    ]
    const pinned = new Set(
      withoutMoved.filter((it) => it.locked && it.item_id !== itemId).map((it) => it.item_id),
    )
    return {
      ...day,
      items: reflowDayItemsClient(nextOrder, dayStartSec, pinned),
    }
  })

  // Check if nothing moved
  const unchanged = nextDays.every((day, idx) => day === itinerary.days[idx])
  if (unchanged) return null

  return {
    itinerary: withRecalculatedConflicts(itinerary, nextDays),
    autoReflowDays: Array.from(touchedDays),
    movedItemIds: [itemId],
  }
}

/** Nudge a stop's start time by deltaMinutes (e.g. -15 or +15), keeping its stay duration. */
export function nudgeStopTimeOptimistic(
  itinerary: Itinerary,
  itemId: number,
  deltaMinutes: number,
): OptimisticMutation | null {
  let changed = false
  const nextDays = itinerary.days.map((day) => {
    const idx = day.items.findIndex((it) => it.item_id === itemId)
    if (idx === -1) return day
    const target = day.items[idx]
    const durationMin = target.attraction.visit_duration_min
    const curStart = parseTimeSeconds(target.start_time)
    const nextStart = clampStartSeconds(curStart + deltaMinutes * 60, durationMin)
    if (nextStart === curStart) return day
    changed = true
    const updated: ItineraryItem = {
      ...target,
      start_time: formatSecondsToTime(nextStart),
      end_time: formatSecondsToTime(nextStart + durationMin * 60),
    }
    const items = [...day.items]
    items[idx] = updated
    return { ...day, items: finalizeDayItems(items, true) }
  })

  if (!changed) return null
  return {
    itinerary: withRecalculatedConflicts(itinerary, nextDays),
    autoReflowDays: [],
    movedItemIds: [],
  }
}

/** Set an exact "HH:MM:SS" start time on a stop. */
export function setStopStartTimeOptimistic(
  itinerary: Itinerary,
  itemId: number,
  newStartTime: string,
): OptimisticMutation | null {
  let changed = false
  const nextDays = itinerary.days.map((day) => {
    const idx = day.items.findIndex((it) => it.item_id === itemId)
    if (idx === -1) return day
    const target = day.items[idx]
    const durationMin = target.attraction.visit_duration_min
    const nextStart = clampStartSeconds(parseTimeSeconds(newStartTime), durationMin)
    if (nextStart === parseTimeSeconds(target.start_time)) return day
    changed = true
    const updated: ItineraryItem = {
      ...target,
      start_time: formatSecondsToTime(nextStart),
      end_time: formatSecondsToTime(nextStart + durationMin * 60),
    }
    const items = [...day.items]
    items[idx] = updated
    return { ...day, items: finalizeDayItems(items, true) }
  })
  if (!changed) return null
  return {
    itinerary: withRecalculatedConflicts(itinerary, nextDays),
    autoReflowDays: [],
    movedItemIds: [],
  }
}

/** Adjust a stop's visit duration in minutes (clamped 15..720). */
export function adjustStopDurationOptimistic(
  itinerary: Itinerary,
  itemId: number,
  nextDurationRaw: number,
): OptimisticMutation | null {
  const nextDuration = Math.max(MIN_DURATION_MIN, Math.min(MAX_DURATION_MIN, Math.round(nextDurationRaw)))
  let changed = false
  const nextDays = itinerary.days.map((day) => {
    const idx = day.items.findIndex((it) => it.item_id === itemId)
    if (idx === -1) return day
    const target = day.items[idx]
    if (target.attraction.visit_duration_min === nextDuration) return day
    changed = true
    const startSec = clampStartSeconds(parseTimeSeconds(target.start_time), nextDuration)
    const nowIso = new Date().toISOString()
    const updated: ItineraryItem = {
      ...target,
      start_time: formatSecondsToTime(startSec),
      end_time: formatSecondsToTime(startSec + nextDuration * 60),
      attraction: {
        ...target.attraction,
        visit_duration_min: nextDuration,
        visit_duration_estimate: {
          minutes: nextDuration,
          is_estimate: true,
          source: 'User-adjusted visit duration',
          retrieved_at: nowIso,
        },
      },
    }
    const items = [...day.items]
    items[idx] = updated
    return { ...day, items: finalizeDayItems(items, true) }
  })
  if (!changed) return null
  return {
    itinerary: withRecalculatedConflicts(itinerary, nextDays),
    autoReflowDays: [],
    movedItemIds: [],
  }
}

/** Toggle lock or change priority on a scheduled stop. */
export function patchStopMetaOptimistic(
  itinerary: Itinerary,
  itemId: number,
  patch: { locked?: boolean; priority?: ItineraryItem['priority'] },
): OptimisticMutation | null {
  let changed = false
  const nextDays = itinerary.days.map((day) => {
    const idx = day.items.findIndex((it) => it.item_id === itemId)
    if (idx === -1) return day
    const target = day.items[idx]
    const nextLocked = patch.locked ?? target.locked
    const nextPriority = patch.priority ?? target.priority
    if (nextLocked === target.locked && nextPriority === target.priority) return day
    changed = true
    const items = [...day.items]
    items[idx] = { ...target, locked: nextLocked, priority: nextPriority }
    return { ...day, items }
  })
  if (!changed) return null
  return {
    itinerary: { ...itinerary, days: nextDays },
    autoReflowDays: [],
    movedItemIds: [],
  }
}

/** Remove one stop optimistically. */
export function removeStopOptimistic(
  itinerary: Itinerary,
  itemId: number,
): (OptimisticMutation & { removedItem: ItineraryItem; removedDay: string }) | null {
  let removedItem: ItineraryItem | null = null
  let removedDay = ''
  const nextDays = itinerary.days.map((day) => {
    const found = day.items.find((it) => it.item_id === itemId)
    if (!found) return day
    removedItem = found
    removedDay = day.date
    const remaining = day.items.filter((it) => it.item_id !== itemId)
    return { ...day, items: finalizeDayItems(remaining, false) }
  })
  if (!removedItem) return null
  return {
    itinerary: withRecalculatedConflicts(itinerary, nextDays),
    autoReflowDays: [],
    movedItemIds: [],
    removedItem,
    removedDay,
  }
}

/** Insert a catalog attraction or custom place onto targetDay (appended or at index) and auto-reflow. */
export function insertPlaceOptimistic(
  itinerary: Itinerary,
  attraction: Attraction,
  targetDay: string,
  options?: {
    insertIndex?: number
    priority?: ItineraryItem['priority']
    locked?: boolean
    durationMin?: number
  },
): OptimisticMutation & { insertedItemId: number } {
  const tempId = allocateOptimisticItemId()
  const durationMin = options?.durationMin ?? attraction.visit_duration_min
  const dayStartSec = parseTimeSeconds(itinerary.generation_input.day_start_time ?? DEFAULT_DAY_START)
  const startSec = clampStartSeconds(dayStartSec, durationMin)

  const newItem: ItineraryItem = {
    item_id: tempId,
    attraction:
      durationMin === attraction.visit_duration_min
        ? attraction
        : {
            ...attraction,
            visit_duration_min: durationMin,
            visit_duration_estimate: {
              minutes: durationMin,
              is_estimate: true,
              source: 'User-adjusted visit duration',
              retrieved_at: new Date().toISOString(),
            },
          },
    start_time: formatSecondsToTime(startSec),
    end_time: formatSecondsToTime(startSec + durationMin * 60),
    travel_time_from_previous_min: null,
    travel_time_status: 'not_applicable',
    travel_time_source: null,
    travel_time_estimate: null,
    priority: options?.priority ?? 'medium',
    locked: options?.locked ?? true,
    reminders: [],
    reminder_notes: [],
  }

  const nextDays = itinerary.days.map((day) => {
    if (day.date !== targetDay) return day
    const insertIdx =
      options?.insertIndex !== undefined
        ? Math.max(0, Math.min(day.items.length, options.insertIndex))
        : day.items.length
    const nextOrder = [
      ...day.items.slice(0, insertIdx),
      newItem,
      ...day.items.slice(insertIdx),
    ]
    const pinned = new Set(day.items.filter((it) => it.locked).map((it) => it.item_id))
    return {
      ...day,
      items: reflowDayItemsClient(nextOrder, dayStartSec, pinned),
    }
  })

  const nextUnscheduled = itinerary.unscheduled.filter(
    (entry) => entry.attraction.attraction_id !== attraction.attraction_id,
  )

  return {
    itinerary: {
      ...withRecalculatedConflicts(itinerary, nextDays),
      unscheduled: nextUnscheduled,
    },
    autoReflowDays: [targetDay],
    movedItemIds: [],
    insertedItemId: tempId,
  }
}
