import { describe, expect, it } from 'vitest'
import { tripInfoToDraftValues } from './tripInfoDraft'

describe('tripInfoToDraftValues', () => {
  it('turns TripCreate fields into draft text values', () => {
    expect(
      tripInfoToDraftValues({
        origin: ' Kuala Lumpur ',
        destination: 'Pulau Pinang',
        start_date: '2026-12-18',
        end_date: '2026-12-20',
        travellers: 2,
        budget: 0,
        currency: 'myr',
        interests: ['food', ' heritage ', ''],
        request_text: 'Night markets',
      }),
    ).toEqual({
      origin: 'Kuala Lumpur',
      destination: 'Pulau Pinang',
      start_date: '2026-12-18',
      end_date: '2026-12-20',
      travellers: '2',
      budget: '0',
      currency: 'MYR',
      interests: 'food, heritage',
      request_text: 'Night markets',
    })
  })

  it('drops other keys and values of the wrong shape instead of guessing', () => {
    expect(
      tripInfoToDraftValues({
        id: 9,
        user_id: 3,
        created_at: '2026-12-15T00:00:00Z',
        nationality_country: 'Malaysia',
        start_date: '2026-02-31',
        end_date: 'next Friday',
        travellers: 1.5,
        budget: -10,
        currency: 'Ringgit',
        interests: 'food',
        origin: '   ',
        destination: null,
      }),
    ).toEqual({})
  })

  it('accepts nothing that is not an object', () => {
    expect(tripInfoToDraftValues(undefined)).toEqual({})
    expect(tripInfoToDraftValues('Penang')).toEqual({})
    expect(tripInfoToDraftValues(['Penang'])).toEqual({})
  })
})
