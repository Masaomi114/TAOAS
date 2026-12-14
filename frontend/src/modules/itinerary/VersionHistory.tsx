// Owner: itinerary teammate.

import { useState } from 'react'
import { History } from 'lucide-react'
import type { ItineraryVersionPage, ItineraryVersionSummary } from '../../api/client'
import { useApi } from '../../api/useApi'
import { Badge, Button, Card, ErrorState, LoadingState } from '../../components'
import { formatDateTime } from '../../lib/format'
import { listVersions } from './itineraryApi'
import { CHANGE_KIND_LABELS } from './labels'
import styles from './ItineraryForms.module.css'

interface VersionHistoryProps {
  tripId: number
  /** The current version number; the list reloads when it changes. */
  currentVersion: number
  /** The version being viewed, or null for the current one. */
  selectedVersion: number | null
  onSelect: (version: number | null) => void
}

/** Saved versions, newest first; older versions open read-only. */
export function VersionHistory({ tripId, currentVersion, selectedVersion, onSelect }: VersionHistoryProps) {
  const { data: firstPage, error, isLoading, reload } = useApi<ItineraryVersionPage>(
    `itinerary-versions-${tripId}-${currentVersion}`,
    () => listVersions(tripId, null),
  )
  // Older pages loaded with "Show older versions", keyed by the first page they follow.
  const [olderPages, setOlderPages] = useState<{ after: ItineraryVersionPage; pages: ItineraryVersionPage[] }>()
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null)

  if (isLoading) {
    return <LoadingState label="Loading versions" rows={2} />
  }
  if (error || !firstPage) {
    return <ErrorState title="Could not load the versions" message={error?.message ?? ''} onRetry={reload} />
  }

  const extraPages = olderPages?.after === firstPage ? olderPages.pages : []
  const pages = [firstPage, ...extraPages]
  const versions: ItineraryVersionSummary[] = pages.flatMap((page) => page.items)
  const lastPage = pages[pages.length - 1]

  async function loadOlder() {
    if (!lastPage.next_cursor) return
    setIsLoadingMore(true)
    setLoadMoreError(null)
    try {
      const page = await listVersions(tripId, lastPage.next_cursor)
      setOlderPages({ after: firstPage, pages: [...extraPages, page] })
    } catch {
      setLoadMoreError('Could not load older versions.')
    } finally {
      setIsLoadingMore(false)
    }
  }

  return (
    <Card
      size="regular"
      title={
        <span className={styles.cardTitle}>
          <History size={16} strokeWidth={1.75} aria-hidden="true" />
          Version history
        </span>
      }
    >
      <ul className={styles.versionList}>
        {versions.map((version) => {
          const isViewed = version.is_current ? selectedVersion === null : selectedVersion === version.version
          return (
            <li
              key={version.version}
              className={isViewed ? `${styles.version} ${styles.versionSelected}` : styles.version}
            >
              <span className={styles.versionLabel}>
                Version {version.version} · {CHANGE_KIND_LABELS[version.change_kind]} ·{' '}
                {formatDateTime(version.generated_at)}
                {version.is_current && <Badge tone="accent">Current</Badge>}
              </span>
              {!isViewed && (
                <Button
                  size="small"
                  variant="plain"
                  onClick={() => onSelect(version.is_current ? null : version.version)}
                >
                  View
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {lastPage.has_more && (
        <Button size="small" variant="plain" loading={isLoadingMore} onClick={loadOlder}>
          Show older versions
        </Button>
      )}
      {loadMoreError && (
        <p role="alert" className={styles.error}>
          {loadMoreError}
        </p>
      )}
    </Card>
  )
}
