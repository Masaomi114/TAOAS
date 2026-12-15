import { Button } from '../components'
import type { DraftField } from '../lib/tripDraft'
import { useTripDraft } from './tripDraftContext'
import styles from './DraftSuggestions.module.css'

const FIELD_LABELS: Record<DraftField, string> = {
  origin: 'From',
  destination: 'Destination',
  start_date: 'Start date',
  end_date: 'End date',
  travellers: 'Travellers',
  budget: 'Budget limit',
  currency: 'Currency',
  interests: 'Interests',
  request_text: 'Special requests',
}

/**
 * Values the assistant proposed for fields the user already filled in. They
 * never replace the user's value by themselves: the user picks "Use" or
 * "Keep mine". Shows nothing when there is no pending suggestion. The
 * destination is left out: it is confirmed against the Malaysian list instead.
 */
export function DraftSuggestions() {
  const draft = useTripDraft()
  const pending = (Object.entries(draft.suggestions) as [DraftField, string][]).filter(
    ([field]) => field !== 'destination',
  )
  if (pending.length === 0) return null

  return (
    <section className={styles.box} aria-label="Suggestions from the assistant">
      <p className={styles.title}>The assistant suggests</p>
      <ul className={styles.list}>
        {pending.map(([field, value]) => (
          <li key={field} className={styles.item}>
            <span>
              {FIELD_LABELS[field]}: <strong>{value || 'empty'}</strong> (you have {draft.fields[field] || 'nothing'})
            </span>
            <span className={styles.actions}>
              <Button variant="tonal" onClick={() => draft.acceptSuggestion(field)} aria-label={`Use ${value} for ${FIELD_LABELS[field]}`}>
                Use
              </Button>
              <Button variant="text" onClick={() => draft.dismissSuggestion(field)} aria-label={`Keep my ${FIELD_LABELS[field]}`}>
                Keep mine
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
