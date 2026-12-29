import { useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarPlus,
  Clock,
  Info,
  Lock,
  PenLine,
  Route,
  TriangleAlert,
  Wallet,
} from 'lucide-react'
import type { ApiError, Itinerary, TripRead } from '../../api/client'
import {
  Badge,
  Button,
  ButtonLink,
  ErrorState,
  EstimatedBadge,
  LoadingState,
  UnavailableValue,
} from '../../components'
import {
  countTripDays,
  formatDateRange,
  formatMoney,
  formatTime,
  formatWeekdayDate,
  pluralize,
} from '../../lib/format'
import { useSavedTripBudget } from '../../pages/useSavedTripBudget'
import styles from './JournalPage.module.css'

const DAYS_PER_PAGE = 3

export interface SelectedItineraryStop {
  itemId: number
  attractionId: string
  placeName: string
  dayDate: string
  dayNumber: number
  startTime: string
  endTime: string
}

export interface TripOverviewPanelProps {
  trip: TripRead
  itinerary: Itinerary | undefined
  itineraryError: ApiError | undefined
  itineraryLoading: boolean
  onRetryItinerary: () => void
  postCount: number
  activeView: 'overview' | 'write' | 'posts'
  highlightedItemId: number | null
  locateToken: number
  onWriteForStop: (stop: SelectedItineraryStop, triggerEl: HTMLElement | null) => void
  onWriteStandalone: (triggerEl: HTMLElement | null) => void
  onOpenPosts: (triggerEl: HTMLElement | null) => void
  onBackToOverview: () => void
}

