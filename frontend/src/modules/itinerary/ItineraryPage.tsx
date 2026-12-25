// Owner: itinerary teammate. Desktop MD3 2-column itinerary planner and conflict recovery (F11, U10).

import { useRef, useState, type KeyboardEvent } from 'react'
import {
  BookOpen,
  CalendarPlus,
  Clock,
  Info,
  Lock,
  MapPinPlus,
  SlidersHorizontal,
  TriangleAlert,
  Wallet,
} from 'lucide-react'
import {
  apiGet,
  ApiError,
  type Conflict,
  type Itinerary,
  type ItineraryItem,
  type TripRead,
} from '../../api/client'
import { useApi } from '../../api/useApi'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  ErrorState,
  EstimatedBadge,
  LoadingState,
  SourceInfo,
  UnavailableValue,
} from '../../components'
import { formatDateTime, formatMoney, formatTime, formatWeekdayDate, pluralize } from '../../lib/format'
import { useCurrentTrip, useUpdateCurrentTrip } from '../../pages/tripContext'
import { useSavedTripBudget, type UseSavedTripBudgetResult } from '../../pages/useSavedTripBudget'
import { AddVisitPanel } from './AddVisitPanel'
import { GeneratePanel } from './GeneratePanel'
import { ItemEditor, type ItemChanges } from './ItemEditor'
import { loadItinerary, removeItem, updateItem } from './itineraryApi'
import { ATTRACTION_TYPE_LABELS, CHANGE_KIND_LABELS, PRIORITY_LABELS, saveErrorMessage } from './labels'
import { UnscheduledList } from './UnscheduledList'
import { VersionHistory } from './VersionHistory'
import styles from './ItineraryPage.module.css'

/** Collect the IDs of all items that appear in at least one conflict. */
function itemIdsWithConflicts(conflicts: Conflict[]): Set<number> {
  return new Set(conflicts.flatMap((conflict) => conflict.item_ids))
}

interface SelectedVisit {
  item: ItineraryItem
  day: string
  dayNumber: number
}

/** Re-match the selected item_id in the shown version, or fall back to its first visit. */
function resolveSelectedVisit(itinerary: Itinerary | undefined, selectedItemId: number | null): SelectedVisit | null {
  if (!itinerary) return null
  let firstVisit: SelectedVisit | null = null
  for (let dayIndex = 0; dayIndex < itinerary.days.length; dayIndex += 1) {
    const day = itinerary.days[dayIndex]
    for (const item of day.items) {
      const candidate: SelectedVisit = { item, day: day.date, dayNumber: dayIndex + 1 }
      if (!firstVisit) firstVisit = candidate
      if (selectedItemId !== null && item.item_id === selectedItemId) {
        return candidate
      }
    }
  }
  return firstVisit
}

