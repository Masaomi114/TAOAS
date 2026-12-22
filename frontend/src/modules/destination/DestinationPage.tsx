// Owner: destination teammate. Replace and extend this page; do not change shared components, tokens or other modules.

// Not mounted any more: /trips/:tripId/destination shows TripDestinationPage,
// and /destination shows DestinationChatPage. Kept for its weather, news and
// suggest-weights code, which still uses example data.

import { BadgeCheck, CloudSun, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import {
  apiGet,
  apiPost,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type DestinationSummary,
  type Schemas,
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
  TextArea,
  Button,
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
export function LegacyDestinationPage() {
  const trip = useCurrentTrip()
  const [requestText, setRequestText] = useState(trip.request_text ?? '')
  const [suggestions, setSuggestions] = useState<Schemas['SuggestedFactor'][]>([])
  const [suggestionError, setSuggestionError] = useState('')
  const [isSuggesting, setIsSuggesting] = useState(false)
  const [analysisOverride, setAnalysisOverride] = useState<AnalyzeResponse | null>(null)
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
  const displayedAnalysis = analysisOverride ?? analysis
  const availableCount = displayedAnalysis.factors.filter((factor) => factor.status === 'available').length
  const weather = summary.weather_summary

  async function requestWeightSuggestions() {
    setIsSuggesting(true)
    setSuggestionError('')
    try {
      const result = await apiPost<Schemas['SuggestWeightsResponse'], Schemas['SuggestWeightsRequest']>(
        '/api/destination/suggest-weights',
        { request_text: requestText },
      )
      setSuggestions(result.factors)
    } catch (requestError) {
      setSuggestionError(requestError instanceof Error ? requestError.message : 'Could not suggest weights.')
    } finally {
      setIsSuggesting(false)
    }
  }

  async function analyzeWithSuggestedWeights() {
    const result = await apiPost<AnalyzeResponse, AnalyzeRequest>('/api/destination/analyze', {
      trip_id: trip.id,
      factors: suggestions.map(({ name, suggested_weight }) => ({ name, weight: suggested_weight })),
    })
    setAnalysisOverride(result)
  }

  return (
    <section className={styles.page} aria-labelledby="destination-heading">
      <h2 id="destination-heading" className="text-title2">
        Destination
      </h2>

      <Card title="Personalize your analysis">
        <TextArea
          label="Travel preferences / 旅行偏好"
          value={requestText}
          onChange={setRequestText}
          hint="Describe what matters to you in English or Chinese. / 用中文或英文描述你的偏好。"
          placeholder="例如：我喜欢自然景观，也很重视天气和安全。"
        />
        <Button onClick={requestWeightSuggestions} loading={isSuggesting} disabled={!requestText.trim()}>
          Suggest weights / 推荐权重
        </Button>
        {suggestionError && <p role="alert">{suggestionError}</p>}
        {suggestions.length > 0 && (
          <>
            <GroupedList header="Suggested factors / 建议因素">
              {suggestions.map((factor) => (
                <GroupedListRow
                  key={factor.name}
                  title={factorLabel(factor.name)}
                  subtitle={factor.matched_keywords.length > 0
                    ? `Matched / 匹配：${factor.matched_keywords.join(', ')}`
                    : 'No keyword match / 未匹配关键词'}
                  value={formatPercent(factor.suggested_weight)}
                />
              ))}
            </GroupedList>
            <Button variant="primary" onClick={analyzeWithSuggestedWeights}>
              Use these weights / 使用建议权重
            </Button>
          </>
        )}
      </Card>

      <div className={styles.overview}>
        <Card title="Destination score">
          <p className={styles.score}>
            <UnavailableValue value={displayedAnalysis.total_score} format={formatPercent} reason="No factor has data yet" />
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
        {displayedAnalysis.factors.map((factor) => (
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
        {displayedAnalysis.news.length === 0 ? (
          <GroupedListRow title="No recent news" subtitle="Nothing relevant was found for this destination." />
        ) : (
          displayedAnalysis.news.map((article) => (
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
