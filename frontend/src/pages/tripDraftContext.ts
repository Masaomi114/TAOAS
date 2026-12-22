import { createContext, useContext } from 'react'
import type { DraftField, DraftValues, FieldMeta, TripDraft } from '../lib/tripDraft'

/**
 * What useTripDraft() gives the assistant (/destination) and the trip form
 * (/trips/new). Most actions work on the active draft; an action with no
 * active draft starts one, so "Plan by hand" always has a draft too.
 */
export interface TripDraftApi {
  /** The draft being edited, or null before anything was started. */
  activeId: string | null
  /** The active draft's values (defaults when there is none). */
  fields: DraftValues
  /** Who set each field last. */
  meta: Record<DraftField, FieldMeta>
  revision: number
  selectedDestination: string | null
  /** Assistant values waiting for the user to accept or dismiss. */
  suggestions: Partial<DraftValues>
  /** Contradictions to fix, e.g. an end date before the start date. */
  errors: Partial<Record<DraftField, string>>
  /** Start a new draft (with this id, e.g. one per chat) and make it active. Returns its id. */
  startDraft: (id?: string) => string
  /** Make an existing, not yet consumed draft active. Returns false if it cannot be opened. */
  activate: (id: string) => boolean
  /** Look at any draft of this account, e.g. the one of another chat. */
  getDraft: (id: string) => TripDraft | undefined
  setManual: (field: DraftField, value: string) => void
  selectDestination: (name: string | null) => void
  /** Fill empty, untouched fields of the active draft (e.g. a hand-over). */
  fillEmpty: (values: Partial<DraftValues>) => void
  /**
   * Apply an assistant reply to the draft it belongs to. `sentAtRevision` is
   * that draft's revision when the message was sent. Ignored for a consumed
   * or unknown draft.
   */
  mergeSuggestion: (draftId: string, values: Partial<DraftValues>, sentAtRevision: number) => void
  acceptSuggestion: (field: DraftField) => void
  dismissSuggestion: (field: DraftField) => void
  /** Reset the active draft to the defaults. */
  clear: () => void
  /** The trip was created: lock the draft and leave no active draft. */
  consume: (draftId: string) => void
}

export const TripDraftContext = createContext<TripDraftApi | null>(null)

/**
 * The shared trip draft. Only works inside <TripDraftProvider>, which App.tsx
 * mounts around /destination and /trips/new for the signed-in account.
 */
export function useTripDraft(): TripDraftApi {
  const api = useContext(TripDraftContext)
  if (api === null) {
    throw new Error('useTripDraft() needs <TripDraftProvider> (mounted around /destination and /trips/new).')
  }
  return api
}