/** /trips/:tripId/itinerary — plan, edit and review the day-by-day timeline of the trip. */
export function ItineraryPage() {
  const trip = useCurrentTrip()
  const updateTrip = useUpdateCurrentTrip()
  const hasBudgetFields = typeof trip.budget === 'number' && Boolean(trip.currency)
  const savedBudget = useSavedTripBudget(trip, { includeLedgerSummary: true })
  const current = useApi(`itinerary-${trip.id}`, () => loadItinerary(trip.id, null))
  // null: show the current version; a number: show that saved version read-only.
  const [viewedVersion, setViewedVersion] = useState<number | null>(null)
  const viewed = useApi(`itinerary-${trip.id}-version-${viewedVersion}`, () =>
    viewedVersion === null ? Promise.resolve(undefined) : loadItinerary(trip.id, viewedVersion),
  )
  // Mutually exclusive right-pane mode: 'none' shows selected visit details; 'plan' or 'add' opens that form.
  const [openPanel, setOpenPanel] = useState<'none' | 'plan' | 'add'>('none')
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null)
  const pageRef = useRef<HTMLElement | null>(null)
  const lastPanelTrigger = useRef<'plan' | 'add' | null>(null)

  const isPlannerOpen = openPanel === 'plan'

  function openSidePanel(panel: 'plan' | 'add') {
    lastPanelTrigger.current = panel
    setOpenPanel(panel)
  }

  function closeSidePanel() {
    const trigger = lastPanelTrigger.current
    lastPanelTrigger.current = null
    setOpenPanel('none')
    if (trigger) {
      queueMicrotask(() => {
        pageRef.current?.querySelector<HTMLButtonElement>(`[data-top-trigger="${trigger}"]`)?.focus()
      })
    }
  }

  function handleSideKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && openPanel !== 'none') {
      event.stopPropagation()
      closeSidePanel()
    }
  }

  /** Reload authoritative server state for the itinerary, saved budget, and parent trip after conflicts. */
  function reloadFromServer() {
    current.reload()
    if (hasBudgetFields) {
      savedBudget.reloadAll()
    }
    if (updateTrip) {
      void apiGet<TripRead>(`/api/trips/${trip.id}`)
        .then((freshTrip) => updateTrip(freshTrip))
        .catch(() => {})
    }
  }

  if (current.isLoading) {
    return <LoadingState label="Loading itinerary" rows={5} />
  }

  const hasNoItinerary = current.error?.kind === 'not_found' && current.error.message === 'Itinerary not found'
  if (hasNoItinerary) {
    return (
      <section ref={pageRef} className={styles.page} aria-labelledby="itinerary-heading">
        <div className={styles.topBar}>
          <div className={styles.headingGroup}>
            <h2 id="itinerary-heading" className="md-title-large">
              Itinerary
            </h2>
            <p className={styles.headingMeta}>Choose places from the destination catalog to generate Version 1.</p>
          </div>
        </div>

        {hasBudgetFields && <ItineraryBudgetStrip trip={trip} savedBudget={savedBudget} />}

        {isPlannerOpen ? (
          <div className={styles.workspace}>
            <div className={styles.mainColumn} onKeyDown={handleSideKeyDown}>
              <GeneratePanel
                tripId={trip.id}
                trip={trip}
                current={undefined}
                onGenerated={() => {
                  setOpenPanel('none')
                  current.reload()
                }}
                onCancel={closeSidePanel}
                onFailed={reloadFromServer}
              />
            </div>
            <aside className={styles.sideColumn} aria-label="Planning guidance">
              <div className={styles.sideSticky}>
                <Card title="How TAOAS plans your days" size="regular">
                  <ul className={styles.guidanceList}>
                    <li>Pick must-see places and priorities, or leave selection empty for interest-based picks.</li>
                    <li>Known opening hours, typical visit duration, and route estimates are checked per day.</li>
                    <li>You can lock, move, add, or remove individual stops after Version 1 is saved.</li>
                  </ul>
                </Card>
              </div>
            </aside>
          </div>
        ) : (
          <EmptyState
            icon={CalendarPlus}
            title="No itinerary yet"
            message="Choose attractions and plan the days of this trip."
            action={
              <Button
                data-top-trigger="plan"
                variant="filled"
                icon={CalendarPlus}
                onClick={() => openSidePanel('plan')}
              >
                Plan itinerary
              </Button>
            }
          />
        )}
      </section>
    )
  }

  const itinerary = current.data
  if (current.error || !itinerary) {
    return (
      <ErrorState
        title="Could not load the itinerary"
        message={current.error?.message ?? ''}
        onRetry={current.reload}
      />
    )
  }

  const isHistory = viewedVersion !== null
  const shown: Itinerary | undefined = isHistory ? viewed.data : itinerary
  const dates = itinerary.days.map((day) => day.date)
  const canEdit = !isHistory && !itinerary.is_stale
  const selectedVisit = resolveSelectedVisit(shown, selectedItemId)

  /** Save one item change as a new version; the editor shows any error. */
  async function saveItem(item: ItineraryItem, changes: ItemChanges) {
    try {
      await updateItem(trip.id, item.item_id, {
        day: changes.day ?? null,
        start_time: changes.start_time ?? null,
        locked: changes.locked ?? null,
        expected_version: itinerary.version,
      })
      setSelectedItemId(item.item_id)
      current.reload()
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        reloadFromServer()
      }
      throw new Error(saveErrorMessage(failure), { cause: failure })
    }
  }

  /** Remove one visit as a new version; the editor shows any error. */
  async function deleteItem(item: ItineraryItem) {
    try {
      await removeItem(trip.id, item.item_id, itinerary.version)
      if (selectedItemId === item.item_id) {
        setSelectedItemId(null)
      }
      current.reload()
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        reloadFromServer()
      }
      throw new Error(saveErrorMessage(failure), { cause: failure })
    }
  }

  return (
    <section ref={pageRef} className={styles.page} aria-labelledby="itinerary-heading">
      <div className={styles.topBar}>
        <div className={styles.headingGroup}>
          <div className={styles.headingTitleRow}>
            <h2 id="itinerary-heading" className="md-title-large">
              Itinerary
            </h2>
            {isHistory ? (
              <Badge tone="neutral">Read-only history</Badge>
            ) : itinerary.is_stale ? (
              <Badge tone="warning" icon={TriangleAlert}>
                Needs replan
              </Badge>
            ) : (
              <Badge tone="accent">Saved</Badge>
            )}
          </div>
          <p className={styles.headingMeta}>
            Version {itinerary.version} · {CHANGE_KIND_LABELS[itinerary.change_kind]} ·{' '}
            {formatDateTime(itinerary.generated_at)}
          </p>
        </div>

        <div className={styles.topActions}>
          {!isHistory && (
            <Button
              data-top-trigger="plan"
              variant={itinerary.is_stale ? 'filled' : 'tonal'}
              icon={SlidersHorizontal}
              onClick={() => openSidePanel('plan')}
            >
              Plan again
            </Button>
          )}
          {canEdit && (
            <Button
              data-top-trigger="add"
              variant="outlined"
              icon={MapPinPlus}
              onClick={() => openSidePanel('add')}
            >
              Add a place
            </Button>
          )}
          {!isHistory && !itinerary.is_stale && (
            <ButtonLink to={`/trips/${trip.id}/journal`} variant="tonal" icon={BookOpen}>
              Overview & journal
            </ButtonLink>
          )}
        </div>
      </div>

      {hasBudgetFields && <ItineraryBudgetStrip trip={trip} savedBudget={savedBudget} />}

      {itinerary.is_stale && !isHistory && (
        <Card tone="warning" size="regular" title="The trip changed after this itinerary was made">
          <p>
            Plan the itinerary again to match the updated trip dates or destination. Compatible locked visits stay
            kept, and any conflicting locks are listed for your confirmation before anything changes.
          </p>
        </Card>
      )}

      {isHistory && (
        <Card
          size="regular"
          title={`Viewing version ${viewedVersion} (read-only)`}
          accessory={
            <Button variant="text" onClick={() => setViewedVersion(null)}>
              Back to current
            </Button>
          }
        >
          <p className={styles.readOnlyNote}>Older versions are kept exactly as they were saved.</p>
        </Card>
      )}

      <div className={styles.workspace}>
        <div className={styles.mainColumn}>
          {isHistory && viewed.isLoading && <LoadingState label="Loading version" rows={3} />}
          {isHistory && viewed.error && (
            <ErrorState title="Could not load this version" message={viewed.error.message} onRetry={viewed.reload} />
          )}
          {shown && (
            <Timeline
              itinerary={shown}
              selectedItemId={selectedVisit?.item.item_id ?? null}
              onSelectItem={(itemId) => {
                setSelectedItemId(itemId)
                setOpenPanel('none')
              }}
            />
          )}

          <VersionHistory
            tripId={trip.id}
            currentVersion={itinerary.version}
            selectedVersion={viewedVersion}
            onSelect={(version) => {
              setViewedVersion(version)
              setOpenPanel('none')
            }}
          />
        </div>

        <aside
          className={styles.sideColumn}
          aria-label="Itinerary workspace panel"
          onKeyDown={handleSideKeyDown}
        >
          <div className={styles.sideSticky}>
            {!isHistory && openPanel === 'plan' ? (
              <GeneratePanel
                tripId={trip.id}
                trip={trip}
                current={itinerary}
                onGenerated={(saved) => {
                  setOpenPanel('none')
                  if (saved.days[0]?.items[0]) {
                    setSelectedItemId(saved.days[0].items[0].item_id)
                  }
                  current.reload()
                }}
                onCancel={closeSidePanel}
                onFailed={reloadFromServer}
              />
            ) : canEdit && openPanel === 'add' ? (
              <AddVisitPanel
                tripId={trip.id}
                current={itinerary}
                onAdded={() => {
                  setOpenPanel('none')
                  current.reload()
                }}
                onCancel={closeSidePanel}
                onFailed={reloadFromServer}
              />
            ) : (
              <VisitDetailPane
                itinerary={shown}
                selectedVisit={selectedVisit}
                dates={dates}
                isHistory={isHistory}
                isStale={itinerary.is_stale}
                onSaveItem={canEdit ? saveItem : undefined}
                onRemoveItem={canEdit ? deleteItem : undefined}
                onBackToCurrent={() => setViewedVersion(null)}
                onOpenPlanner={() => openSidePanel('plan')}
              />
            )}
          </div>
        </aside>
      </div>
    </section>
  )
}

