import { describe, expect, it } from 'vitest'
import type { TripRead } from '../../api/client'
import {
  adjustStopDurationOptimistic,
  buildEmptyItineraryShell,
  buildScheduleRequest,
  collectItineraryItemIds,
  insertPlaceOptimistic,
  moveStopOptimistic,
  nudgeStopTimeOptimistic,
  patchStopMetaOptimistic,
  removeStopOptimistic,
} from './clientReflow'
import { makeAttraction, makeItem, makeItinerary } from './testData'

const sampleTrip: TripRead = {
  id: 7,
  user_id: 1,
  origin: 'Kuala Lumpur',
  destination: 'Penang',
  start_date: '2026-11-20',
  end_date: '2026-11-22',
  travellers: 2,
  budget: 1200,
  currency: 'MYR',
  interests: ['food'],
  request_text: null,
  created_at: '2026-10-30T07:00:00Z',
  updated_at: '2026-10-30T07:00:00Z',
}

describe('clientReflow optimistic schedule engine', () => {
  it('builds an empty multi-day shell and inserts a custom place with negative optimistic ID', () => {
    const shell = buildEmptyItineraryShell(sampleTrip)
    expect(shell.days.map((d) => d.date)).toEqual(['2026-11-20', '2026-11-21', '2026-11-22'])

    const customPlace = makeAttraction('custom-1', 'Gurney Hawker', 'market', {
      is_custom: true,
      coordinates_status: 'unavailable',
      lat: null,
      lng: null,
      visit_duration_min: 60,
    })
    const inserted = insertPlaceOptimistic(shell, customPlace, '2026-11-21')
    expect(inserted.insertedItemId).toBeLessThan(0)
    expect(inserted.itinerary.days[1].items).toHaveLength(1)
    expect(inserted.itinerary.days[1].items[0].start_time).toBe('09:00:00')
    expect(inserted.itinerary.days[1].items[0].end_time).toBe('10:00:00')

    // Negative optimistic IDs serialize to null so the backend allocates a fresh item_id
    const req = buildScheduleRequest(inserted.itinerary, 0, inserted.autoReflowDays)
    expect(req.expected_version).toBe(0)
    expect(req.days[1].items[0].item_id).toBeNull()
    expect(req.days[1].items[0].attraction_id).toBe('custom-1')
  })

  it('auto-reflows stops when moved across or within days while keeping unmoved locks fixed', () => {
    const stopA = makeItem({
      item_id: 10,
      start_time: '10:30:00',
      end_time: '12:00:00',
      locked: true,
      attraction: makeAttraction('khoo-kongsi', 'Khoo Kongsi', 'historical'),
    })
    const stopB = makeItem({
      item_id: 11,
      start_time: '13:00:00',
      end_time: '14:00:00',
      locked: false,
      attraction: makeAttraction('chew-jetty', 'Chew Jetty', 'cultural', { visit_duration_min: 60 }),
    })
    const base = makeItinerary({ items: [stopA, stopB] })

    // Drag stopB above locked stopA (index 0): stopA stays at 10:30, stopB shifts earlier
    const reordered = moveStopOptimistic(base, 11, '2026-11-20', 0)
    expect(reordered).not.toBeNull()
    const day1 = reordered!.itinerary.days[0].items
    expect(day1.map((it) => it.item_id)).toEqual([11, 10])
    expect(day1[1].start_time).toBe('10:30:00')
    expect(day1[0].start_time < day1[1].start_time).toBe(true)

    // Move locked stopA actively to Day 2
    const crossDay = moveStopOptimistic(reordered!.itinerary, 10, '2026-11-21', 0)
    expect(crossDay).not.toBeNull()
    expect(crossDay!.itinerary.days[1].items.map((it) => it.item_id)).toEqual([10])
    expect(crossDay!.itinerary.days[1].items[0].start_time).toBe('09:00:00')
  })

  it('nudges start time, resizes duration, updates lock/priority, and removes stops', () => {
    const base = makeItinerary({
      items: [
        makeItem({
          item_id: 5,
          start_time: '09:00:00',
          end_time: '10:30:00',
          locked: false,
          priority: 'medium',
        }),
      ],
    })

    const nudged = nudgeStopTimeOptimistic(base, 5, 15)!
    expect(nudged.itinerary.days[0].items[0].start_time).toBe('09:15:00')
    expect(nudged.itinerary.days[0].items[0].end_time).toBe('10:45:00')

    const resized = adjustStopDurationOptimistic(nudged.itinerary, 5, 60)!
    expect(resized.itinerary.days[0].items[0].attraction.visit_duration_min).toBe(60)
    expect(resized.itinerary.days[0].items[0].end_time).toBe('10:15:00')

    const locked = patchStopMetaOptimistic(resized.itinerary, 5, { locked: true, priority: 'high' })!
    expect(locked.itinerary.days[0].items[0].locked).toBe(true)
    expect(locked.itinerary.days[0].items[0].priority).toBe('high')

    const removed = removeStopOptimistic(locked.itinerary, 5)!
    expect(removed.removedItem.item_id).toBe(5)
    expect(removed.itinerary.days[0].items).toHaveLength(0)

    // Restoring locked.itinerary via Undo against server version where item 5 was deleted serializes item_id as null
    const serverAfterDeleteIds = collectItineraryItemIds(removed.itinerary)
    const undoReq = buildScheduleRequest(locked.itinerary, 2, [], [], serverAfterDeleteIds)
    expect(undoReq.days[0].items[0].item_id).toBeNull()
    expect(undoReq.days[0].items[0].attraction_id).toBe('chowrasta-market')
  })
})
