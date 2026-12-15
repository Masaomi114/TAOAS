/**
 * The Malaysian destinations a trip can go to, for the destination picker,
 * the trip form and checking what the assistant suggests.
 *
 * Grouped by the 13 states and 3 federal territories; a state can be chosen
 * too. Each entry has one standard name (sent to the backend) and optional
 * aliases that only help filtering. The list matches the backend's
 * DESTINATION_TIMEZONES (trips) and DESTINATION_AREAS (itinerary) keys; a
 * test checks the counts. It is data only: nothing here calls the backend.
 *
 * The origin of a trip is not limited to this list.
 */

export interface MalaysiaDestination {
  /** Standard name, e.g. "George Town". This is what a trip stores. */
  name: string
  /** Other names that find it, e.g. "Georgetown". Never stored. */
  aliases: string[]
  /** The state or federal territory it belongs to (itself for a state). */
  region: string
  /** True for a state or federal territory. */
  isRegion: boolean
}

export interface MalaysiaRegion {
  /** The state or federal territory as a destination. */
  destination: MalaysiaDestination
  /** Places inside it, in catalogue order. */
  places: MalaysiaDestination[]
}

/** [state name, state aliases, [place name, place aliases][]] */
type RegionRow = [string, string[], [string, string[]][]]

const CATALOGUE: RegionRow[] = [
  ['Johor', [], [['Johor Bahru', ['JB']], ['Desaru', []], ['Mersing', []]]],
  ['Kedah', [], [['Alor Setar', ['Alor Star']], ['Langkawi', ['Pulau Langkawi']]]],
  ['Kelantan', [], [['Kota Bharu', []]]],
  ['Melaka', ['Malacca'], [['Melaka City', ['Malacca City']]]],
  ['Negeri Sembilan', ['Negri Sembilan'], [['Seremban', []], ['Port Dickson', []]]],
  [
    'Pahang',
    [],
    [
      ['Kuantan', []],
      ['Cameron Highlands', []],
      ['Genting Highlands', []],
      ["Fraser's Hill", ['Frasers Hill', 'Bukit Fraser']],
      ['Tioman', ['Pulau Tioman', 'Tioman Island']],
      ['Taman Negara', []],
    ],
  ],
  [
    'Penang',
    ['Pulau Pinang'],
    [
      ['Penang Island', []],
      ['George Town', ['Georgetown']],
      ['Batu Ferringhi', []],
      ['Teluk Bahang', []],
      ['Tanjung Bungah', []],
      ['Tanjung Tokong', []],
      ['Gurney Drive', []],
      ['Pulau Tikus', []],
      ['Air Itam', ['Ayer Itam']],
      ['Gelugor', []],
      ['Balik Pulau', []],
      ['Bayan Lepas', []],
      ['Batu Maung', []],
      ['Butterworth', []],
      ['Seberang Perai', []],
    ],
  ],
  ['Perak', [], [['Ipoh', []], ['Taiping', []], ['Pangkor', ['Pulau Pangkor', 'Pangkor Island']]]],
  ['Perlis', [], [['Kangar', []]]],
  ['Sabah', [], [['Kota Kinabalu', ['KK']], ['Kundasang', []], ['Ranau', []], ['Sandakan', []], ['Semporna', []]]],
  ['Sarawak', [], [['Kuching', []], ['Miri', []], ['Bintulu', []], ['Mulu', []]]],
  [
    'Selangor',
    [],
    [['Shah Alam', []], ['Petaling Jaya', []], ['Klang', []], ['Batu Caves', []], ['Kuala Selangor', []]],
  ],
  [
    'Terengganu',
    ['Trengganu'],
    [
      ['Kuala Terengganu', []],
      ['Redang', ['Pulau Redang', 'Redang Island']],
      ['Perhentian', ['Pulau Perhentian', 'Perhentian Islands']],
    ],
  ],
  ['Kuala Lumpur', ['KL', 'Wilayah Persekutuan Kuala Lumpur', 'Federal Territory of Kuala Lumpur'], []],
  ['Labuan', ['Wilayah Persekutuan Labuan', 'Federal Territory of Labuan'], []],
  ['Putrajaya', ['Wilayah Persekutuan Putrajaya', 'Federal Territory of Putrajaya'], []],
]

/** The 16 states and federal territories, each with its places. */
export const MALAYSIA_REGIONS: MalaysiaRegion[] = CATALOGUE.map(([region, regionAliases, places]) => ({
  destination: { name: region, aliases: regionAliases, region, isRegion: true },
  places: places.map(([name, aliases]) => ({ name, aliases, region, isRegion: false })),
}))

