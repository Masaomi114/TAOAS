import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Lock, MapPin, PenLine, Share2, Sparkles, UsersRound } from 'lucide-react'
import {
  ApiError,
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  type EntryRead,
  type Itinerary,
  type JournalRead,
  type Schemas,
  type TripRead,
} from '../../api/client'
import { useApi } from '../../api/useApi'
import { Badge, Button, Card, EmptyState, ErrorState, LoadingState, TextArea, TextField } from '../../components'
import { formatDateTime, formatTime, formatWeekdayDate, pluralize } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import { PhotoPicker, PostPhotos } from './JournalPhotos'
import { JournalShareActions } from './JournalShareActions'
import { TripOverviewPanel, type SelectedItineraryStop } from './TripOverviewPanel'
import { TripShare } from './TripShare'
import styles from './JournalPage.module.css'

const CAPTION_LIMIT = 5

type EntryCreate = Schemas['EntryCreate']
type EntryUpdate = Schemas['EntryUpdate']

function isSavedPhoto(path: string) {
  return /^\/api\/journal\/photos\/[0-9a-f]{32}$/.test(path)
}

/** Flatten all current valid itinerary stops so the composer can bind or re-select a stop. */
function collectCurrentStops(itinerary: Itinerary | undefined): SelectedItineraryStop[] {
  if (!itinerary || itinerary.is_stale) return []
  const stops: SelectedItineraryStop[] = []
  itinerary.days.forEach((day, dayIndex) => {
    if (!day.date) return
    day.items.forEach((item) => {
      if (typeof item.item_id !== 'number') return
      stops.push({
        itemId: item.item_id,
        attractionId: item.attraction.attraction_id,
        placeName: item.attraction.name,
        dayDate: day.date,
        dayNumber: dayIndex + 1,
        startTime: item.start_time,
        endTime: item.end_time,
      })
    })
  })
  return stops
}

export function JournalPage() {
  const trip = useCurrentTrip()
  return <TripJournal key={trip.id} trip={trip} />
}

