import { useId, useRef, useState, type FormEvent } from 'react'
import { BookOpen, Lock } from 'lucide-react'
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, type EntryRead, type Itinerary, type JournalRead, type Schemas } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Badge, Button, Card, EmptyState, ErrorState, LoadingState, TextArea, TextField } from '../../components'
import { formatDateTime, pluralize } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import styles from './JournalPage.module.css'

type EntryCreate = Schemas['EntryCreate']
type EntryUpdate = Schemas['EntryUpdate']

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
  const [text, setText] = useState('')
  const [notes, setNotes] = useState('')
  const [place, setPlace] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [deleteMessage, setDeleteMessage] = useState('')
  const busy = saving || deleting
  const canSave = Boolean(place.trim() && text.trim())

  function edit(entry?: EntryRead) {
    setEditingId(entry?.entry_id ?? null)
    setText(entry?.text ?? '')
    setNotes(entry?.notes ?? '')
    setPlace(entry?.place_name ?? '')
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
      const place = entry.place_name?.trim()
      const confirmation = [
        place ? `Delete the post at ${place}?` : 'Delete this post?',
      ].filter(Boolean).join('\n\n')
      if (!window.confirm(confirmation)) return

      await apiDelete(entryPath)
      if (editingId === entry.entry_id) edit()
      setDeleteMessage('Post deleted.')
      reload()
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Could not delete the post.')
    } finally {
      setDeleting(false)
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
      <div className={styles.heading}>
        <h2 id="journal-heading" className="text-title2">{journal?.title ?? 'Travel journal'}</h2>
        <p className="text-footnote text-secondary">{pluralize(entries.length, 'post')}</p>
      </div>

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
            value={text}
            onChange={setText}
            maxLength={50000}
            disabled={busy}
          />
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
                  <Badge icon={Lock}>Private</Badge>
                </div>
              </header>
              {entry.text && <p className={styles.content}>{entry.text}</p>}
              {entry.itinerary_item_id !== null && (
                <p className="text-footnote text-secondary">Linked to an itinerary visit</p>
              )}
              {entry.notes && (
                <div className={`${styles.heading} text-footnote text-secondary`}>
                  <span>Private notes</span>
                  <p className={styles.content}>{entry.notes}</p>
                </div>
              )}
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
