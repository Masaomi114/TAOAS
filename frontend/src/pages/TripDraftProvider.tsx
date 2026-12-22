import { useMemo, useReducer, useRef, type ReactNode } from 'react'
import { useCurrentUser } from '../components/RequireAuth/currentUser'
import {
  DEFAULT_DRAFT_VALUES,
  acceptSuggestion,
  clearDraft,
  consumeDraft,
  createDraft,
  dismissSuggestion,
  draftErrors,
  fillEmpty,
  mergeSuggestion,
  selectDestination,
  setManual,
  type TripDraft,
} from '../lib/tripDraft'
import { TripDraftContext, type TripDraftApi } from './tripDraftContext'

interface DraftStore {
  ownerId: number
  drafts: Record<string, TripDraft>
  activeId: string | null
}

type StoreAction =
  /** Open the draft with this id, or start it; a consumed id starts under `freshId`. */
  | { type: 'start'; id: string; freshId: string }
  | { type: 'activate'; id: string }
  /** Change the active draft; with none active, start one under `freshId` first. */
  | { type: 'updateActive'; freshId: string; change: (draft: TripDraft) => TripDraft }
  /** Change one existing draft (an assistant reply, or consuming it). */
  | { type: 'updateDraft'; id: string; change: (draft: TripDraft) => TripDraft }

function putDraft(store: DraftStore, draft: TripDraft, makeActive: boolean): DraftStore {
  let activeId = makeActive ? draft.id : store.activeId
  if (draft.consumed && activeId === draft.id) activeId = null
  return { ...store, drafts: { ...store.drafts, [draft.id]: draft }, activeId }
}

function storeReducer(store: DraftStore, action: StoreAction): DraftStore {
  switch (action.type) {
    case 'start': {
      const existing = store.drafts[action.id]
      if (existing && !existing.consumed) return { ...store, activeId: action.id }
      const id = existing ? action.freshId : action.id
      return putDraft(store, createDraft(id, store.ownerId), true)
    }
    case 'activate': {
      const draft = store.drafts[action.id]
      if (!draft || draft.consumed) return store
      return { ...store, activeId: action.id }
    }
    case 'updateActive': {
      const active = store.activeId ? store.drafts[store.activeId] : undefined
      const draft = active ?? createDraft(action.freshId, store.ownerId)
      const changed = action.change(draft)
      if (active && changed === active) return store
      return putDraft(store, changed, true)
    }
    case 'updateDraft': {
      const existing = store.drafts[action.id]
      // A late reply must never bring back a draft that is gone.
      if (!existing) return store
      const changed = action.change(existing)
      return changed === existing ? store : putDraft(store, changed, false)
    }
  }
}

const DEFAULT_META = createDraft('', 0).meta

/**
 * Keeps the trip drafts of the signed-in account in memory, for the pages
 * inside it (the assistant and the trip form). Drafts are not written to the
 * URL or local storage: they live while this provider is mounted, and a
 * different account always starts with none.
 */
export function TripDraftProvider({ children }: { children: ReactNode }) {
  const user = useCurrentUser()
  // Outside a signed-in page there is no account to keep drafts for;
  // useTripDraft() will then say the provider is missing.
  if (user === null) return <>{children}</>
  return (
    <AccountDrafts key={user.id} ownerId={user.id}>
      {children}
    </AccountDrafts>
  )
}

function AccountDrafts({ ownerId, children }: { ownerId: number; children: ReactNode }) {
  const [store, dispatch] = useReducer(storeReducer, { ownerId, drafts: {}, activeId: null })
  const counter = useRef(0)

  const api = useMemo<TripDraftApi>(() => {
    /** A new draft id for this account; only called from event handlers. */
    const newId = () => {
      counter.current += 1
      return `draft-${ownerId}-${counter.current}`
    }
    const updateActive = (change: (draft: TripDraft) => TripDraft) =>
      dispatch({ type: 'updateActive', freshId: newId(), change })

    const active = store.activeId ? store.drafts[store.activeId] : undefined
    const fields = active?.values ?? DEFAULT_DRAFT_VALUES
    return {
      activeId: active ? active.id : null,
      fields,
      meta: active?.meta ?? DEFAULT_META,
      revision: active?.revision ?? 0,
      selectedDestination: active?.selectedDestination ?? null,
      suggestions: active?.suggestions ?? {},
      errors: draftErrors(fields),
      startDraft: (id) => {
        const requested = id ?? newId()
        const existing = store.drafts[requested]
        const freshId = existing?.consumed ? newId() : requested
        dispatch({ type: 'start', id: requested, freshId })
        return existing && !existing.consumed ? requested : freshId
      },
      activate: (id) => {
        const draft = store.drafts[id]
        if (!draft || draft.consumed) return false
        dispatch({ type: 'activate', id })
        return true
      },
      getDraft: (id) => store.drafts[id],
      setManual: (field, value) => updateActive((draft) => setManual(draft, field, value)),
      selectDestination: (name) => updateActive((draft) => selectDestination(draft, name)),
      fillEmpty: (values) => updateActive((draft) => fillEmpty(draft, values)),
      mergeSuggestion: (draftId, values, sentAtRevision) =>
        dispatch({ type: 'updateDraft', id: draftId, change: (draft) => mergeSuggestion(draft, values, sentAtRevision) }),
      acceptSuggestion: (field) => updateActive((draft) => acceptSuggestion(draft, field)),
      dismissSuggestion: (field) => updateActive((draft) => dismissSuggestion(draft, field)),
      clear: () => updateActive(clearDraft),
      consume: (draftId) => dispatch({ type: 'updateDraft', id: draftId, change: consumeDraft }),
    }
  }, [store, ownerId])

  return <TripDraftContext.Provider value={api}>{children}</TripDraftContext.Provider>
}
