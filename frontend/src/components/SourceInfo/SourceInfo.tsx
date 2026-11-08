import { formatDateTime } from '../../lib/format'
import styles from './SourceInfo.module.css'

interface SourceInfoProps {
  /** Who provided the data, e.g. "Open-Meteo". */
  source: string | null | undefined
  /** When the data was fetched (ISO date-time). */
  retrievedAt?: string | null
  /** When an article was published (ISO date-time). Used instead of retrievedAt for news. */
  publishedAt?: string | null
}

/**
 * Small footnote line with the source and time of external data, e.g.
 * "Open-Meteo · 30 Oct 2026, 08:00".
 * ALWAYS show it under weather, news, prices and estimates (AGENTS.md rules 6 and 7).
 */
export function SourceInfo({ source, retrievedAt, publishedAt }: SourceInfoProps) {
  const time = publishedAt ?? retrievedAt
  const timeLabel = publishedAt ? 'Published' : 'Retrieved'
  return (
    <p className={styles.sourceInfo}>
      <span className="visually-hidden">Source: </span>
      <span>{source ?? 'Unknown source'}</span>
      {time && (
        <>
          <span aria-hidden="true"> · </span>
          <time dateTime={time} title={`${timeLabel} ${formatDateTime(time)}`}>
            <span className="visually-hidden">{timeLabel} </span>
            {formatDateTime(time)}
          </time>
        </>
      )}
    </p>
  )
}