function ItineraryBudgetStrip({
  trip,
  savedBudget,
}: {
  trip: TripRead
  savedBudget: UseSavedTripBudgetResult
}) {
  const { estimate, ledger, tripLimit, tripCurrency } = savedBudget

  return (
    <div className={styles.budgetStrip} role="region" aria-label="Saved trip budget">
      <div className={styles.budgetFacts}>
        <span className={styles.budgetFact}>
          <Wallet size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.budgetLabel}>Trip limit:</span>
          <span className={styles.budgetValue}>{formatMoney(tripLimit, tripCurrency)}</span>
        </span>

        {estimate.state === 'current' && (
          <span className={styles.budgetFact}>
            <span className={styles.budgetLabel}>Transport & stay estimate:</span>
            <span className={styles.budgetValue}>{formatMoney(estimate.total, estimate.currency)}</span>
            <span className={estimate.overBudget ? styles.budgetDeltaOver : styles.budgetDeltaOk}>
              ({estimate.overBudget
                ? `${formatMoney(Math.abs(estimate.difference), estimate.currency)} over limit`
                : `${formatMoney(estimate.difference, estimate.currency)} remaining vs limit`})
            </span>
          </span>
        )}

        {estimate.state === 'partial' && (
          <span className={styles.budgetNote}>
            Partial transport/stay estimate saved (one fare or rate is still missing).
          </span>
        )}

        {estimate.state === 'stale' && (
          <span className={styles.budgetNote}>
            Saved {estimate.snapshotCurrency} estimate is from earlier trip settings — recalculate in Budget.
          </span>
        )}

        {estimate.state === 'none' && (
          <span className={styles.budgetNote}>
            No transport & stay estimate saved yet — you can still plan the itinerary first.
          </span>
        )}

        {estimate.state === 'error' && (
          <span className={styles.budgetNote}>Could not load saved budget estimate ({estimate.message}).</span>
        )}

        {ledger.state === 'loading' && (
          <span className={styles.budgetFact}>
            <span className={styles.budgetLabel}>Recorded expenses:</span>
            <span className={styles.budgetNote}>Loading…</span>
          </span>
        )}

        {ledger.state === 'ready' && (
          <span className={styles.budgetFact}>
            <span className={styles.budgetLabel}>Recorded expenses:</span>
            <span className={styles.budgetValue}>{formatMoney(ledger.totalExpenses, ledger.currency)}</span>
            {ledger.excludedEntryCount > 0 && (
              <span className={styles.budgetNote}>
                ({pluralize(ledger.excludedEntryCount, 'other-currency entry', 'other-currency entries')} excluded)
              </span>
            )}
          </span>
        )}

        {ledger.state === 'error' && (
          <span className={styles.budgetFact}>
            <span className={styles.budgetLabel}>Recorded expenses:</span>
            <span className={styles.budgetNote}>Could not load recorded expenses ({ledger.message}).</span>
          </span>
        )}
      </div>

      <div className={styles.budgetActions}>
        {estimate.state === 'error' && (
          <Button variant="text" onClick={savedBudget.reloadEstimate}>
            Retry budget
          </Button>
        )}
        {ledger.state === 'error' && (
          <Button variant="text" onClick={savedBudget.reloadLedger}>
            Retry expenses
          </Button>
        )}
        {estimate.state !== 'error' && (
          <ButtonLink to={`/trips/${trip.id}/budget`} variant="text">
            {estimate.state === 'none' ? 'Estimate in Budget' : 'Open Budget'}
          </ButtonLink>
        )}
      </div>
    </div>
  )
}

