/**
 * The trip draft: what the travel assistant and the "Plan by hand" form fill
 * in together before a trip is created.
 *
 * Pure functions only. Every change returns a new draft; nothing here talks
 * to the backend or the router. pages/TripDraftProvider.tsx keeps the drafts
 * in memory for the signed-in account.
 *
 * Rules:
 * - Values are kept as text, exactly as on the trip form. An empty budget ("")
 *   is not the same as a budget the user typed as "0".
 * - Every field remembers who set it last: "default" (travellers 1, MYR),
 *   "assistant" or "manual", and the draft revision at that moment.
 * - The assistant only fills empty fields, replaceable defaults, or its own
 *   earlier values. It never overwrites what the user typed or cleared; a
 *   different value for such a field becomes a suggestion the user must accept.
 * - A reply written before the draft was cleared, or older than the field's
 *   current assistant value, is ignored.
 * - Dates that contradict each other are reported, never swapped.
 * - Once a draft is consumed (its trip was created), nothing changes it again.
 */

/** The draft fields, in the order of the trip form. */
export const DRAFT_FIELDS = [
  'origin',
  'destination',
  'start_date',
  'end_date',
  'travellers',
  'budget',
  'currency',
  'interests',
  'request_text',
] as const

export type DraftField = (typeof DRAFT_FIELDS)[number]

/** All values as text: dates "YYYY-MM-DD", interests "food, heritage". */
export type DraftValues = Record<DraftField, string>

/** Who set a field last. */
export type FieldSource = 'default' | 'assistant' | 'manual'

export interface FieldMeta {
  source: FieldSource
  /** The draft revision when the field last changed (0 = never). */
  seq: number
}

export interface TripDraft {
  id: string
  /** The account that owns the draft (useCurrentUser().id). */
  ownerId: number
  values: DraftValues
  meta: Record<DraftField, FieldMeta>
  /** The catalogue name the user picked, or null while the destination is free text. */
  selectedDestination: string | null
  /** Goes up by one on every change. */
  revision: number
  /** Changes before this revision were cleared; older assistant replies are ignored. */
  clearedAt: number
  /** Assistant values that differ from what the user typed, waiting for a decision. */
  suggestions: Partial<DraftValues>
  /** True once the trip was created from this draft. */
  consumed: boolean
}

/** Starting values: one traveller and Malaysian ringgit, both replaceable. */
export const DEFAULT_DRAFT_VALUES: DraftValues = {
  origin: '',
  destination: '',
  start_date: '',
  end_date: '',
  travellers: '1',
  budget: '',
  currency: 'MYR',
  interests: '',
  request_text: '',
}

function freshMeta(): Record<DraftField, FieldMeta> {
  const meta = {} as Record<DraftField, FieldMeta>
  for (const field of DRAFT_FIELDS) meta[field] = { source: 'default', seq: 0 }
  return meta
}

/** A new, empty draft. */
export function createDraft(id: string, ownerId: number): TripDraft {
  return {
    id,
    ownerId,
    values: { ...DEFAULT_DRAFT_VALUES },
    meta: freshMeta(),
    selectedDestination: null,
    revision: 0,
    clearedAt: 0,
    suggestions: {},
    consumed: false,
  }
}

function withoutSuggestion(suggestions: Partial<DraftValues>, field: DraftField): Partial<DraftValues> {
  const rest = { ...suggestions }
  delete rest[field]
  return rest
}

/** The user typed or cleared a field. Clearing counts as a manual value. */
export function setManual(draft: TripDraft, field: DraftField, value: string): TripDraft {
  if (draft.consumed) return draft
  const revision = draft.revision + 1
  return {
    ...draft,
    values: { ...draft.values, [field]: value },
    meta: { ...draft.meta, [field]: { source: 'manual', seq: revision } },
    // Typing a destination by hand is not a catalogue choice.
    selectedDestination: field === 'destination' ? null : draft.selectedDestination,
    suggestions: withoutSuggestion(draft.suggestions, field),
    revision,
  }
}

/** The user picked a destination from the catalogue (or cleared it with null). */
export function selectDestination(draft: TripDraft, name: string | null): TripDraft {
  if (draft.consumed) return draft
  const next = setManual(draft, 'destination', name ?? '')
  return { ...next, selectedDestination: name }
}

