import { useEffect, useId, useState } from 'react'
import { CircleAlert, CircleCheck, Compass, MessageCircle } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { ApiError, apiPatch, apiPost, type AnalyzeRequest, type AnalyzeResponse, type TripRead, type TripUpdate } from '../../api/client'
import { Button, ButtonLink } from '../../components'
import { countTripDays, formatDateRange, formatDateTime, pluralize } from '../../lib/format'
import { findDestination, resolveDestination } from '../../lib/malaysiaDestinations'
import { useCurrentTrip, useUpdateCurrentTrip } from '../../pages/tripContext'
import { wasTripJustCreated } from '../../pages/tripCreateOrigin'
import { TripDraftProvider } from '../../pages/TripDraftProvider'
import { ChatSessionProvider } from './AssistantLayout'
import { newChatValue } from './chatSession'
import { DestinationChat } from './DestinationChatPage'
import { analyzeRequest } from './destinationAnalysis'
import styles from './TripDestinationPage.module.css'

/** The two factors scored from the attraction catalogue (the others are still examples). */
const FACTOR_LABELS: Record<string, string> = {
  cultural_sites: 'Culture',
  natural_attractions: 'Nature',
}

/** A 0–1 score as a whole percentage. */
function percent(score: number): string {
  return `${Math.round(score * 100)}%`
}

type Analysis =
  | { state: 'idle' }
  | { state: 'loading'; culture: number }
  | { state: 'done'; culture: number; result: AnalyzeResponse }
  | { state: 'error'; culture: number; message: string }

/**
 * /trips/:tripId/destination — the saved trip's destination (design trip p. 4).
 *
 * Shows what was saved, never an empty chat and never a second "create".
 * "Trip saved" appears only on the first visit right after creating the trip.
 * Checking the destination is optional: only "Check destination" calls the
 * analysis, scored from the attraction catalogue with the user's culture /
 * nature balance. Moving the slider makes an earlier result out of date.
 * The page's next step ("Continue to Budget") comes from the trip frame.
 */
