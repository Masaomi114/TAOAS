import { LockKeyhole } from 'lucide-react'
import { apiGet, type DataSourceRead } from '../api/client'
import { useApi } from '../api/useApi'
import { EmptyState, ErrorState, LargeTitleHeader, LoadingState } from '../components'
import { DataSourceSection } from './DataSourceSection'
import styles from './DataSourcesPage.module.css'

/**
 * /settings/data-sources — where the integration lead chooses which outside
 * service (weather, places, news, routes) TAOAS uses, adds API keys and
 * tests connections. Changes apply to the next request; no restart needed.
 *
 * Shared page owned by the integration lead.
 */
export function DataSourcesPage() {
  const { data, error, isLoading, reload } = useApi('datasources', () =>
    apiGet<DataSourceRead[]>('/api/datasources'),
  )

  return (
    <div className={styles.page}>
      <LargeTitleHeader title="Data Sources" />
      <p className={styles.intro}>
        Choose where TAOAS gets outside data. Changes apply to the next request right away; there is no need
        to restart the backend.
      </p>

      {isLoading && <LoadingState label="Loading data sources" rows={4} />}

      {error?.kind === 'forbidden' && (
        <EmptyState
          icon={LockKeyhole}
          title="Only the integration lead can change data sources"
          message="Ask the integration lead if a data source needs to change."
        />
      )}

      {error && error.kind !== 'forbidden' && (
        <ErrorState title="Could not load data sources" message={error.message} onRetry={reload} />
      )}

      {data && (
        <div className={styles.sections}>
          {data.map((service) => (
            <DataSourceSection key={service.service} initialService={service} />
          ))}
        </div>
      )}
    </div>
  )
}