export function TripOverviewPanel({
  trip,
  itinerary,
  itineraryError,
  itineraryLoading,
  onRetryItinerary,
  postCount,
  activeView,
  highlightedItemId,
  locateToken,
  onWriteForStop,
  onWriteStandalone,
  onOpenPosts,
  onBackToOverview,
}: TripOverviewPanelProps) {
  const hasBudgetFields = typeof trip.budget === 'number' && Boolean(trip.currency)
  const savedBudget = useSavedTripBudget(trip, { includeLedgerSummary: true })
  const [manualPage, setManualPage] = useState<{ afterToken: number; start: number }>({
    afterToken: 0,
    start: 0,
  })

  const rawDays = itinerary?.days ?? []
  const hasStructuredDays = rawDays.some((day) => typeof day.date === 'string' && day.date.length > 0)
  const days = hasStructuredDays ? rawDays : []
  const maxStart = Math.max(0, days.length - DAYS_PER_PAGE)

  let rawPageStart = manualPage.start
  if (locateToken > manualPage.afterToken && highlightedItemId !== null) {
    const targetDayIndex = days.findIndex((day) =>
      day.items.some((item) => item.item_id === highlightedItemId),
    )
    if (targetDayIndex >= 0) {
      rawPageStart = targetDayIndex
    }
  }
  const pageStart = Math.min(Math.max(0, rawPageStart), maxStart)
  const visibleDays = days.slice(pageStart, pageStart + DAYS_PER_PAGE)

  const scheduledVisitCount = days.reduce((sum, day) => sum + day.items.length, 0)
  const unscheduledCount = Array.isArray(itinerary?.unscheduled) ? itinerary.unscheduled.length : 0
  const hasDateRange = Boolean(trip.start_date && trip.end_date)
  const tripDayCount = hasDateRange ? countTripDays(trip.start_date, trip.end_date) : days.length

  function jumpToStart(nextStart: number) {
    setManualPage({
      afterToken: locateToken,
      start: Math.min(Math.max(0, nextStart), maxStart),
    })
  }

  const gridClassName = [
    styles.dayGrid,
    visibleDays.length === 1 ? styles.dayGridSingle : '',
    visibleDays.length === 2 ? styles.dayGridDouble : '',
  ]
    .filter(Boolean)
    .join(' ')

  const hasNoItinerary = itineraryError?.kind === 'not_found'

  return (
    <section className={styles.overviewSection} aria-labelledby="trip-overview-heading">
      <div className={styles.overviewHeader}>
        <div className={styles.overviewTitleBlock}>
          <span className={styles.eyebrow}>Overview & journal</span>
          <h2 id="trip-overview-heading" className="md-headline-small">
            Your {trip.destination} trip
          </h2>
          <div className={styles.overviewMetaRow}>
            {hasDateRange && (
              <span>
                {pluralize(tripDayCount, 'day')} · {formatDateRange(trip.start_date, trip.end_date)}
              </span>
            )}
            {typeof trip.travellers === 'number' && <span>· {pluralize(trip.travellers, 'traveller')}</span>}
            {typeof itinerary?.version === 'number' && (
              <>
                <span>· Itinerary v{itinerary.version}</span>
                <span>· {pluralize(scheduledVisitCount, 'scheduled visit')}</span>
                {unscheduledCount > 0 && <span>· {pluralize(unscheduledCount, 'unscheduled place')}</span>}
              </>
            )}
            {Array.isArray(trip.interests) && trip.interests.length > 0 && (
              <span>· Interests: {trip.interests.join(', ')}</span>
            )}
          </div>
        </div>

        <div className={styles.overviewHeaderActions}>
          <ButtonLink to={`/trips/${trip.id}/itinerary`} variant="outlined" icon={Route}>
            {hasNoItinerary ? 'Plan daily itinerary' : 'Edit itinerary'}
          </ButtonLink>
          <Button
            variant="filled"
            icon={PenLine}
            onClick={(event) => onWriteStandalone(event.currentTarget)}
          >
            Write a post
          </Button>
          <Button
            variant={activeView === 'posts' ? 'tonal' : 'outlined'}
            icon={BookOpen}
            onClick={(event) => onOpenPosts(event.currentTarget)}
          >
            My posts ({postCount})
          </Button>
          {activeView !== 'overview' && (
            <Button variant="text" onClick={onBackToOverview}>
              Back to trip overview
            </Button>
          )}
        </div>
      </div>

      {itineraryLoading ? (
        <LoadingState label="Loading daily itinerary" rows={3} />
      ) : hasNoItinerary ? (
        <div className={styles.stateCard} role="region" aria-label="Empty daily itinerary">
          <h3 className="md-title-medium">No daily itinerary yet</h3>
          <p className={styles.contextNote}>
            Schedule your days in Itinerary to view stops day by day here, or write a standalone travel post right now
            using any place name.
          </p>
          <div className={styles.actions}>
            <ButtonLink to={`/trips/${trip.id}/itinerary`} variant="tonal" icon={CalendarPlus}>
              Go to Itinerary
            </ButtonLink>
            <Button
              variant="outlined"
              icon={PenLine}
              onClick={(event) => onWriteStandalone(event.currentTarget)}
            >
              Write without itinerary
            </Button>
          </div>
        </div>
      ) : itineraryError ? (
        <ErrorState
          title="Could not load the daily itinerary"
          message={itineraryError.message}
          onRetry={onRetryItinerary}
        />
      ) : itinerary?.is_stale ? (
        <div
          className={`${styles.stateCard} ${styles.stateCardWarning}`}
          role="region"
          aria-label="Outdated daily itinerary"
        >
          <div className={styles.actions}>
            <TriangleAlert size={18} strokeWidth={1.75} aria-hidden="true" />
            <h3 className="md-title-medium">Daily itinerary needs replanning</h3>
          </div>
          <p>
            Trip settings changed after Itinerary v{itinerary.version} was generated. Replan your schedule in Itinerary
            before linking new posts to stops, or write a standalone post by place name.
          </p>
          <div className={styles.actions}>
            <ButtonLink to={`/trips/${trip.id}/itinerary`} variant="filled" icon={Route}>
              Replan in Itinerary
            </ButtonLink>
            <Button
              variant="outlined"
              icon={PenLine}
              onClick={(event) => onWriteStandalone(event.currentTarget)}
            >
              Write standalone post
            </Button>
          </div>
        </div>
      ) : days.length > 0 ? (
        <>
          {days.length > DAYS_PER_PAGE && (
            <div className={styles.pagerBar} role="navigation" aria-label="Trip day groups">
              <Button
                variant="text"
                icon={ArrowLeft}
                disabled={pageStart === 0}
                onClick={() => jumpToStart(pageStart - DAYS_PER_PAGE)}
              >
                Previous days
              </Button>

              <div className={styles.dayPills}>
                <span className={styles.pagerLabel}>
                  Showing Day {pageStart + 1}–Day {Math.min(days.length, pageStart + visibleDays.length)} of{' '}
                  {days.length}
                </span>
                {days.map((day, index) => {
                  const isVisible = index >= pageStart && index < pageStart + visibleDays.length
                  return (
                    <button
                      key={day.date}
                      type="button"
                      className={isVisible ? `${styles.dayPill} ${styles.dayPillActive}` : styles.dayPill}
                      aria-pressed={isVisible}
                      onClick={() => jumpToStart(index)}
                    >
                      Day {index + 1}
                    </button>
                  )
                })}
              </div>

              <Button
                variant="text"
                icon={ArrowRight}
                disabled={pageStart + DAYS_PER_PAGE >= days.length}
                onClick={() => jumpToStart(pageStart + DAYS_PER_PAGE)}
              >
                Next days
              </Button>
            </div>
          )}

          <div className={gridClassName}>
            {visibleDays.map((day, offset) => {
              const dayNumber = pageStart + offset + 1
              return (
                <section
                  key={day.date}
                  className={styles.dayColumn}
                  aria-label={`Day ${dayNumber}`}
                >
                  <header className={styles.dayColumnHeader}>
                    <div>
                      <h3 className={styles.dayColumnTitle}>Day {dayNumber}</h3>
                      <p className={styles.dayColumnDate}>{formatWeekdayDate(day.date)}</p>
                    </div>
                    <Badge tone="neutral">{pluralize(day.items.length, 'stop')}</Badge>
                  </header>

                  {day.items.length === 0 ? (
                    <p className={styles.emptyDayNote}>Nothing scheduled on this day.</p>
                  ) : (
                    <ol className={styles.stopList}>
                      {day.items.map((item) => {
                        const isHighlighted = highlightedItemId === item.item_id
                        const firstReminder = Array.isArray(item.reminders) ? item.reminders[0] : undefined
                        return (
                          <li
                            key={item.item_id}
                            data-stop-item-id={item.item_id}
                            className={
                              isHighlighted
                                ? `${styles.stopCard} ${styles.stopCardHighlighted}`
                                : styles.stopCard
                            }
                          >
                            <div className={styles.stopTopRow}>
                              <span className={styles.stopTime}>
                                {formatTime(item.start_time)}–{formatTime(item.end_time)}
                              </span>
                              {item.attraction.is_custom && (
                                <Badge tone="accent">Custom</Badge>
                              )}
                              {item.locked && (
                                <Badge icon={Lock} tone="neutral">
                                  Locked
                                </Badge>
                              )}
                            </div>

                            <h4 className={styles.stopName}>{item.attraction.name}</h4>

                            <div className={styles.stopRoute}>
                              <Clock size={13} strokeWidth={1.75} aria-hidden="true" />
                              {item.travel_time_status === 'not_applicable' ? (
                                <span>First stop of day</span>
                              ) : (
                                <>
                                  <span>Drive/route:</span>
                                  <UnavailableValue
                                    value={item.travel_time_from_previous_min}
                                    status={item.travel_time_status}
                                    format={(minutes) => `${minutes} min`}
                                    reason="Route time unavailable"
                                  />
                                  {item.travel_time_status === 'available' && item.travel_time_estimate && (
                                    <EstimatedBadge
                                      isEstimate={item.travel_time_estimate.is_estimate}
                                      source={item.travel_time_source}
                                    />
                                  )}
                                </>
                              )}
                            </div>

                            {firstReminder && (
                              <p className={styles.stopReminder}>
                                <Info size={13} strokeWidth={1.75} aria-hidden="true" />
                                <span>{firstReminder}</span>
                              </p>
                            )}

                            <div className={styles.stopActions}>
                              <Button
                                variant="tonal"
                                icon={PenLine}
                                aria-label={`Write about ${item.attraction.name}`}
                                onClick={(event) =>
                                  onWriteForStop(
                                    {
                                      itemId: item.item_id,
                                      attractionId: item.attraction.attraction_id,
                                      placeName: item.attraction.name,
                                      dayDate: day.date,
                                      dayNumber,
                                      startTime: item.start_time,
                                      endTime: item.end_time,
                                    },
                                    event.currentTarget,
                                  )
                                }
                              >
                                Write about this stop
                              </Button>
                            </div>
                          </li>
                        )
                      })}
                    </ol>
                  )}
                </section>
              )
            })}
          </div>
        </>
      ) : null}

      {hasBudgetFields && (
        <section className={styles.budgetBar} aria-label="Trip budget summary">
          <div className={styles.budgetBarHeader}>
            <div className={styles.actions}>
              <Wallet size={18} strokeWidth={1.75} aria-hidden="true" />
              <h3 className="md-title-medium">Budget & spending overview</h3>
            </div>
            <ButtonLink to={`/trips/${trip.id}/budget`} variant="outlined">
              {savedBudget.estimate.state === 'none' ? 'Check prices in Budget' : 'View budget'}
            </ButtonLink>
          </div>

          <div className={styles.budgetMetricsGrid}>
            <div className={styles.budgetMetricCard}>
              <span className={styles.metricLabel}>Trip limit</span>
              <span className={styles.metricValue}>
                {formatMoney(savedBudget.tripLimit, savedBudget.tripCurrency)}
              </span>
              <span className={styles.metricSubtext}>Total trip budget ceiling</span>
            </div>

            <div className={styles.budgetMetricCard}>
              <span className={styles.metricLabel}>Transport & accommodation estimate</span>
              {savedBudget.estimate.state === 'loading' && (
                <span className={styles.metricSubtext}>Loading saved estimate…</span>
              )}
              {savedBudget.estimate.state === 'current' && (
                <>
                  <span className={styles.metricValue}>
                    {formatMoney(savedBudget.estimate.total, savedBudget.estimate.currency)}
                  </span>
                  <span className={savedBudget.estimate.overBudget ? styles.metricOver : styles.metricOk}>
                    {savedBudget.estimate.overBudget
                      ? `${formatMoney(Math.abs(savedBudget.estimate.difference), savedBudget.estimate.currency)} over trip limit`
                      : `${formatMoney(savedBudget.estimate.difference, savedBudget.estimate.currency)} under trip limit`}
                  </span>
                  <span className={styles.metricSubtext}>
                    Transport {formatMoney(savedBudget.estimate.transportAmount, savedBudget.estimate.currency)} · Stay{' '}
                    {formatMoney(savedBudget.estimate.accommodationAmount, savedBudget.estimate.currency)} (
                    {pluralize(savedBudget.estimate.nights, 'night')}, {pluralize(savedBudget.estimate.rooms, 'room')})
                  </span>
                </>
              )}
              {savedBudget.estimate.state === 'partial' && (
                <>
                  <span className={styles.metricSubtext}>
                    Known items:{' '}
                    {savedBudget.estimate.transportAmount !== null
                      ? `Transport ${formatMoney(savedBudget.estimate.transportAmount, savedBudget.estimate.currency)}`
                      : 'Transport missing'}
                    {' · '}
                    {savedBudget.estimate.accommodationAmount !== null
                      ? `Stay ${formatMoney(savedBudget.estimate.accommodationAmount, savedBudget.estimate.currency)}`
                      : 'Stay missing'}
                  </span>
                  <span className={styles.metricSubtext}>
                    Total difference is unavailable until both prices are saved.
                  </span>
                </>
              )}
              {savedBudget.estimate.state === 'stale' && (
                <>
                  <span className={styles.metricSubtext}>
                    Saved {savedBudget.estimate.snapshotCurrency} estimate is outdated after trip changes.
                  </span>
                  <span className={styles.metricSubtext}>Open Budget to recalculate with current trip settings.</span>
                </>
              )}
              {savedBudget.estimate.state === 'none' && (
                <span className={styles.metricSubtext}>No current calculation is available yet.</span>
              )}
              {savedBudget.estimate.state === 'error' && (
                <>
                  <span className={styles.metricSubtext}>
                    Could not load estimate ({savedBudget.estimate.message}).
                  </span>
                  <div>
                    <Button variant="text" onClick={savedBudget.reloadEstimate}>
                      Retry estimate
                    </Button>
                  </div>
                </>
              )}
            </div>

            <div className={styles.budgetMetricCard}>
              <span className={styles.metricLabel}>Recorded ledger expenses</span>
              {savedBudget.ledger.state === 'loading' && (
                <span className={styles.metricSubtext}>Loading recorded expenses…</span>
              )}
              {savedBudget.ledger.state === 'ready' && (
                <>
                  <span className={styles.metricValue}>
                    {formatMoney(savedBudget.ledger.totalExpenses, savedBudget.ledger.currency)}
                  </span>
                  <span className={styles.metricSubtext}>
                    Actual expenses logged separately from cost estimates
                    {savedBudget.ledger.excludedEntryCount > 0
                      ? ` (${pluralize(savedBudget.ledger.excludedEntryCount, 'entry')} in other currencies excluded)`
                      : ''}
                  </span>
                </>
              )}
              {savedBudget.ledger.state === 'error' && (
                <>
                  <span className={styles.metricSubtext}>
                    Could not load ledger summary ({savedBudget.ledger.message}).
                  </span>
                  <div>
                    <Button variant="text" onClick={savedBudget.reloadLedger}>
                      Retry ledger
                    </Button>
                  </div>
                </>
              )}
              {savedBudget.ledger.state === 'idle' && (
                <span className={styles.metricSubtext}>No recorded expenses loaded.</span>
              )}
            </div>
          </div>
        </section>
      )}
    </section>
  )
}
