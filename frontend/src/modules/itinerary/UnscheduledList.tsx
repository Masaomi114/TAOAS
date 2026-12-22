// Owner: itinerary teammate.

import { CircleSlash } from 'lucide-react'
import type { Itinerary } from '../../api/client'
import { Badge, Card } from '../../components'
import { pluralize } from '../../lib/format'
import { ATTRACTION_TYPE_LABELS, PRIORITY_LABELS } from './labels'
import styles from './ItineraryForms.module.css'

/** One attraction the planner left out (only when "Leave lowest priority out" was chosen). */
export type UnscheduledEntry = Itinerary['unscheduled'][number]

interface UnscheduledListProps {
  entries: UnscheduledEntry[]
}

/** Shows the chosen attractions that did not fit, with the reason; renders nothing when all fitted. */
export function UnscheduledList({ entries }: UnscheduledListProps) {
  if (entries.length === 0) {
    return null
  }
  return (
    <Card
      size="regular"
      title={
        <span className={styles.cardTitle}>
          <CircleSlash size={16} strokeWidth={1.75} aria-hidden="true" />
          {pluralize(entries.length, 'attraction')} not scheduled
        </span>
      }
    >
      <div className={styles.panel}>
        <ul className={styles.attractionList}>
          {entries.map((entry) => (
            <li key={entry.attraction.attraction_id} className={styles.attraction}>
              <div className={styles.unscheduledText}>
                <span className={styles.unscheduledName}>{entry.attraction.name}</span>
                <span className={styles.attractionMeta}>{ATTRACTION_TYPE_LABELS[entry.attraction.type]}</span>
                <span className={styles.hint}>{entry.message}</span>
              </div>
              <Badge tone={entry.priority === 'high' ? 'accent' : 'neutral'}>{PRIORITY_LABELS[entry.priority]}</Badge>
            </li>
          ))}
        </ul>
        <p className={styles.hint}>
          These were left out so that no day has more than four visits. Choose Plan again to change priorities or
          the day window.
        </p>
      </div>
    </Card>
  )
}