interface VisitDetailPaneProps {
  itinerary: Itinerary | undefined
  selectedVisit: SelectedVisit | null
  dates: string[]
  isHistory: boolean
  isStale: boolean
  onSaveItem?: (item: ItineraryItem, changes: ItemChanges) => Promise<void>
  onRemoveItem?: (item: ItineraryItem) => Promise<void>
  onBackToCurrent: () => void
  onOpenPlanner: () => void
}

function VisitDetailPane({
  itinerary,
  selectedVisit,
  dates,
  isHistory,
  isStale,
  onSaveItem,
  onRemoveItem,
  onBackToCurrent,
  onOpenPlanner,
}: VisitDetailPaneProps) {
  if (!itinerary) {
    return (
      <Card size="regular" title="Visit details">
        <p className={styles.readOnlyNote}>Select a saved version to inspect its scheduled stops.</p>
      </Card>
    )
  }

  if (!selectedVisit) {
    return (
      <Card size="regular" title="No scheduled visits">
        <div className={styles.detailPane}>
          <p className={styles.readOnlyNote}>
            {isHistory
              ? 'This historical version had no scheduled stops.'
              : 'No stops are scheduled yet. Use Plan again or Add a place to add visits.'}
          </p>
          {isHistory ? (
            <Button variant="tonal" onClick={onBackToCurrent}>
              Back to current
            </Button>
          ) : (
            <Button variant="tonal" icon={SlidersHorizontal} onClick={onOpenPlanner}>
              Plan days
            </Button>
          )}
        </div>
      </Card>
    )
  }

  const { item, day, dayNumber } = selectedVisit
  const { attraction } = item

  return (
    <Card size="regular" title={`Selected visit: ${attraction.name}`}>
      <div className={styles.detailPane}>
        <div className={styles.detailHeader}>
          <p className={styles.detailSubhead}>
            Day {dayNumber} · {formatWeekdayDate(day)} · {formatTime(item.start_time)}–{formatTime(item.end_time)}
          </p>
          <p className={styles.detailSubhead}>
            {ATTRACTION_TYPE_LABELS[attraction.type]} · {item.priority} priority
            {item.locked ? ' · fixed time' : ''}
          </p>
        </div>

        <dl className={styles.detailFacts}>
          <div>
            <dt>Typical duration</dt>
            <dd className="tabular-nums">{attraction.visit_duration_min} min</dd>
          </div>
          <div>
            <dt>Preceding route</dt>
            <dd className="tabular-nums">
              {item.travel_time_status === 'not_applicable'
                ? 'First stop of day'
                : item.travel_time_status === 'available' && item.travel_time_from_previous_min !== null
                  ? `About ${item.travel_time_from_previous_min} min`
                  : 'Route time unavailable'}
            </dd>
          </div>
        </dl>

        <div className={styles.detailSources}>
          {item.travel_time_status === 'available' && item.travel_time_estimate && (
            <SourceInfo
              source={`Travel time: ${item.travel_time_estimate.source}`}
              retrievedAt={item.travel_time_estimate.retrieved_at}
            />
          )}
          <SourceInfo source={attraction.source} retrievedAt={attraction.retrieved_at} />
        </div>

        {onSaveItem ? (
          <ItemEditor
            key={`${itinerary.version}:${item.item_id}`}
            item={item}
            day={day}
            dates={dates}
            onSave={(changes) => onSaveItem(item, changes)}
            onRemove={onRemoveItem && (() => onRemoveItem(item))}
          />
        ) : isHistory ? (
          <p className={styles.readOnlyNote}>
            Historical snapshot — switch back to the current version to move, lock, or remove stops.
          </p>
        ) : isStale ? (
          <p className={styles.readOnlyNote}>
            Editing is paused because the trip changed. Use Plan again above to update this schedule first.
          </p>
        ) : null}
      </div>
    </Card>
  )
}

