import { describe, expect, it } from 'vitest'
import {
  DESTINATION_NAME_COUNT,
  MALAYSIA_DESTINATIONS,
  MALAYSIA_REGIONS,
  QUICK_DESTINATIONS,
  filterDestinations,
  findDestination,
  findRegion,
  normalizeDestinationText,
  resolveDestination,
  searchDestinations,
} from './malaysiaDestinations'

const names = (raw: string, region?: string) => filterDestinations(raw, region).map((destination) => destination.name)

describe('the catalogue', () => {
  it('has 13 states, 3 federal territories, 67 standard names and 28 aliases', () => {
    expect(MALAYSIA_REGIONS).toHaveLength(16)
    expect(MALAYSIA_DESTINATIONS).toHaveLength(67)
    const aliasCount = MALAYSIA_DESTINATIONS.reduce((count, destination) => count + destination.aliases.length, 0)
    expect(aliasCount).toBe(28)
    // 95 distinct names, the same count as the backend's DESTINATION_TIMEZONES and DESTINATION_AREAS.
    expect(DESTINATION_NAME_COUNT).toBe(95)
  })

  it('offers the four quick choices from the list', () => {
    for (const name of QUICK_DESTINATIONS) expect(findDestination(name)).toBeDefined()
  })

  it('groups places under their state', () => {
    expect(findRegion('Perak')?.places.map((place) => place.name)).toEqual(['Ipoh', 'Taiping', 'Pangkor'])
    expect(findRegion('Kuala Lumpur')?.places).toEqual([])
    expect(findDestination('George Town')?.region).toBe('Penang')
  })
})

describe('normalizeDestinationText', () => {
  it('trims, collapses spaces and ignores case', () => {
    expect(normalizeDestinationText('  Pulau   PINANG ')).toBe('pulau pinang')
  })
})

describe('resolveDestination', () => {
  it('accepts standard names and aliases, returning the standard name', () => {
    expect(resolveDestination('Penang')).toBe('Penang')
    expect(resolveDestination('pulau pinang')).toBe('Penang')
    expect(resolveDestination('Georgetown')).toBe('George Town')
    expect(resolveDestination('KL')).toBe('Kuala Lumpur')
    expect(resolveDestination("frasers hill")).toBe("Fraser's Hill")
  })

  it('tolerates only a final ", Malaysia"', () => {
    expect(resolveDestination('Penang, Malaysia')).toBe('Penang')
    expect(resolveDestination('George Town , malaysia')).toBe('George Town')
    expect(resolveDestination('Penang, Russia')).toBeNull()
    expect(resolveDestination('George Town, Penang')).toBeNull()
  })

  it('rejects partial names, other countries and empty values', () => {
    expect(resolveDestination('Pen')).toBeNull()
    expect(resolveDestination('Russia')).toBeNull()
    expect(resolveDestination('Ukraine')).toBeNull()
    expect(resolveDestination('')).toBeNull()
    expect(resolveDestination(null)).toBeNull()
    expect(resolveDestination(undefined)).toBeNull()
  })
})

describe('filterDestinations', () => {
  it('returns only the exact match when the text is a name or alias', () => {
    expect(names('KL')).toEqual(['Kuala Lumpur'])
    expect(names('kk')).toEqual(['Kota Kinabalu'])
    expect(names('Pulau Pinang')).toEqual(['Penang'])
    expect(names('Georgetown')).toEqual(['George Town'])
  })

  it('finds partial names, best matches first', () => {
    expect(names('Kla')).toEqual(['Klang'])
    // "Penang" and "Penang Island" start with it; nothing else contains it.
    expect(names('pena')).toEqual(['Penang', 'Penang Island'])
    // Names starting with "Kuala" come before names that only contain it.
    expect(names('kuala').slice(0, 3)).toEqual(['Kuala Selangor', 'Kuala Terengganu', 'Kuala Lumpur'])
  })

  it('reports which alias matched', () => {
    const [match] = searchDestinations('Bukit')
    expect(match.destination.name).toBe("Fraser's Hill")
    expect(match.matchedAlias).toBe('Bukit Fraser')
  })

  it('lists each destination once', () => {
    // "Tioman" matches the name and two aliases.
    expect(names('tioman')).toEqual(['Tioman'])
    // Names starting with "Pulau" first, then "Balik Pulau" (a later word).
    expect(names('pulau')).toEqual([
      'Langkawi',
      'Tioman',
      'Penang',
      'Pulau Tikus',
      'Pangkor',
      'Redang',
      'Perhentian',
      'Balik Pulau',
    ])
  })

  it('finds nothing outside Malaysia or for empty text', () => {
    expect(names('Russia')).toEqual([])
    expect(names('Ukraine')).toEqual([])
    expect(names('Penang, Russia')).toEqual([])
    expect(names('   ')).toEqual([])
  })

  it('can stay within one state', () => {
    expect(names('ta', 'Perak')).toEqual(['Taiping'])
    expect(names('KL', 'Perak')).toEqual([])
  })
})
