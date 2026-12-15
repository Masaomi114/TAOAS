import type { AnalyzeRequest } from '../../api/client'

/**
 * POST /api/destination/analyze body for a trip: only the two factors scored
 * from the attraction catalogue. `culturePercent` is 0–100; nature gets the
 * rest, so the weights always add up to 1.
 */
export function analyzeRequest(tripId: number, culturePercent: number): AnalyzeRequest {
  return {
    trip_id: tripId,
    factors: [
      { name: 'cultural_sites', weight: culturePercent / 100 },
      { name: 'natural_attractions', weight: (100 - culturePercent) / 100 },
    ],
  }
}