export function TripDestinationPage() {
  const trip = useCurrentTrip()
  const updateTrip = useUpdateCurrentTrip()
  const [applied, setApplied] = useState<TripRead>()
  const location = useLocation()
  const navigate = useNavigate()
  const sliderId = useId()
  // Read once: the hand-over from the create form is cleared right away.
  const [justCreated] = useState(() => wasTripJustCreated(location.state))
  const [culture, setCulture] = useState(50)
  const [analysis, setAnalysis] = useState<Analysis>({ state: 'idle' })

  useEffect(() => {
    if (wasTripJustCreated(location.state)) {
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location.pathname, location.state, navigate])

  const catalogueName = resolveDestination(trip.destination)
  async function applyDestination(destination: string) {
    const updated = await apiPatch<TripRead, TripUpdate>(`/api/trips/${trip.id}`, { destination })
    setAnalysis({ state: 'idle' })
    setApplied(updated)
    updateTrip(updated)
  }
  const catalogueEntry = catalogueName ? findDestination(catalogueName) : undefined
  const dayCount = countTripDays(trip.start_date, trip.end_date)
  const savedChat = newChatValue(1)
  savedChat.mode = 'planning'
  savedChat.context = {
    ...savedChat.context,
    originCountry: trip.origin,
    destination: catalogueName ?? trip.destination,
    start: trip.start_date,
    duration: String(dayCount),
    preferences: [...trip.interests, trip.request_text].map((value) => value?.trim()).filter(Boolean).join(', '),
  }
  const isOutdated = analysis.state === 'done' && analysis.culture !== culture

  async function checkDestination() {
    const requested = culture
    // A previous destination can still have an in-flight check with the same slider value.
    const pending: Analysis = { state: 'loading', culture: requested }
    setAnalysis(pending)
    try {
      const result = await apiPost<AnalyzeResponse, AnalyzeRequest>(
        '/api/destination/analyze',
        analyzeRequest(trip.id, requested),
      )
      // Only an answer for this trip and this request counts.
      setAnalysis((current) => {
        if (current !== pending) return current
        return result.trip_id === trip.id
          ? { state: 'done', culture: requested, result }
          : { state: 'error', culture: requested, message: 'The destination check gave an answer for another trip. Please try again.' }
      })
    } catch (error) {
      const message =
        error instanceof ApiError && error.kind === 'validation'
          ? 'The destination check does not support this destination.'
          : 'The destination check is not available right now. You can continue planning without it.'
      setAnalysis((current) =>
        current === pending
          ? { state: 'error', culture: requested, message }
          : current,
      )
    }
  }

  return (
    <div className={styles.page}>
      {justCreated && !applied && (
        <p className={styles.saved} role="status">
          <CircleCheck size={20} strokeWidth={1.75} aria-hidden="true" />
          Trip saved. Next, work out the budget, or jump to any section on the left.
        </p>
      )}

      <section className={styles.card} aria-labelledby={`${sliderId}-trip`}>
        <h2 id={`${sliderId}-trip`} className="md-title-large">
          {trip.destination}
        </h2>
        <p className={styles.where}>
          {catalogueEntry && !catalogueEntry.isRegion ? `${catalogueEntry.region}, Malaysia` : 'Malaysia'}
        </p>
        <dl className={styles.facts}>
          <div>
            <dt>Dates</dt>
            <dd>
              {formatDateRange(trip.start_date, trip.end_date)} · {pluralize(dayCount, 'day')}
            </dd>
          </div>
          <div>
            <dt>From</dt>
            <dd>{trip.origin}</dd>
          </div>
          <div>
            <dt>Interests</dt>
            <dd>{trip.interests.length > 0 ? trip.interests.join(', ') : 'None added'}</dd>
          </div>
          <div>
            <dt>Special requests</dt>
            <dd>{trip.request_text ?? 'None added'}</dd>
          </div>
        </dl>
      </section>

      {catalogueName && (
        <section className={styles.card} aria-labelledby={`${sliderId}-goals`}>
          <h2 id={`${sliderId}-goals`} className="md-title-medium">Destination analysis</h2>
          {applied?.id === trip.id && applied.updated_at === trip.updated_at && (
            <p className={styles.saved} role="status">
              <CircleCheck size={20} aria-hidden="true" />
              Destination updated to {trip.destination}.
            </p>
          )}
          <TripDraftProvider key={JSON.stringify([trip.id, savedChat.context])}>
            <ChatSessionProvider initialChat={savedChat}>
              <DestinationChat embedded savedTrip={{ destination: catalogueName, start: trip.start_date, end: trip.end_date, apply: applyDestination }} />
            </ChatSessionProvider>
          </TripDraftProvider>
        </section>
      )}

      <section className={styles.card} aria-labelledby={`${sliderId}-check`}>
        <div className={styles.cardHeader}>
          <Compass size={24} strokeWidth={1.75} aria-hidden="true" />
          <div>
            <h2 id={`${sliderId}-check`} className="md-title-medium">
              Attraction catalogue <span className={styles.optional}>Optional</span>
            </h2>
            <p className={styles.help}>
              Scores how well {trip.destination} fits a mix of culture and nature, from the attraction catalogue.
              Skipping it does not affect your trip.
            </p>
          </div>
        </div>

        {catalogueName === null ? (
          <div className={styles.notice} role="note">
            <CircleAlert size={20} strokeWidth={1.75} aria-hidden="true" />
            <p>
              “{trip.destination}” is not in the Malaysian destination list, so it cannot be checked. This trip
              stays as it is; you can still plan its budget, itinerary and journal.
            </p>
          </div>
        ) : (
          <>
            <div className={styles.balance}>
              <label htmlFor={sliderId} className={styles.balanceLabel}>
                Culture and nature balance
              </label>
              <div className={styles.balanceRow}>
                <span>Culture {culture}%</span>
                <input
                  id={sliderId}
                  type="range"
                  min={0}
                  max={100}
                  step={10}
                  value={culture}
                  aria-valuetext={`Culture ${culture}%, nature ${100 - culture}%`}
                  onChange={(event) => setCulture(Number(event.target.value))}
                  className={styles.slider}
                />
                <span>Nature {100 - culture}%</span>
              </div>
            </div>

            <div className={styles.actions}>
              <Button
                variant="tonal"
                onClick={checkDestination}
                loading={analysis.state === 'loading'}
              >
                {analysis.state === 'done' && !isOutdated ? 'Check again' : 'Check destination'}
              </Button>
              <ButtonLink to="/destination" variant="text" icon={MessageCircle}>
                Ask the travel assistant
              </ButtonLink>
            </div>

            {analysis.state === 'error' && (
              <p className={styles.error} role="alert">
                <CircleAlert size={20} strokeWidth={1.75} aria-hidden="true" />
                {analysis.message}
              </p>
            )}

            {analysis.state === 'done' && (
              <div className={styles.result} aria-live="polite">
                {isOutdated && (
                  <p className={styles.notice} role="status">
                    <CircleAlert size={20} strokeWidth={1.75} aria-hidden="true" />
                    You changed the balance. Check again to update the score.
                  </p>
                )}
                <div className={isOutdated ? styles.stale : undefined}>
                  <p className={styles.total}>
                    <span className={styles.totalLabel}>Destination fit</span>
                    <span className={styles.totalValue}>
                      {analysis.result.total_score === null ? 'No data' : percent(analysis.result.total_score)}
                    </span>
                    <span className={styles.totalNote}>
                      for Culture {analysis.culture}% · Nature {100 - analysis.culture}%
                    </span>
                  </p>
                  <ul className={styles.factors}>
                    {analysis.result.factors
                      .filter((factor) => factor.name in FACTOR_LABELS)
                      .map((factor) => (
                        <li key={factor.name} className={styles.factor}>
                          <span className={styles.factorName}>{FACTOR_LABELS[factor.name]}</span>
                          <span className={styles.factorScore}>
                            {factor.status === 'available' && factor.normalized_score !== null
                              ? percent(factor.normalized_score)
                              : 'No data'}
                          </span>
                          <span className={styles.factorDetail}>{factor.explanation}</span>
                          {factor.source && (
                            <span className={styles.factorSource}>
                              Source: {factor.source}
                              {factor.retrieved_at ? ` · ${formatDateTime(factor.retrieved_at)}` : ''}
                            </span>
                          )}
                        </li>
                      ))}
                  </ul>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