interface TimelineProps {
  itinerary: Itinerary
  selectedItemId: number | null
  onSelectItem: (itemId: number) => void
}

/** Conflicts, unscheduled attractions, and the day-by-day list of visits of one version. */
function Timeline({ itinerary, selectedItemId, onSelectItem }: TimelineProps) {
  const conflictItemIds = itemIdsWithConflicts(itinerary.conflicts)
  return (
    <>
      {itinerary.conflicts.length > 0 && (
        <Card
          tone="warning"
          size="regular"
          title={
            <span className={styles.conflictTitle}>
              <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
              {pluralize(itinerary.conflicts.length, 'conflict')} to review
            </span>
          }
        >
          <ul className={styles.conflictList}>
            {itinerary.conflicts.map((conflict, index) => (
              <li key={index}>{conflict.message}</li>
            ))}
          </ul>
        </Card>
      )}

      <UnscheduledList entries={itinerary.unscheduled} />

      <ol className={styles.days}>
        {itinerary.days.map((day, dayIndex) => (
          <li key={day.date} className={styles.day}>
            <div className={styles.dayHeader}>
              <h3 className={styles.dayTitle}>
                Day {dayIndex + 1}
                <span className={styles.dayDate}>{formatWeekdayDate(day.date)}</span>
              </h3>
              <span className={styles.dayCount}>{pluralize(day.items.length, 'visit')}</span>
            </div>

            {day.items.length === 0 ? (
              <p className={styles.emptyDay}>Nothing planned for this day.</p>
            ) : (
              <ol className={styles.timeline}>
                {day.items.map((item) => (
                  <TimelineItem
                    key={item.item_id}
                    item={item}
                    isSelected={selectedItemId === item.item_id}
                    hasConflict={conflictItemIds.has(item.item_id)}
                    onSelect={() => onSelectItem(item.item_id)}
                  />
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </>
  )
}

interface TimelineItemProps {
  item: ItineraryItem
  isSelected: boolean
  hasConflict: boolean
  onSelect: () => void
}

/** The reminders with their sources; older versions without sources show the plain texts. */
function reminderNotes(item: ItineraryItem): { text: string; source: string | null }[] {
  if (item.reminder_notes.length > 0) return item.reminder_notes
  return item.reminders.map((text) => ({ text, source: null }))
}

/** M3's own kind-of-place guidance needs no source line; facts from data do. */
function isOwnGuidance(source: string): boolean {
  return source.startsWith('M3 ')
}

/** One visit in the timeline: time on the left, selectable summary card on the right. */
function TimelineItem({ item, isSelected, hasConflict, onSelect }: TimelineItemProps) {
  const { attraction } = item
  const dotClasses = [
    styles.dot,
    item.priority === 'high' ? styles.dotHigh : '',
    isSelected ? styles.dotSelected : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <li className={styles.item}>
      <div className={styles.time}>
        <span className={styles.startTime}>{formatTime(item.start_time)}</span>
        <span className={styles.endTime}>{formatTime(item.end_time)}</span>
      </div>

      <div className={styles.marker} aria-hidden="true">
        <span className={dotClasses} />
      </div>

      <div className={isSelected ? `${styles.visitCard} ${styles.visitCardSelected}` : styles.visitCard}>
        {item.travel_time_status !== 'not_applicable' && (
          <div className={styles.travel}>
            <Clock size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Travel from previous:</span>
            <UnavailableValue
              value={item.travel_time_from_previous_min}
              status={item.travel_time_status}
              format={(minutes) => `${minutes} min`}
              reason="No travel time estimate"
            />
            {item.travel_time_status === 'available' && item.travel_time_estimate && (
              <EstimatedBadge isEstimate={item.travel_time_estimate.is_estimate} source={item.travel_time_source} />
            )}
          </div>
        )}

        <div className={styles.cardHeader}>
          <button
            type="button"
            className={styles.selectStopButton}
            aria-pressed={isSelected}
            onClick={onSelect}
          >
            <span className={styles.name}>{attraction.name}</span>
          </button>
          <div className={styles.badges}>
            {hasConflict && (
              <Badge tone="warning" icon={TriangleAlert}>
                Conflict
              </Badge>
            )}
            <Badge tone={item.priority === 'high' ? 'accent' : 'neutral'}>{PRIORITY_LABELS[item.priority]}</Badge>
            {item.locked && (
              <Badge icon={Lock} title="The generator will not move this visit">
                Locked
              </Badge>
            )}
          </div>
        </div>

        <dl className={styles.facts}>
          <div>
            <dt>Type</dt>
            <dd>{ATTRACTION_TYPE_LABELS[attraction.type]}</dd>
          </div>
          <div>
            <dt>Opening hours</dt>
            <dd className="tabular-nums">
              <UnavailableValue
                value={attraction.opening_hours}
                status={attraction.opening_hours_status}
                format={(hours) => `${formatTime(hours.open_time)}–${formatTime(hours.close_time)}`}
              />
            </dd>
          </div>
          <div>
            <dt>Visit</dt>
            <dd className="tabular-nums">
              {attraction.visit_duration_min} min{' '}
              <EstimatedBadge
                isEstimate={attraction.visit_duration_estimate.is_estimate}
                source={attraction.visit_duration_estimate.source}
              />
            </dd>
          </div>
        </dl>

        {item.reminders.length > 0 && (
          <ul className={styles.reminders} aria-label="Reminders">
            {reminderNotes(item).map((note) => (
              <li key={note.text}>
                <Info size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {note.text}
                  {note.source && !isOwnGuidance(note.source) && (
                    <span className={styles.reminderSource}> Source: {note.source}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}
