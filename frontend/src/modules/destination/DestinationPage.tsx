// Owner: destination teammate. Replace and extend this page; do not change shared components, tokens or other modules.

import { BadgeCheck, CloudSun, TriangleAlert } from 'lucide-react'
import {
  apiGet,
  apiPost,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type DestinationSummary,
} from '../../api/client'
import { useApi } from '../../api/useApi'
import {
  Badge,
  Card,
  ErrorState,
  GroupedList,
  GroupedListRow,
  LoadingState,
  SourceInfo,
  UnavailableValue,
} from '../../components'
import { formatPercent } from '../../lib/format'
import { useCurrentTrip } from '../../pages/tripContext'
import styles from './DestinationPage.module.css'

/** Example factor weights until the page lets the user choose them (they must sum to 1). */
const DEFAULT_FACTORS: AnalyzeRequest['factors'] = [
  { name: 'natural_attractions', weight: 0.3 },
  { name: 'cultural_sites', weight: 0.3 },
  { name: 'weather', weight: 0.2 },
  { name: 'safety_news', weight: 0.2 },
]

/** "natural_attractions" → "Natural attractions" */
function factorLabel(name: string): string {
  const words = name.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

interface DestinationData {
  summary: DestinationSummary
  analysis: AnalyzeResponse
}

/** /trips/:tripId/destination — the destination score, factors, weather and news. */
export function DestinationPage() {
  const trip = useCurrentTrip()
  const { data, error, isLoading, reload } = useApi<DestinationData>(`destination-${trip.id}`, async () => {
    // Two calls at the same time: the summary (weather) and the factor analysis.
    const [summary, analysis] = await Promise.all([
      apiGet<DestinationSummary>(`/api/destination/${trip.id}/summary`),
      apiPost<AnalyzeResponse, AnalyzeRequest>('/api/destination/analyze', {
        trip_id: trip.id,
        factors: DEFAULT_FACTORS,
      }),
    ])
    return { summary, analysis }
  })

  if (isLoading) {
    return <LoadingState label="Loading destination" rows={4} />
  }
  if (error || !data) {
    return <ErrorState title="Could not load the destination" message={error?.message ?? ''} onRetry={reload} />
  }

  const { summary, analysis } = data
  const availableCount = analysis.factors.filter((factor) => factor.status === 'available').length
  const weather = summary.weather_summary

  return (
    <section className={styles.page} aria-labelledby="destination-heading">
      <h2 id="destination-heading" className="text-title2">
        Destination
      </h2>

      <div className={styles.overview}>
        <Card title="Destination score">
          <p className={styles.score}>
            <UnavailableValue value={analysis.total_score} format={formatPercent} reason="No factor has data yet" />
          </p>
          <p className="text-footnote text-secondary">
            Based on {availableCount} of {analysis.factors.length} factors with data. Missing data does not count for
            or against the destination.
          </p>
        </Card>

        <Card
          title={
            <span className={styles.cardTitle}>
              <CloudSun size={16} strokeWidth={1.75} aria-hidden="true" />
              Weather
            </span>
          }
        >
          <UnavailableValue
            value={weather}
            status={summary.weather_summary_status}
            reason="No weather data yet"
            format={(summaryData) => (
              <div className={styles.weather}>
                <p className={styles.temperature}>
                  {Math.round(summaryData.temperature_c)}°C
                  <span className={styles.condition}>{summaryData.condition}</span>
                </p>
                {summaryData.warnings.length > 0 && (
                  <ul className={styles.warnings}>
                    {summaryData.warnings.map((warning) => (
                      <li key={warning}>
                        <TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
                        {warning}
                      </li>
                    ))}
                  </ul>
                )}
                <SourceInfo source={summaryData.source} retrievedAt={summaryData.retrieved_at} />
              </div>
            )}
          />
        </Card>
      </div>

      <GroupedList header="Factors">
        {analysis.factors.map((factor) => (
          <GroupedListRow
            key={factor.name}
            title={factorLabel(factor.name)}
            subtitle={`Weight ${formatPercent(factor.weight)} · ${factor.explanation}`}
            value={
              <UnavailableValue value={factor.normalized_score} status={factor.status} format={formatPercent} />
            }
          >
            {factor.status === 'available' && <SourceInfo source={factor.source} retrievedAt={factor.retrieved_at} />}
          </GroupedListRow>
        ))}
      </GroupedList>

      <GroupedList header="News">
        {analysis.news.length === 0 ? (
          <GroupedListRow title="No recent news" subtitle="Nothing relevant was found for this destination." />
        ) : (
          analysis.news.map((article) => (
            <GroupedListRow
              key={article.title}
              title={article.title}
              subtitle={`Relevance ${formatPercent(article.relevance)}`}
              value={
                article.verified ? (
                  <Badge icon={BadgeCheck}>Verified</Badge>
                ) : (
                  <Badge title="The source could not be verified">Unverified</Badge>
                )
              }
            >
              <SourceInfo source={article.source} publishedAt={article.published_at} />
            </GroupedListRow>
          ))
        )}
      </GroupedList>
    </section>
  )
}