function TripJournal({ trip }: { trip: TripRead }) {
  const tripId = trip.id
  const journalPath = `/api/journal/trip/${tripId}` as const
  const { data: journal, error, isLoading, reload } = useApi(journalPath, async () => {
    try {
      return await apiGet<JournalRead>(journalPath)
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404 && failure.message === 'Journal not found') {
        return null
      }
      throw failure
    }
  })
  const itineraryQuery = useApi(`journal-itinerary-${tripId}-${trip.updated_at ?? 'current'}`, () =>
    apiGet<Itinerary>(`/api/itinerary/${tripId}`),
  )
  const itinerary = itineraryQuery.data

  const itineraryPlaces = [
    ...new Set(
      itinerary?.days.flatMap((day) =>
        day.items.map((item) => item.attraction.name?.trim()).filter((name): name is string => Boolean(name)),
      ),
    ),
  ]
  const currentStops = collectCurrentStops(itinerary)

  const placesId = useId()
  const stopSelectId = useId()
  const pageRef = useRef<HTMLElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const lastTriggerRef = useRef<HTMLElement | null>(null)
  // Monotonic draft session token so late async caption responses never leak across editing sessions.
  const draftSessionRef = useRef(0)
  // Coalesce contiguous manual keystrokes after an AI/history draft into one Undo step (TC-14).
  const manualEditGroupedRef = useRef(false)

  const [activeView, setActiveView] = useState<'overview' | 'write' | 'posts'>('overview')
  const [highlightedItemId, setHighlightedItemId] = useState<number | null>(null)
  const [locateToken, setLocateToken] = useState(0)
  const [selectedStop, setSelectedStop] = useState<SelectedItineraryStop | null>(null)
  const [keepExistingLink, setKeepExistingLink] = useState(false)

  const [editingId, setEditingId] = useState<number | null>(null)
  const [shareStatuses, setShareStatuses] = useState<Record<number, boolean>>({})
  const [text, setText] = useState('')
  const [original, setOriginal] = useState<string | null>(null)
  const [captions, setCaptions] = useState<string[]>([])
  const [undoStack, setUndoStack] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [audience, setAudience] = useState<'private' | 'public'>('private')
  const [place, setPlace] = useState('')
  const [photos, setPhotos] = useState<string[]>([])
  const [photosChanged, setPhotosChanged] = useState(false)
  const [readingPhotos, setReadingPhotos] = useState(false)
  const [pickerVersion, setPickerVersion] = useState(0)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [deleteMessage, setDeleteMessage] = useState('')
  const [reordering, setReordering] = useState(false)
  const [orderAnnouncement, setOrderAnnouncement] = useState('')
  const [generating, setGenerating] = useState(false)

  const busy = saving || readingPhotos || deleting || generating || reordering
  const hasPlaceMismatch = Boolean(
    selectedStop && place.trim().length > 0 && place.trim() !== selectedStop.placeName,
  )
  const canSave = Boolean(place.trim() && (text.trim() || photos.length) && !hasPlaceMismatch)
  const details = (original ?? text).trim()
  const limitReached = captions.length >= CAPTION_LIMIT
  const canGenerate = !busy && place.trim() !== '' && Boolean(details) && details.length <= 2000 && !limitReached

  /** Clear caption generation history, multi-step undo stack, and invalidate any in-flight caption request. */
  function clearCaptionSession() {
    draftSessionRef.current += 1
    manualEditGroupedRef.current = false
    setGenerating(false)
    setOriginal(null)
    setCaptions([])
    setUndoStack([])
  }

  function resetDraft() {
    clearCaptionSession()
    setEditingId(null)
    setSelectedStop(null)
    setKeepExistingLink(false)
    setText('')
    setNotes('')
    setAudience('private')
    setPlace('')
    setPhotos([])
    setPhotosChanged(false)
    setPickerVersion((version) => version + 1)
    setSaveError('')
  }

  function openWriteForStop(stop: SelectedItineraryStop, triggerEl: HTMLElement | null) {
    lastTriggerRef.current = triggerEl
    clearCaptionSession()
    setEditingId(null)
    setSelectedStop(stop)
    setKeepExistingLink(false)
    setText('')
    setNotes('')
    setAudience('private')
    setPlace(stop.placeName)
    setPhotos([])
    setPhotosChanged(false)
    setPickerVersion((version) => version + 1)
    setSaveError('')
    setActiveView('write')
    queueMicrotask(() => {
      formRef.current?.querySelector('textarea')?.focus()
    })
  }

  function openStandaloneWrite(triggerEl: HTMLElement | null) {
    lastTriggerRef.current = triggerEl
    resetDraft()
    setActiveView('write')
    queueMicrotask(() => {
      formRef.current?.querySelector('input')?.focus()
    })
  }

  function openPostsView(triggerEl: HTMLElement | null) {
    lastTriggerRef.current = triggerEl
    setActiveView('posts')
  }

  function backToOverview() {
    setActiveView('overview')
    const trigger = lastTriggerRef.current
    if (trigger && trigger.isConnected) {
      queueMicrotask(() => trigger.focus())
    }
  }

  function handleWorkspaceKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && !busy && activeView !== 'overview') {
      event.stopPropagation()
      if (editingId !== null) {
        resetDraft()
        setActiveView('posts')
      } else {
        resetDraft()
        backToOverview()
      }
    }
  }

  function editEntry(entry: EntryRead, triggerEl?: HTMLElement | null) {
    if (triggerEl) lastTriggerRef.current = triggerEl
    const matchingCurrentStop =
      entry.itinerary_item_status === 'current' && entry.itinerary_item_id !== null
        ? currentStops.find((stop) => stop.itemId === entry.itinerary_item_id) ?? null
        : null

    clearCaptionSession()
    setEditingId(entry.entry_id)
    setSelectedStop(matchingCurrentStop)
    setKeepExistingLink(entry.itinerary_item_id !== null && matchingCurrentStop === null)
    setText(entry.text)
    setNotes(entry.notes ?? '')
    setAudience(entry.public_moment ? 'public' : 'private')
    setPlace(entry.place_name ?? '')
    setPhotos(entry.photo_paths.filter(isSavedPhoto))
    setPhotosChanged(false)
    setPickerVersion((version) => version + 1)
    setSaveError('')
    setActiveView('write')
    queueMicrotask(() => {
      formRef.current?.querySelector('textarea')?.focus()
    })
  }

  function locateStopInOverview(itemId: number) {
    setHighlightedItemId(itemId)
    setLocateToken((token) => token + 1)
    setActiveView('overview')
    queueMicrotask(() => {
      const stopNode = pageRef.current?.querySelector<HTMLElement>(`[data-stop-item-id="${itemId}"]`)
      stopNode?.scrollIntoView?.({ block: 'nearest' })
      stopNode?.querySelector<HTMLButtonElement>('button')?.focus()
    })
  }

  async function reorderPost(entry: EntryRead, nextOrder: number, direction: 'up' | 'down') {
    if (busy) return
    setReordering(true)
    setDeleteError('')
    try {
      await apiPatch<EntryRead, EntryUpdate>(`/api/journal/entries/${entry.entry_id}`, {
        order: nextOrder,
      })
      setOrderAnnouncement(`Moved post at ${entry.place_name ?? `Post ${entry.order}`} ${direction}.`)
      reload()
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : 'Could not reorder the post.')
    } finally {
      setReordering(false)
    }
  }

  async function removePost(entry: EntryRead) {
    if (busy) return
    setDeleting(true)
    setDeleteError('')
    setDeleteMessage('')
    try {
      const entryPath = `/api/journal/entries/${entry.entry_id}` as const
      const share = await apiGet<Schemas['PostShareLink']>(`${entryPath}/share-link`)
      const entryPlace = entry.place_name?.trim()
      const confirmation = [
        entryPlace ? `Delete the post at ${entryPlace}?` : 'Delete this post?',
        entry.photo_paths.length > 0 && 'Its photos will be removed.',
        share.url && 'Its share link will stop working.',
      ]
        .filter(Boolean)
        .join('\n\n')
      if (!window.confirm(confirmation)) return

      await apiDelete(entryPath)
      if (editingId === entry.entry_id) resetDraft()
      setDeleteMessage('Post deleted.')
      setShareStatuses({})
      reload()
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : 'Could not delete the post.')
    } finally {
      setDeleting(false)
    }
  }

  /** Save pre-edit AI/history text once when entering a contiguous manual edit session, coalescing keystrokes. */
  function handlePostTextChange(nextText: string) {
    if (original !== null && !manualEditGroupedRef.current && nextText !== text) {
      manualEditGroupedRef.current = true
      setUndoStack((previous) => [...previous, text])
    }
    setText(nextText)
    setSaveError('')
  }

  /** Switch Post text to a generated or historical version and push previous text onto multi-step undoStack. */
  function applyCaption(next: string) {
    manualEditGroupedRef.current = false
    if (next !== text) setUndoStack((previous) => [...previous, text])
    setText(next)
    setSaveError('')
  }

  async function generateCaption() {
    if (!canGenerate) return
    const requestSession = draftSessionRef.current
    const capturedText = text
    const capturedOriginal = original
    setGenerating(true)
    setSaveError('')
    try {
      const draft = await apiPost<Schemas['CaptionRead'], Schemas['CaptionRequest']>(
        `/api/journal/trip/${tripId}/caption`,
        { place: place.trim(), details },
      )
      if (draftSessionRef.current !== requestSession) return
      manualEditGroupedRef.current = false
      setOriginal(capturedOriginal ?? capturedText)
      setCaptions((current) => [...current, draft.caption])
      if (draft.caption !== capturedText) {
        setUndoStack((previous) => [...previous, capturedText])
      }
      setText(draft.caption)
    } catch (failure) {
      if (draftSessionRef.current !== requestSession) return
      setSaveError(failure instanceof Error ? failure.message : 'Could not generate a caption.')
    } finally {
      if (draftSessionRef.current === requestSession) {
        setGenerating(false)
      }
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave || busy) return
    const previous = journal?.entries.find((entry) => entry.entry_id === editingId)
    if (
      previous?.in_moments &&
      audience === 'private' &&
      !window.confirm(
        'Making this post private removes it from Travel Moments and permanently clears its likes and comments. Continue?',
      )
    ) {
      return
    }

    setSaving(true)
    setSaveError('')

    const baseFields = {
      text: text.trim(),
      notes: notes.trim() || null,
      place_name: place.trim(),
      in_moments: audience === 'public',
      public_moment: audience === 'public',
      ...(photosChanged ? { photos } : {}),
    }

    try {
      if (editingId !== null) {
        const linkFields: EntryUpdate =
          selectedStop !== null
            ? { itinerary_item_id: selectedStop.itemId, verify_itinerary_item: true }
            : !keepExistingLink
              ? { itinerary_item_id: null, verify_itinerary_item: true }
              : {}
        await apiPatch<EntryRead, EntryUpdate>(`/api/journal/entries/${editingId}`, {
          ...baseFields,
          ...linkFields,
        })
      } else {
        let book = journal
        if (!book) {
          try {
            book = await apiPost<JournalRead, Schemas['JournalCreate']>('/api/journal', {
              trip_id: tripId,
              title: trip.destination,
            })
          } catch (failure) {
            if (!(failure instanceof ApiError) || failure.status !== 409) throw failure
            book = await apiGet<JournalRead>(journalPath)
          }
        }
        await apiPost<EntryRead, EntryCreate>(`/api/journal/${book.journal_id}/entries`, {
          ...baseFields,
          itinerary_item_id: selectedStop ? selectedStop.itemId : null,
          verify_itinerary_item: true,
        })
      }
      resetDraft()
      setShareStatuses({})
      setActiveView('posts')
      reload()
    } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : 'Could not save the post.')
    } finally {
      setSaving(false)
    }
  }

  const entries = journal?.entries ?? []
  const displayedEntries = [...entries].reverse()
  const editingEntry = editingId !== null ? entries.find((item) => item.entry_id === editingId) : undefined
  const initialJournalLoading = isLoading && journal === undefined

  return (
    <section ref={pageRef} className={styles.page} aria-labelledby="trip-overview-heading">
      <TripOverviewPanel
        trip={trip}
        itinerary={itinerary}
        itineraryError={itineraryQuery.error}
        itineraryLoading={itineraryQuery.isLoading}
        onRetryItinerary={itineraryQuery.reload}
        postCount={entries.length}
        activeView={activeView}
        highlightedItemId={highlightedItemId}
        locateToken={locateToken}
        onWriteForStop={openWriteForStop}
        onWriteStandalone={openStandaloneWrite}
        onOpenPosts={openPostsView}
        onBackToOverview={backToOverview}
      />

      {!initialJournalLoading && !error && journal && entries.length > 0 && activeView !== 'write' && (
        <div className={styles.tripShareBar}>
          <TripShare journal={journal} />
        </div>
      )}

      <p role="status" aria-live="polite" className="visually-hidden">
        {orderAnnouncement}
      </p>

      {initialJournalLoading && <LoadingState label="Loading journal" rows={2} />}
      {error && (
        <ErrorState title="Could not load the journal" message={error.message} onRetry={reload} />
      )}

      {!initialJournalLoading && !error && activeView === 'write' && (
        <div onKeyDown={handleWorkspaceKeyDown}>
          <div className={styles.workspaceHeader}>
            <div className={styles.heading}>
              <h3 className="md-title-large">{editingId === null ? 'New post' : 'Edit post'}</h3>
              <p className={styles.statusNotice}>
                Private by default. Choose Public below only when you want to share this post in Travel Moments.
              </p>
            </div>
            <div className={styles.actions}>
              {entries.length > 0 && (
                <Button
                  variant="outlined"
                  icon={BookOpen}
                  onClick={() => {
                    resetDraft()
                    setActiveView('posts')
                  }}
                  disabled={busy}
                >
                  My posts ({entries.length})
                </Button>
              )}
              <Button
                variant="text"
                onClick={() => {
                  resetDraft()
                  backToOverview()
                }}
                disabled={busy}
              >
                Back to trip overview
              </Button>
            </div>
          </div>

          <div className={styles.writeGrid}>
            <Card>
              <form
                ref={formRef}
                className={styles.form}
                onSubmit={save}
                aria-label={editingId === null ? 'New post' : 'Edit post'}
              >
                <TextField
                  label="Place"
                  required
                  value={place}
                  onChange={setPlace}
                  list={itineraryPlaces.length > 0 ? placesId : undefined}
                  maxLength={200}
                  disabled={busy}
                />
                {itineraryPlaces.length > 0 && (
                  <datalist id={placesId}>
                    {itineraryPlaces.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                )}

                {hasPlaceMismatch && selectedStop && (
                  <div className={styles.mismatchBanner} role="region" aria-label="Place and stop mismatch">
                    <p>
                      Place text ({place.trim()}) differs from linked itinerary stop ({selectedStop.placeName}). Choose
                      whether to save this as an unlinked custom place or keep the stop name:
                    </p>
                    <div className={styles.actions}>
                      <Button
                        variant="tonal"
                        onClick={() => {
                          setSelectedStop(null)
                          setKeepExistingLink(false)
                        }}
                      >
                        Unlink stop and use custom place
                      </Button>
                      <Button variant="text" onClick={() => setPlace(selectedStop.placeName)}>
                        Reset place to {selectedStop.placeName}
                      </Button>
                    </div>
                  </div>
                )}

                <TextArea
                  label="Post"
                  hint="Write your post here, or enter a place and describe your trip in up to 2,000 characters to generate a caption."
                  value={text}
                  onChange={handlePostTextChange}
                  maxLength={50000}
                  disabled={busy}
                />
                <div className={styles.actions}>
                  <Button
                    variant="tonal"
                    icon={Sparkles}
                    disabled={!canGenerate}
                    loading={generating}
                    onClick={() => void generateCaption()}
                  >
                    {original === null ? 'Generate from details' : 'Regenerate'}
                  </Button>
                  <span role="status" className={styles.statusNotice}>
                    {captions.length}/{CAPTION_LIMIT} generated
                  </span>
                  {undoStack.length > 0 && (
                    <Button
                      variant="text"
                      disabled={busy}
                      aria-label="Undo caption generation"
                      onClick={() => {
                        manualEditGroupedRef.current = false
                        setText(undoStack[undoStack.length - 1])
                        setUndoStack((previous) => previous.slice(0, -1))
                        setSaveError('')
                      }}
                    >
                      Undo
                    </Button>
                  )}
                </div>
                {original !== null && (
                  <>
                    <p className={styles.statusNotice}>
                      {limitReached
                        ? 'Generation limit reached. Choose a version from History or edit the post yourself.'
                        : 'Regenerate uses your original details. Only the text in Post will be published.'}
                    </p>
                    <details className={styles.history}>
                      <summary>History ({captions.length})</summary>
                      <p className={styles.statusNotice}>Versions are available only while editing this draft.</p>
                      {[original, ...captions].map((version, index) => {
                        const label = index === 0 ? 'Original details' : `Version ${index}`
                        return (
                          <div className={styles.version} key={index}>
                            <div className={styles.actions}>
                              <strong>{label}</strong>
                              {text === version ? (
                                <Badge>Current</Badge>
                              ) : (
                                <Button
                                  variant="text"
                                  disabled={busy}
                                  aria-label={`Use ${label}`}
                                  onClick={() => applyCaption(version)}
                                >
                                  {index === 0 ? 'Restore' : 'Use'}
                                </Button>
                              )}
                            </div>
                            <p className={styles.content}>{version}</p>
                          </div>
                        )
                      })}
                    </details>
                  </>
                )}
                <div className={styles.privateNotes}>
                  <TextArea
                    label="Private notes (optional)"
                    hint="Visible only to you — never included in Travel Moments or share links."
                    value={notes}
                    onChange={setNotes}
                    rows={2}
                    maxLength={50000}
                    disabled={saving}
                  />
                </div>
                <fieldset className={styles.audience} disabled={busy}>
                  <legend>Post visibility</legend>
                  <div className={styles.actions}>
                    <label>
                      <input
                        type="radio"
                        name="audience"
                        checked={audience === 'private'}
                        onChange={() => setAudience('private')}
                      />{' '}
                      Private
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="audience"
                        checked={audience === 'public'}
                        onChange={() => setAudience('public')}
                      />{' '}
                      Public
                    </label>
                  </div>
                  {audience === 'public' && (
                    <p className={styles.statusNotice}>
                      Anyone, including guests, can see your name, place, post and photos in Travel Moments. Notes stay
                      private.
                    </p>
                  )}
                </fieldset>
                <PhotoPicker
                  key={pickerVersion}
                  photos={photos}
                  disabled={busy}
                  onBusy={setReadingPhotos}
                  onChange={(nextPhotos) => {
                    setPhotos(nextPhotos)
                    setPhotosChanged(true)
                    setSaveError('')
                  }}
                />
                {saveError && (
                  <p role="alert" className={styles.errorAlert}>
                    {saveError}
                  </p>
                )}
                <div className={styles.actions}>
                  <Button type="submit" variant="filled" loading={saving} disabled={!canSave || busy}>
                    {editingId === null ? 'Post' : 'Save changes'}
                  </Button>
                  <Button
                    variant="text"
                    disabled={busy}
                    onClick={() => {
                      if (editingId !== null) {
                        resetDraft()
                        setActiveView('posts')
                      } else {
                        resetDraft()
                        backToOverview()
                      }
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>

            <aside className={styles.contextCard} aria-label="Post link and privacy context">
              <div className={styles.actions}>
                {audience === 'public' ? (
                  <Badge tone="accent" icon={UsersRound}>
                    Public in Travel Moments
                  </Badge>
                ) : (
                  <Badge icon={Lock}>Private by default</Badge>
                )}
              </div>
              <p className={styles.contextNote}>
                {audience === 'public'
                  ? 'This post will appear in public Travel Moments. Private notes, trip budgets, and your full itinerary always remain private.'
                  : 'Visible only to your account unless you switch visibility to Public or create a read-only share snapshot after saving.'}
              </p>

              {currentStops.length > 0 && (
                <div className={styles.stopSelectField}>
                  <label htmlFor={stopSelectId} className={styles.stopSelectLabel}>
                    Linked itinerary stop
                  </label>
                  <select
                    id={stopSelectId}
                    className={styles.stopSelect}
                    disabled={busy}
                    value={selectedStop ? String(selectedStop.itemId) : ''}
                    onChange={(event) => {
                      const nextId = event.target.value ? Number(event.target.value) : null
                      const found = nextId !== null ? currentStops.find((stop) => stop.itemId === nextId) ?? null : null
                      setSelectedStop(found)
                      setKeepExistingLink(false)
                      if (found) {
                        setPlace(found.placeName)
                      }
                    }}
                  >
                    <option value="">Place entered by you (unlinked)</option>
                    {currentStops.map((stop) => (
                      <option key={stop.itemId} value={stop.itemId}>
                        Day {stop.dayNumber} · {formatTime(stop.startTime)} · {stop.placeName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedStop ? (
                <div className={styles.heading}>
                  <span className="md-title-small">Linked to scheduled visit</span>
                  <p className={styles.contextNote}>
                    {selectedStop.placeName} · Day {selectedStop.dayNumber} ({formatWeekdayDate(selectedStop.dayDate)}) ·{' '}
                    {formatTime(selectedStop.startTime)}–{formatTime(selectedStop.endTime)}
                  </p>
                </div>
              ) : editingEntry && keepExistingLink && editingEntry.itinerary_item_id !== null ? (
                <div className={styles.heading}>
                  <span className="md-title-small">
                    {editingEntry.itinerary_item_status === 'historical'
                      ? 'Linked to an earlier itinerary version'
                      : 'Keeping existing visit link'}
                  </span>
                  <div>
                    <Button variant="text" onClick={() => setKeepExistingLink(false)} disabled={busy}>
                      Unlink stop
                    </Button>
                  </div>
                </div>
              ) : (
                <div className={styles.heading}>
                  <span className="md-title-small">Place entered by you</span>
                  <p className={styles.contextNote}>
                    This post will be saved with your place text without tying it to a specific itinerary stop ID.
                  </p>
                </div>
              )}
            </aside>
          </div>
        </div>
      )}

      {!initialJournalLoading && !error && activeView === 'posts' && (
        <div className={styles.form} onKeyDown={handleWorkspaceKeyDown}>
          <div className={styles.workspaceHeader}>
            <div className={styles.heading}>
              <h3 id="journal-heading" className="md-title-large">
                {journal?.title ?? 'Travel journal'}
              </h3>
              <p className={styles.statusNotice}>{pluralize(entries.length, 'post')}</p>
            </div>
            <div className={styles.actions}>
              <Button
                variant="filled"
                icon={PenLine}
                disabled={busy}
                onClick={(event) => openStandaloneWrite(event.currentTarget)}
              >
                Write a post
              </Button>
              <Button variant="text" onClick={backToOverview} disabled={busy}>
                Back to trip overview
              </Button>
            </div>
          </div>

          {deleteMessage && (
            <p role="status" className={styles.statusNotice}>
              {deleteMessage}
            </p>
          )}
          {deleteError && (
            <p role="alert" className={styles.errorAlert}>
              {deleteError}
            </p>
          )}

          {entries.length === 0 && (
            <EmptyState
              icon={BookOpen}
              title="No posts yet"
              message="Write your first post for this trip."
              action={
                <Button variant="filled" icon={PenLine} onClick={(event) => openStandaloneWrite(event.currentTarget)}>
                  Write first post
                </Button>
              }
            />
          )}

          {displayedEntries.map((entry, displayIndex) => (
            <article key={entry.entry_id} aria-label={`Post ${entry.order}`}>
              <Card>
                <div className={styles.post}>
                  <header className={styles.postHeader}>
                    <div className={styles.heading}>
                      {entry.place_name && <h3 className={`md-title-medium ${styles.content}`}>{entry.place_name}</h3>}
                      <div className={styles.postLinkRow}>
                        {entry.itinerary_item_status === 'current' && (
                          <>
                            <Badge tone="accent" icon={MapPin}>
                              Linked to current itinerary stop
                            </Badge>
                            {!itinerary?.is_stale && entry.itinerary_item_id !== null && (
                              <Button variant="text" onClick={() => locateStopInOverview(entry.itinerary_item_id!)}>
                                View stop in overview
                              </Button>
                            )}
                          </>
                        )}
                        {entry.itinerary_item_status === 'historical' && (
                          <Badge tone="neutral">From an earlier itinerary version</Badge>
                        )}
                      </div>
                    </div>

                    <div className={styles.actions}>
                      <time className={styles.statusNotice} dateTime={entry.created_at}>
                        {formatDateTime(entry.created_at)}
                      </time>
                      {entry.in_moments && (
                        <Badge tone="accent" icon={UsersRound}>
                          {entry.public_moment ? 'Public' : 'Restricted'}
                        </Badge>
                      )}
                      {(shareStatuses[entry.entry_id] ?? entry.share_link_active) ? (
                        <Badge tone="accent" icon={Share2}>
                          Share link active
                        </Badge>
                      ) : (
                        !entry.in_moments && <Badge icon={Lock}>Private</Badge>
                      )}
                    </div>
                  </header>

                  {entry.text && <p className={styles.content}>{entry.text}</p>}
                  <PostPhotos photos={entry.photo_paths.filter(isSavedPhoto)} />
                  {entry.photo_paths.length > 0 && !entry.photo_paths.some(isSavedPhoto) && (
                    <p className={styles.statusNotice}>{pluralize(entry.photo_paths.length, 'photo')}</p>
                  )}

                  {entry.notes && (
                    <div className={styles.privateNotesBox}>
                      <span className={styles.privateNotesLabel}>Private notes (only visible to you)</span>
                      <p className={styles.content}>{entry.notes}</p>
                    </div>
                  )}

                  <JournalShareActions
                    key={entry.updated_at}
                    postId={entry.entry_id}
                    onShareStatusChange={(active) =>
                      setShareStatuses((current) => ({
                        ...current,
                        [entry.entry_id]: active,
                      }))
                    }
                    text={entry.text}
                    place={entry.place_name}
                    photos={entry.photo_paths.filter(isSavedPhoto)}
                  />

                  <div className={styles.actions}>
                    <Button
                      variant="tonal"
                      disabled={busy}
                      onClick={(event) => editEntry(entry, event.currentTarget)}
                      aria-label={`Edit post ${entry.order}`}
                    >
                      Edit
                    </Button>
                    {displayedEntries.length > 1 && (
                      <>
                        <Button
                          variant="outlined"
                          icon={ArrowUp}
                          disabled={busy || displayIndex === 0}
                          onClick={() => void reorderPost(entry, entry.order + 1, 'up')}
                          aria-label={`Move post ${entry.order} up`}
                        >
                          Move up
                        </Button>
                        <Button
                          variant="outlined"
                          icon={ArrowDown}
                          disabled={busy || displayIndex === displayedEntries.length - 1}
                          onClick={() => void reorderPost(entry, entry.order - 1, 'down')}
                          aria-label={`Move post ${entry.order} down`}
                        >
                          Move down
                        </Button>
                      </>
                    )}
                    <Button
                      variant="text"
                      className={styles.deletePost}
                      disabled={busy}
                      onClick={() => void removePost(entry)}
                      aria-label={`Delete post ${entry.order}`}
                    >
                      Delete post
                    </Button>
                  </div>
                </div>
              </Card>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
