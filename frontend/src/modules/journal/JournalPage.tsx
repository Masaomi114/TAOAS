// Owner: journal teammate. Replace and extend this page; do not change shared components, tokens or other modules.

import { BookOpen, Lock, Share2 } from 'lucide-react'
import { apiGet, type EntryRead, type JournalRead } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Badge, EmptyState, ErrorState, GroupedList, GroupedListRow, LoadingState } from '../../components'
import { formatDateTime, pluralize } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import styles from './JournalPage.module.css'

/** The small grey line under an entry: when it changed, photos, linked visit. */
function entryDetails(entry: EntryRead): string {
  const parts = [`Updated ${formatDateTime(entry.updated_at)}`]
  if (entry.photo_paths.length > 0) {
    parts.push(pluralize(entry.photo_paths.length, 'photo'))
  }
  if (entry.itinerary_item_id !== null) {
    parts.push('Linked to an itinerary visit')
  }
  return parts.join(' · ')
}

/** /trips/:tripId/journal — the trip journal and which entries are shared. */
export function JournalPage() {
  const trip = useCurrentTrip()
  const { data: journal, error, isLoading, reload } = useApi(`journal-${trip.id}`, () =>
    apiGet<JournalRead>(`/api/journal/trip/${trip.id}`),
  )

  if (isLoading) {
    return <LoadingState label="Loading journal" rows={3} />
  }
  if (error?.kind === 'not_found') {
    return (
      <EmptyState
        icon={BookOpen}
        title="No journal yet"
        message="Start a journal to keep notes and photos from this trip."
      />
    )
  }
  if (error || !journal) {
    return <ErrorState title="Could not load the journal" message={error?.message ?? ''} onRetry={reload} />
  }

  const sharedCount = journal.entries.filter((entry) => entry.is_shared).length

  return (
    <section className={styles.page} aria-labelledby="journal-heading">
      <div className={styles.heading}>
        <h2 id="journal-heading" className="text-title2">
          {journal.title}
        </h2>
        <p className="text-footnote text-secondary">
          {pluralize(journal.entries.length, 'entry', 'entries')} · {sharedCount} shared
        </p>
      </div>

      {journal.entries.length === 0 ? (
        <EmptyState icon={BookOpen} title="No entries yet" message="Entries you write will appear here." />
      ) : (
        <GroupedList header="Entries">
          {journal.entries.map((entry) => (
            <GroupedListRow
              key={entry.entry_id}
              title={entry.text}
              subtitle={entry.notes ?? undefined}
              value={
                entry.is_shared ? (
                  <Badge tone="accent" icon={Share2}>
                    Shared
                  </Badge>
                ) : (
                  <Badge icon={Lock}>Private</Badge>
                )
              }
            >
              <span className="text-footnote text-secondary tabular-nums">{entryDetails(entry)}</span>
            </GroupedListRow>
          ))}
        </GroupedList>
      )}
    </section>
  )
}
