import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/client'
import { saveErrorMessage, withSeconds } from './labels'

describe('saveErrorMessage', () => {
  it('explains version conflicts', () => {
    const error = new ApiError('Itinerary version conflict', 409, 'server')
    expect(saveErrorMessage(error)).toContain('changed in another window')
  })

  it('turns move validation errors into plain sentences', () => {
    const lateStart = new ApiError('Please check the form.', 422, 'validation', {
      start_time: ['the visit would end after midnight; choose an earlier start_time'],
    })
    expect(saveErrorMessage(lateStart)).toBe('The visit would end after midnight. Choose an earlier start time.')
    const badDay = new ApiError('Please check the form.', 422, 'validation', { day: ['day must be within the trip dates'] })
    expect(saveErrorMessage(badDay)).toBe('Choose a day within the trip dates.')
  })

  it('falls back to a general message for unknown failures', () => {
    expect(saveErrorMessage(new Error('boom'))).toBe('Could not save the itinerary. Please try again.')
  })
})

describe('withSeconds', () => {
  it('adds seconds only when missing', () => {
    expect(withSeconds('08:15')).toBe('08:15:00')
    expect(withSeconds('08:15:00')).toBe('08:15:00')
  })
})
