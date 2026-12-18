import { useId, useRef, useState, type FormEvent } from 'react'
import { BookOpen, Lock, Share2, Sparkles, UsersRound } from 'lucide-react'
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, type EntryRead, type Itinerary, type JournalRead, type Schemas } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Badge, Button, ButtonLink, Card, EmptyState, ErrorState, LoadingState, TextArea, TextField } from '../../components'
import { formatDateTime, pluralize } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import { PhotoPicker, PostPhotos } from './JournalPhotos'
import { TripShare } from './TripShare'
import { JournalShareActions } from './JournalShareActions'
import styles from './JournalPage.module.css'

const CAPTION_LIMIT = 5

type EntryCreate = Schemas['EntryCreate']
type EntryUpdate = Schemas['EntryUpdate']

function isSavedPhoto(path: string) {
  return /^\/api\/journal\/photos\/[0-9a-f]{32}$/.test(path)
}

export function JournalPage() {
  const trip = useCurrentTrip()
  return <TripJournal key={trip.id} tripId={trip.id} destination={trip.destination} />
}

function TripJournal({ tripId, destination }: { tripId: number; destination: string }) {
  const journalPath = `/api/journal/trip/${tripId}` as const
  const { data: journal, error, isLoading, reload } = useApi(journalPath, async () => {
    try {
      return await apiGet<JournalRead>(journalPath)
    } catch (error) {
      if (error instanceof ApiError && error.status === 404 && error.message === 'Journal not found') return null
      throw error
    }
  })
  const { data: itinerary } = useApi(`journal-itinerary-${tripId}`, () =>
    apiGet<Itinerary>(`/api/itinerary/${tripId}`),
  )
  const itineraryPlaces = [...new Set(itinerary?.days.flatMap((day) =>
    day.items.map((item) => item.attraction.name.trim()).filter(Boolean),
  ))]
  const placesId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [sharingTrip, setSharingTrip] = useState(false)
  const [shareStatuses, setShareStatuses] = useState<Record<number, boolean>>({})
  const [text, setText] = useState('')
  const [original, setOriginal] = useState<string | null>(null)
  const [captions, setCaptions] = useState<string[]>([])
  const [undoStack, setUndoStack] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [audience, setAudience] = useState<'private' | 'members' | 'public'>('private')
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
  const [generating, setGenerating] = useState(false)
  const busy = saving || readingPhotos || deleting || generating
  const canSave = Boolean(place.trim() && (text.trim() || photos.length))

  function edit(entry?: EntryRead) {
    setEditingId(entry?.entry_id ?? null)
    setText(entry?.text ?? '')
    setOriginal(null)
    setCaptions([])
    setUndoStack([])
    setNotes(entry?.notes ?? '')
    setAudience(entry?.public_moment ? 'public' : entry?.in_moments ? 'members' : 'private')
    setPlace(entry?.place_name ?? '')
    setPhotos(entry?.photo_paths.filter(isSavedPhoto) ?? [])
    setPhotosChanged(false)
    setPickerVersion((version) => version + 1)
    setSaveError('')
    if (entry) formRef.current?.querySelector('textarea')?.focus()
  }

  async function removePost(entry: EntryRead) {
    if (busy) return
    setDeleting(true)
    setDeleteError('')
    setDeleteMessage('')
    try {
      const entryPath = `/api/journal/entries/${entry.entry_id}` as const
      const share = await apiGet<Schemas['PostShareLink']>(`${entryPath}/share-link`)
      const place = entry.place_name?.trim()
      const confirmation = [
        place ? `Delete the post at ${place}?` : 'Delete this post?',
        entry.photo_paths.length > 0 && 'Its photos will be removed.',
        share.url && 'Its share link will stop working.',
      ].filter(Boolean).join('\n\n')
      if (!window.confirm(confirmation)) return

      await apiDelete(entryPath)
      if (editingId === entry.entry_id) edit()
      setDeleteMessage('Post deleted.')
      setShareStatuses({})
      reload()
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete the post.')
    } finally {
      setDeleting(false)
    }
  }

  const details = (original ?? text).trim()
  const limitReached = captions.length >= CAPTION_LIMIT
  const canGenerate = !busy && place.trim() !== '' && !!details && details.length <= 2000 && !limitReached

  function applyCaption(next: string) {
    if (next !== text) setUndoStack((previous) => [...previous, text])
    setText(next)
    setSaveError('')
  }

  async function generateCaption() {
    if (!canGenerate) return
    setGenerating(true)
    setSaveError('')
    try {
      const draft = await apiPost<Schemas['CaptionRead'], Schemas['CaptionRequest']>(
        `/api/journal/trip/${tripId}/caption`,
        { place: place.trim(), details },
      )
      setOriginal(original ?? text)
      setCaptions([...captions, draft.caption])
      applyCaption(draft.caption)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not generate a caption.')
    } finally {
      setGenerating(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave || busy) return
    setSaving(true)
    setSaveError('')
    const fields = {
      text: text.trim(),
      notes: notes.trim() || null,
      place_name: place.trim(),
      in_moments: audience !== 'private',
      public_moment: audience === 'public',
      ...(photosChanged ? { photos } : {}),
    }
    try {
      if (editingId !== null) {
        await apiPatch<EntryRead, EntryUpdate>(`/api/journal/entries/${editingId}`, fields)
      } else {
        let book = journal
        if (!book) {
          try {
            book = await apiPost<JournalRead, Schemas['JournalCreate']>('/api/journal', {
              trip_id: tripId,
              title: destination,
            })
          } catch (error) {
            if (!(error instanceof ApiError) || error.status !== 409) throw error
            book = await apiGet<JournalRead>(journalPath)
          }
        }
        await apiPost<EntryRead, EntryCreate>(`/api/journal/${book.journal_id}/entries`, fields)
      }
      edit()
      setShareStatuses({})
      reload()
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save the post.')
    } finally {
      setSaving(false)
    }
  }

  if (isLoading) return <LoadingState label="Loading journal" rows={3} />
  if (error) return <ErrorState title="Could not load the journal" message={error.message} onRetry={reload} />

  const entries = journal?.entries ?? []

  return (
    <section className={styles.page} aria-labelledby="journal-heading">
      <div className={styles.actions}>
        <h2 id="journal-heading" className="text-title2">{journal?.title ?? 'Travel journal'}</h2>
        <p className="text-footnote text-secondary">{pluralize(entries.length, 'post')}</p>
        {entries.length > 0 && <Button icon={Share2} variant="primary" aria-expanded={sharingTrip}
          onClick={() => setSharingTrip(!sharingTrip)}>
          {sharingTrip ? 'Close trip sharing' : 'Share Entire Trip'}
        </Button>}
        <ButtonLink to="/moments" variant="tonal" icon={UsersRound}>Travel Moments</ButtonLink>
      </div>

      {sharingTrip && journal && entries.length > 0 && <TripShare journal={journal} />}

      <Card>
        <form ref={formRef} className={styles.form} onSubmit={save} aria-label={editingId === null ? 'New post' : 'Edit post'}>
          <h3 className="text-headline">{editingId === null ? 'New post' : 'Edit post'}</h3>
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
              {itineraryPlaces.map((name) => <option key={name} value={name} />)}
            </datalist>
          )}
          <TextArea
            label="Post"
            hint="Write your post here, or enter a place and describe your trip in up to 2,000 characters to generate a caption."
            value={text}
            onChange={setText}
            maxLength={50000}
            disabled={busy}
          />
          <div className={styles.actions}>
            <Button
              icon={Sparkles}
              size="small"
              disabled={!canGenerate}
              loading={generating}
              onClick={generateCaption}
            >
              {original === null ? 'Generate from details' : 'Regenerate'}
            </Button>
            <span role="status" className="text-footnote text-secondary">
              {captions.length}/{CAPTION_LIMIT} generated
            </span>
            {undoStack.length > 0 && (
              <Button
                size="small"
                variant="plain"
                disabled={busy}
                aria-label="Undo caption generation"
                onClick={() => {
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
              <p className="text-footnote text-secondary">
                {limitReached
                  ? 'Generation limit reached. Choose a version from History or edit the post yourself.'
                  : 'Regenerate uses your original details. Only the text in Post will be published.'}
              </p>
              <details className={styles.history}>
                <summary>History ({captions.length})</summary>
                <p className="text-footnote text-secondary">Versions are available only while editing this draft.</p>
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
              value={notes}
              onChange={setNotes}
              rows={1}
              maxLength={50000}
              disabled={saving}
            />
          </div>
          <fieldset className={styles.audience} disabled={busy}>
            <legend>Who can see this post?</legend>
            <div className={styles.actions}>
              <label><input type="radio" name="audience" checked={audience === 'private'}
                onChange={() => setAudience('private')} /> Only me</label>
              <label><input type="radio" name="audience" checked={audience === 'members'}
                onChange={() => setAudience('members')} /> Members only</label>
              <label><input type="radio" name="audience" checked={audience === 'public'}
                onChange={() => setAudience('public')} /> Public</label>
            </div>
            <p className="text-footnote text-secondary">
              {audience === 'public' && 'Anyone, including guests, can see your name, place, post and photos in Travel Moments. Notes stay private.'}
              {audience === 'members' && 'Only signed-in travelers can see this in Travel Moments. Notes stay private.'}
              {audience === 'private' && 'Hidden from Travel Moments. Withdrawing a post clears its likes and comments.'}
              {' '}Existing share links stay active until revoked.
            </p>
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
          {saveError && <p role="alert">{saveError}</p>}
          <div className={styles.actions}>
            <Button type="submit" variant="primary" loading={saving} disabled={!canSave || busy}>
              {editingId === null ? 'Post' : 'Save changes'}
            </Button>
            {editingId !== null && <Button onClick={() => edit()} disabled={busy}>Cancel</Button>}
          </div>
        </form>
      </Card>

      {deleteMessage && <p role="status" className="text-footnote">{deleteMessage}</p>}
      {deleteError && <p role="alert">{deleteError}</p>}
      {entries.length === 0 && (
        <EmptyState icon={BookOpen} title="No posts yet" message="Write your first post for this trip." />
      )}
      {[...entries].reverse().map((entry) => (
        <article key={entry.entry_id} aria-label={`Post ${entry.order}`}>
          <Card>
            <div className={styles.post}>
              <header className={styles.heading}>
                {entry.place_name && <h3 className={`text-title3 ${styles.content}`}>{entry.place_name}</h3>}
                <div className={styles.actions}>
                  <time className="text-footnote text-secondary" dateTime={entry.created_at}>
                    {formatDateTime(entry.created_at)}
                  </time>
                  {entry.in_moments && <Badge tone="accent" icon={UsersRound}>{entry.public_moment ? 'Public' : 'Members only'}</Badge>}
                  {(shareStatuses[entry.entry_id] ?? entry.share_link_active)
                    ? <Badge tone="accent" icon={Share2}>Share link active</Badge>
                    : !entry.in_moments && <Badge icon={Lock}>Private</Badge>}
                </div>
              </header>
              {entry.text && <p className={styles.content}>{entry.text}</p>}
              <PostPhotos photos={entry.photo_paths.filter(isSavedPhoto)} />
              {entry.photo_paths.length > 0 && !entry.photo_paths.some(isSavedPhoto) && (
                <p className="text-footnote text-secondary">{pluralize(entry.photo_paths.length, 'photo')}</p>
              )}
              {entry.itinerary_item_id !== null && (
                <p className="text-footnote text-secondary">Linked to an itinerary visit</p>
              )}
              {entry.notes && (
                <div className={`${styles.heading} text-footnote text-secondary`}>
                  <span>Private notes</span>
                  <p className={styles.content}>{entry.notes}</p>
                </div>
              )}
              <JournalShareActions
                key={entry.updated_at}
                postId={entry.entry_id}
                onShareStatusChange={(active) => setShareStatuses((current) => ({
                  ...current, [entry.entry_id]: active,
                }))}
                text={entry.text}
                place={entry.place_name}
                photos={entry.photo_paths.filter(isSavedPhoto)}
              />
              <div className={styles.actions}>
                <Button size="small" disabled={busy} onClick={() => edit(entry)} aria-label={`Edit post ${entry.order}`}>Edit</Button>
                <Button
                  size="small"
                  variant="plain"
                  className={styles.deletePost}
                  disabled={busy}
                  onClick={() => removePost(entry)}
                  aria-label={`Delete post ${entry.order}`}
                >
                  Delete post
                </Button>
              </div>
            </div>
          </Card>
        </article>
      ))}
    </section>
  )
}