/** Every destination, each state followed by its places. */
export const MALAYSIA_DESTINATIONS: MalaysiaDestination[] = MALAYSIA_REGIONS.flatMap((region) => [
  region.destination,
  ...region.places,
])

/** Shown before the user types anything. */
export const QUICK_DESTINATIONS = ['Langkawi', 'Penang', 'Kuala Lumpur', 'Ipoh'] as const

/** Lower case, trimmed, inner whitespace collapsed: "  Pulau   PINANG " → "pulau pinang". */
export function normalizeDestinationText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Standard name or alias (normalised) → destination. Built once; a clash is a bug in the list. */
function buildIndex(): Map<string, MalaysiaDestination> {
  const index = new Map<string, MalaysiaDestination>()
  for (const destination of MALAYSIA_DESTINATIONS) {
    for (const text of [destination.name, ...destination.aliases]) {
      const key = normalizeDestinationText(text)
      const existing = index.get(key)
      if (existing && existing !== destination) {
        throw new Error(`Destination name "${text}" is used by both ${existing.name} and ${destination.name}.`)
      }
      index.set(key, destination)
    }
  }
  return index
}

const NAME_INDEX = buildIndex()

/** How many names and aliases the index holds (for the catalogue check). */
export const DESTINATION_NAME_COUNT = NAME_INDEX.size

/** Look up a destination by its exact standard name. */
export function findDestination(name: string): MalaysiaDestination | undefined {
  const destination = NAME_INDEX.get(normalizeDestinationText(name))
  return destination && destination.name === name ? destination : undefined
}

/** The region entry (with its places) for a state or federal territory name. */
export function findRegion(name: string): MalaysiaRegion | undefined {
  return MALAYSIA_REGIONS.find((region) => region.destination.name === name)
}

/**
 * The standard name for text that names a destination exactly, or null.
 *
 * For values from the assistant, an older hand-over or an old trip: only a
 * full match of a name or alias counts. The one tolerated extra is a final
 * ", Malaysia" ("Penang, Malaysia" → "Penang"). Text is never cut at the
 * first comma, so "Penang, Russia" is not Penang.
 */
export function resolveDestination(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null
  const text = normalizeDestinationText(raw).replace(/\s*,\s*malaysia$/, '')
  return NAME_INDEX.get(text)?.name ?? null
}

export interface DestinationMatch {
  destination: MalaysiaDestination
  /** The alias that matched, when the standard name did not. */
  matchedAlias: string | null
}

type MatchLevel = 0 | 1 | 2 | 3

/** 0 exact, 1 starts with, 2 a word starts with, 3 contains; null for no match. */
function matchLevel(text: string, query: string): MatchLevel | null {
  const value = normalizeDestinationText(text)
  if (value === query) return 0
  if (value.startsWith(query)) return 1
  if (value.split(/[\s'-]+/).some((word) => word.startsWith(query))) return 2
  if (value.includes(query)) return 3
  return null
}

/**
 * Destinations that match what the user typed, best first.
 *
 * - An exact standard name or alias returns only that destination ("KL" is
 *   Kuala Lumpur, not also Klang).
 * - Otherwise: names that start with the text, then names with a word that
 *   starts with it, then names that contain it. Each destination appears once,
 *   and within a level the catalogue order is kept.
 * - With `region`, only that state or territory and its places.
 * - Empty text returns nothing: the picker then shows its quick choices.
 * - Anything outside Malaysia's list returns nothing, never a guess.
 */
export function searchDestinations(raw: string, region?: string): DestinationMatch[] {
  const query = normalizeDestinationText(raw)
  if (query === '') return []
  const pool = region ? MALAYSIA_DESTINATIONS.filter((destination) => destination.region === region) : MALAYSIA_DESTINATIONS

  const exact = NAME_INDEX.get(query)
  if (exact && pool.includes(exact)) {
    const matchedAlias = exact.aliases.find((alias) => normalizeDestinationText(alias) === query) ?? null
    return [{ destination: exact, matchedAlias }]
  }

  const levels: DestinationMatch[][] = [[], [], [], []]
  for (const destination of pool) {
    let best: { level: MatchLevel; alias: string | null } | null = null
    for (const text of [destination.name, ...destination.aliases]) {
      const level = matchLevel(text, query)
      if (level !== null && (best === null || level < best.level)) {
        best = { level, alias: text === destination.name ? null : text }
      }
    }
    if (best) levels[best.level].push({ destination, matchedAlias: best.alias })
  }
  return levels.flat()
}

/** The matching destinations themselves (see searchDestinations). */
export function filterDestinations(raw: string, region?: string): MalaysiaDestination[] {
  return searchDestinations(raw, region).map((match) => match.destination)
}