/**
 * Fill only the fields that are still empty and were never set by hand,
 * e.g. from a trip handed over by an older page. Returns the same draft when
 * nothing changes.
 */
export function fillEmpty(draft: TripDraft, values: Partial<DraftValues>, source: FieldSource = 'assistant'): TripDraft {
  if (draft.consumed) return draft
  let next = draft
  for (const field of DRAFT_FIELDS) {
    const value = values[field]
    if (value === undefined || value.trim() === '') continue
    if (next.values[field] !== '' || next.meta[field].source === 'manual') continue
    const revision = next.revision + 1
    next = {
      ...next,
      values: { ...next.values, [field]: value },
      meta: { ...next.meta, [field]: { source, seq: revision } },
      revision,
    }
  }
  return next
}

/**
 * Apply what the assistant understood from a reply.
 *
 * `sentAtRevision` is the draft revision when the user's message was sent.
 * A field is updated when it is empty, still a default, or an assistant value
 * not newer than that message. A field the user set by hand is kept; if the
 * assistant proposes something different, it waits in `suggestions`.
 * Empty assistant values never clear anything.
 */
export function mergeSuggestion(draft: TripDraft, values: Partial<DraftValues>, sentAtRevision: number): TripDraft {
  if (draft.consumed || sentAtRevision < draft.clearedAt) return draft
  let next = draft
  for (const field of DRAFT_FIELDS) {
    const value = values[field]
    if (value === undefined || value.trim() === '' || value === next.values[field]) continue
    const meta = next.meta[field]
    if (meta.source === 'manual') {
      next = { ...next, suggestions: { ...next.suggestions, [field]: value } }
      continue
    }
    // A newer assistant value already replaced this one: the reply is stale.
    if (meta.source === 'assistant' && meta.seq > sentAtRevision) continue
    const revision = next.revision + 1
    next = {
      ...next,
      values: { ...next.values, [field]: value },
      meta: { ...next.meta, [field]: { source: 'assistant', seq: revision } },
      selectedDestination: field === 'destination' ? null : next.selectedDestination,
      revision,
    }
  }
  return next
}

/** The user accepted a waiting suggestion: it becomes their own value. */
export function acceptSuggestion(draft: TripDraft, field: DraftField): TripDraft {
  const value = draft.suggestions[field]
  if (draft.consumed || value === undefined) return draft
  return setManual(draft, field, value)
}

/** The user turned a waiting suggestion down. */
export function dismissSuggestion(draft: TripDraft, field: DraftField): TripDraft {
  if (draft.consumed || draft.suggestions[field] === undefined) return draft
  return { ...draft, suggestions: withoutSuggestion(draft.suggestions, field) }
}

/** Start over: back to the defaults, and replies sent before now are ignored. */
export function clearDraft(draft: TripDraft): TripDraft {
  if (draft.consumed) return draft
  const revision = draft.revision + 1
  return {
    ...createDraft(draft.id, draft.ownerId),
    revision,
    clearedAt: revision,
  }
}

/** The trip was created from this draft; it is now read-only. */
export function consumeDraft(draft: TripDraft): TripDraft {
  return draft.consumed ? draft : { ...draft, consumed: true, suggestions: {} }
}

/**
 * Problems the user must fix before creating the trip. Nothing is corrected
 * silently: an end date before the start date is reported, not swapped.
 * Required fields are left to the form, which knows when to show them.
 */
export function draftErrors(values: DraftValues): Partial<Record<DraftField, string>> {
  const errors: Partial<Record<DraftField, string>> = {}
  // "YYYY-MM-DD" strings sort in date order.
  if (values.start_date !== '' && values.end_date !== '' && values.end_date < values.start_date) {
    errors.end_date = 'The end date must be on or after the start date.'
  }
  const travellers = Number(values.travellers)
  if (values.travellers.trim() !== '' && (!Number.isInteger(travellers) || travellers < 1)) {
    errors.travellers = 'Enter a whole number of at least 1.'
  }
  const budget = Number(values.budget)
  if (values.budget.trim() !== '' && (!Number.isFinite(budget) || budget < 0)) {
    errors.budget = 'Enter an amount of 0 or more.'
  }
  return errors
}
