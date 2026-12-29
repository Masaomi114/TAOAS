// Owner: itinerary teammate.
// High-ergonomics desktop MD3 itinerary workspace: 3-day parallel Kanban board + timeline toggle,
// drag-and-drop Smart Auto-Reflow, inline ±15m micro-controls, searchable Quick-Add & Custom Places,
// full keyboard navigation/manipulation, 650ms debounced coalescing, and Ctrl+Z / Ctrl+Y undo/redo.

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  BookOpen,
  CalendarPlus,
  Columns3,
  History,
  Keyboard,
  List,
  MapPinPlus,
  Redo2,
  SlidersHorizontal,
  Sparkles,
  TriangleAlert,
  Undo2,
  Wallet,
  X,
} from 'lucide-react'
import {
  apiGet,
  ApiError,
  type Attraction,
  type Conflict,
  type CustomPlaceCreate,
  type CustomPlaceRead,
  type CustomPlaceUpdate,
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
  LoadingState,
  SegmentedControl,
  SourceInfo,
  type SegmentedOption,
} from '../../components'
import { formatDateTime, formatMoney, formatTime, formatWeekdayDate, pluralize } from '../../lib/format'
import { useCurrentTrip, useUpdateCurrentTrip } from '../../pages/tripContext'
import { useSavedTripBudget, type UseSavedTripBudgetResult } from '../../pages/useSavedTripBudget'
import {
  MAX_UNDO_STEPS,
  adjustStopDurationOptimistic,
  buildEmptyItineraryShell,
  buildScheduleRequest,
  collectItineraryItemIds,
  insertPlaceOptimistic,
  moveStopOptimistic,
  nudgeStopTimeOptimistic,
  patchStopMetaOptimistic,
  removeStopOptimistic,
  setStopStartTimeOptimistic,
  type OptimisticMutation,
} from './clientReflow'
import { CustomPlaceDialog } from './CustomPlaceDialog'
import { GeneratePanel } from './GeneratePanel'
import { ItineraryBoard } from './ItineraryBoard'
import { ItineraryDayStrip } from './ItineraryDayStrip'
import {
  createCustomPlace,
  deleteCustomPlace,
  listCustomPlaces,
  loadAllAttractions,
  loadItinerary,
  saveSchedule,
  updateCustomPlace,
} from './itineraryApi'
import { ATTRACTION_TYPE_LABELS, CHANGE_KIND_LABELS, saveErrorMessage } from './labels'
import { QuickAddBar } from './QuickAddBar'
import { StopCard } from './StopCard'
import { UnscheduledList } from './UnscheduledList'
import { VersionHistory } from './VersionHistory'
import styles from './ItineraryPage.module.css'

const DAYS_PER_BOARD_PAGE = 3
const DEBOUNCE_COALESCE_MS = 650

type ViewMode = 'board' | 'list'
type DrawerMode = 'none' | 'plan' | 'history' | 'details'

const VIEW_MODE_OPTIONS: SegmentedOption<ViewMode>[] = [
  { value: 'board', label: '3-day board' },
  { value: 'list', label: 'Timeline' },
]

function itemIdsWithConflicts(conflicts: Conflict[]): Set<number> {
  return new Set(conflicts.flatMap((conflict) => conflict.item_ids))
}

function datesWithConflicts(itinerary: Itinerary, conflictIds: Set<number>): Set<string> {
  const dates = new Set<string>()
  for (const day of itinerary.days) {
    if (day.items.some((it) => conflictIds.has(it.item_id))) {
      dates.add(day.date)
    }
  }
  return dates
}

interface SelectedVisit {
  item: ItineraryItem
  day: string
  dayNumber: number
  indexInDay: number
}

function resolveSelectedVisit(
  itinerary: Itinerary | undefined,
  selectedItemId: number | null,
): SelectedVisit | null {
  if (!itinerary) return null
  let firstVisit: SelectedVisit | null = null
  for (let dayIndex = 0; dayIndex < itinerary.days.length; dayIndex += 1) {
    const day = itinerary.days[dayIndex]
    for (let itemIndex = 0; itemIndex < day.items.length; itemIndex += 1) {
      const item = day.items[itemIndex]
      const candidate: SelectedVisit = {
        item,
        day: day.date,
        dayNumber: dayIndex + 1,
        indexInDay: itemIndex,
      }
      if (!firstVisit) firstVisit = candidate
      if (selectedItemId !== null && item.item_id === selectedItemId) {
        return candidate
      }
    }
  }
  return firstVisit
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  if (target.closest('dialog')) return true
  return false
}

export function ItineraryPage() {
  const trip = useCurrentTrip()
  return <ItineraryWorkspace key={trip.id} trip={trip} />
}

function ItineraryWorkspace({ trip }: { trip: TripRead }) {
  const updateTrip = useUpdateCurrentTrip()
  const hasBudgetFields = typeof trip.budget === 'number' && Boolean(trip.currency)
  const savedBudget = useSavedTripBudget(trip, { includeLedgerSummary: true })

  const current = useApi(`itinerary-${trip.id}:${trip.updated_at}`, () => loadItinerary(trip.id, null))
  const catalogQuery = useApi(`itinerary-catalog-board-${trip.id}:${trip.destination}`, () =>
    loadAllAttractions(trip.id),
  )
  const customPlacesQuery = useApi(`itinerary-cplaces-${trip.id}:${trip.destination}`, () =>
    listCustomPlaces(trip.id).catch(() => [] as CustomPlaceRead[]),
  )

  // Local authoritative override after in-place saves so the board never flickers through skeleton loading.
  const [savedOverride, setSavedOverride] = useState<{
    tripId: number
    tripUpdatedAt: string
    data: Itinerary
  } | null>(null)
  const [manualEmptyMode, setManualEmptyMode] = useState(false)

  // Optimistic schedule state + debounced coalescer + Undo/Redo stacks.
  const [optimisticItinerary, setOptimisticItinerary] = useState<Itinerary | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [undoStack, setUndoStack] = useState<Itinerary[]>([])
  const [redoStack, setRedoStack] = useState<Itinerary[]>([])
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null)

  // View & UI panels
  const [viewMode, setViewMode] = useState<ViewMode>('board')
  const [viewedVersion, setViewedVersion] = useState<number | null>(null)
  const viewed = useApi(`itinerary-${trip.id}-version-${viewedVersion}`, () =>
    viewedVersion === null ? Promise.resolve(undefined) : loadItinerary(trip.id, viewedVersion),
  )
  const [drawerMode, setDrawerMode] = useState<DrawerMode>('none')
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null)
  const [activeDayDate, setActiveDayDate] = useState<string>(trip.start_date)
  const [pageStart, setPageStart] = useState(0)
  const [draggingItemId, setDraggingItemId] = useState<number | null>(null)
  const [expandedQuickAddDay, setExpandedQuickAddDay] = useState<string | null>(null)
  const [showShortcutsModal, setShowShortcutsModal] = useState(false)

  // Custom place dialog state
  const [customDialog, setCustomDialog] = useState<{
    isOpen: boolean
    mode: 'create' | 'edit' | 'library'
    initialName: string
    targetDayDate: string
    editingPlace: CustomPlaceRead | null
  }>({
    isOpen: false,
    mode: 'create',
    initialName: '',
    targetDayDate: trip.start_date,
    editingPlace: null,
  })

  // Mutable refs for race-free coalesced saving
  const isMountedRef = useRef(true)
  const pageRef = useRef<HTMLElement | null>(null)
  const lastDrawerTriggerRef = useRef<string | null>(null)
  const lastQuickAddTriggerRef = useRef<string | null>(null)
  const serverVersionRef = useRef<number>(0)
  const serverItemIdsRef = useRef<Set<number>>(new Set())
  const pendingCommitRef = useRef<{
    itinerary: Itinerary
    autoReflowDays: Set<string>
    movedItemIds: Set<number>
  } | null>(null)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlightRef = useRef(false)
  const snackbarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const authoritativeItinerary: Itinerary | undefined =
    savedOverride?.tripId === trip.id && savedOverride.tripUpdatedAt === trip.updated_at
      ? savedOverride.data
      : current.data

  useEffect(() => {
    serverVersionRef.current = authoritativeItinerary?.version ?? 0
    serverItemIdsRef.current = collectItineraryItemIds(authoritativeItinerary)
  }, [authoritativeItinerary])

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      pendingCommitRef.current = null
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      if (snackbarTimerRef.current) clearTimeout(snackbarTimerRef.current)
    }
  }, [])

  const attractions = catalogQuery.data ?? []
  const customPlaces = customPlacesQuery.data ?? []
  const isUnsupportedDestination = Boolean(
    catalogQuery.error &&
      catalogQuery.error.kind === 'validation' &&
      catalogQuery.error.message.toLowerCase().includes('unsupported destination'),
  )

  function showSnackbar(text: string) {
    setSnackbarMessage(text)
    if (snackbarTimerRef.current) clearTimeout(snackbarTimerRef.current)
    snackbarTimerRef.current = setTimeout(() => {
      setSnackbarMessage(null)
    }, 5000)
  }

  function reloadFromServer() {
    setSavedOverride(null)
    setOptimisticItinerary(null)
    pendingCommitRef.current = null
    current.reload()
    customPlacesQuery.reload()
    catalogQuery.reload()
    if (hasBudgetFields) {
      savedBudget.reloadAll()
    }
    if (updateTrip) {
      void apiGet<TripRead>(`/api/trips/${trip.id}`)
        .then((freshTrip) => updateTrip(freshTrip))
        .catch(() => {})
    }
  }

  function openDrawer(mode: DrawerMode, triggerKey?: string) {
    if (triggerKey) lastDrawerTriggerRef.current = triggerKey
    setDrawerMode(mode)
  }

  function closeDrawer() {
    const trigger = lastDrawerTriggerRef.current
    lastDrawerTriggerRef.current = null
    setDrawerMode('none')
    if (trigger) {
      queueMicrotask(() => {
        pageRef.current?.querySelector<HTMLButtonElement>(`[data-top-trigger="${trigger}"]`)?.focus()
      })
    }
  }

  async function flushPendingCommit() {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    if (inFlightRef.current) {
      return
    }
    const snapshotToSend = pendingCommitRef.current
    if (!snapshotToSend) return

    pendingCommitRef.current = null
    inFlightRef.current = true
    setIsSyncing(true)
    setSyncError(null)

    const knownServerIds = new Set(serverItemIdsRef.current)
    const requestPayload = buildScheduleRequest(
      snapshotToSend.itinerary,
      serverVersionRef.current,
      Array.from(snapshotToSend.autoReflowDays),
      Array.from(snapshotToSend.movedItemIds),
      knownServerIds,
    )

    try {
      const saved = await saveSchedule(trip.id, requestPayload)
      if (!isMountedRef.current) return
      serverVersionRef.current = saved.version
      serverItemIdsRef.current = collectItineraryItemIds(saved)
      setSavedOverride({ tripId: trip.id, tripUpdatedAt: trip.updated_at, data: saved })
      setManualEmptyMode(false)

      // Remap negative optimistic or Undo/Redo-restored selectedItemId to the newly minted positive server item_id.
      setSelectedItemId((prevSelected) => {
        if (prevSelected === null || knownServerIds.has(prevSelected)) return prevSelected
        for (let dIdx = 0; dIdx < snapshotToSend.itinerary.days.length; dIdx += 1) {
          const optDay = snapshotToSend.itinerary.days[dIdx]
          const optPos = optDay.items.findIndex((it) => it.item_id === prevSelected)
          if (optPos !== -1) {
            const optItem = optDay.items[optPos]
            const savedDay = saved.days.find((d) => d.date === optDay.date)
            const matched =
              savedDay?.items[optPos]?.attraction.attraction_id === optItem.attraction.attraction_id
                ? savedDay.items[optPos]
                : savedDay?.items.find(
                    (it) => it.attraction.attraction_id === optItem.attraction.attraction_id,
                  )
            if (matched) return matched.item_id
          }
        }
        return prevSelected
      })

      if (!pendingCommitRef.current) {
        setOptimisticItinerary(null)
      }
    } catch (failure) {
      if (!isMountedRef.current) return
      pendingCommitRef.current = null
      setOptimisticItinerary(null)
      setSyncError(saveErrorMessage(failure))
      if (failure instanceof ApiError && failure.status === 409) {
        reloadFromServer()
      }
    } finally {
      inFlightRef.current = false
      if (isMountedRef.current) {
        if (pendingCommitRef.current) {
          void flushPendingCommit()
        } else {
          setIsSyncing(false)
        }
      }
    }
  }

  function queueMutation(
    baseItinerary: Itinerary,
    mutation: OptimisticMutation,
    commitStyle: 'immediate' | 'debounced',
    options?: { recordUndo?: boolean; snackbar?: string },
  ) {
    const recordUndo = options?.recordUndo ?? true
    if (recordUndo) {
      const isContinuingDebounceBurst = commitStyle === 'debounced' && debounceTimerRef.current !== null
      if (!isContinuingDebounceBurst) {
        setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_STEPS - 1)), baseItinerary])
        setRedoStack([])
      }
    }

    setOptimisticItinerary(mutation.itinerary)
    setSyncError(null)
    if (options?.snackbar) {
      showSnackbar(options.snackbar)
    }

    const prevPending = pendingCommitRef.current
    const mergedReflowDays = new Set<string>([
      ...(prevPending ? Array.from(prevPending.autoReflowDays) : []),
      ...mutation.autoReflowDays,
    ])
    const mergedMovedIds = new Set<number>([
      ...(prevPending ? Array.from(prevPending.movedItemIds) : []),
      ...mutation.movedItemIds,
    ])
    pendingCommitRef.current = {
      itinerary: mutation.itinerary,
      autoReflowDays: mergedReflowDays,
      movedItemIds: mergedMovedIds,
    }

    if (commitStyle === 'immediate') {
      void flushPendingCommit()
    } else {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null
        void flushPendingCommit()
      }, DEBOUNCE_COALESCE_MS)
    }
  }

  const isHistory = viewedVersion !== null
  const hasNoSavedItinerary =
    !authoritativeItinerary &&
    current.error?.kind === 'not_found' &&
    current.error.message === 'Itinerary not found'

  const baseLiveItinerary: Itinerary | undefined = useMemo(() => {
    if (optimisticItinerary) return optimisticItinerary
    if (authoritativeItinerary) return authoritativeItinerary
    if (hasNoSavedItinerary && manualEmptyMode) return buildEmptyItineraryShell(trip)
    return undefined
  }, [authoritativeItinerary, hasNoSavedItinerary, manualEmptyMode, optimisticItinerary, trip])

  const shown: Itinerary | undefined = isHistory ? viewed.data : baseLiveItinerary
  const canEdit = !isHistory && Boolean(shown) && !(authoritativeItinerary?.is_stale ?? false)
  const selectedVisit = resolveSelectedVisit(shown, selectedItemId)

  const effectiveActiveDay = useMemo(() => {
    if (!shown || shown.days.length === 0) return trip.start_date
    if (shown.days.some((d) => d.date === activeDayDate)) return activeDayDate
    return selectedVisit?.day ?? shown.days[0].date
  }, [activeDayDate, selectedVisit, shown, trip.start_date])

  const plannedCatalogDays = useMemo(() => {
    const map = new Map<string, number>()
    if (!shown) return map
    shown.days.forEach((day, idx) => {
      for (const item of day.items) {
        if (!item.attraction.is_custom && !map.has(item.attraction.attraction_id)) {
          map.set(item.attraction.attraction_id, idx + 1)
        }
      }
    })
    return map
  }, [shown])

  function ensureDayVisible(dayDate: string, daysList = shown?.days ?? []) {
    const dayIdx = daysList.findIndex((d) => d.date === dayDate)
    if (dayIdx === -1) return
    setActiveDayDate(dayDate)
    setPageStart((prev) => {
      if (dayIdx >= prev && dayIdx < prev + DAYS_PER_BOARD_PAGE) return prev
      const maxStart = Math.max(0, daysList.length - DAYS_PER_BOARD_PAGE)
      return Math.min(maxStart, Math.max(0, dayIdx))
    })
  }

  function handleUndo() {
    if (!canEdit || !shown || undoStack.length === 0) return
    const previous = undoStack[undoStack.length - 1]
    setUndoStack((prev) => prev.slice(0, -1))
    setRedoStack((prev) => [...prev.slice(-(MAX_UNDO_STEPS - 1)), shown])
    setSnackbarMessage(null)
    queueMutation(
      shown,
      { itinerary: previous, autoReflowDays: [], movedItemIds: [] },
      'immediate',
      { recordUndo: false },
    )
  }

  function handleRedo() {
    if (!canEdit || !shown || redoStack.length === 0) return
    const next = redoStack[redoStack.length - 1]
    setRedoStack((prev) => prev.slice(0, -1))
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_STEPS - 1)), shown])
    setSnackbarMessage(null)
    queueMutation(
      shown,
      { itinerary: next, autoReflowDays: [], movedItemIds: [] },
      'immediate',
      { recordUndo: false },
    )
  }

  function handleDropStopAt(itemId: number, targetDayDate: string, targetIndex: number) {
    setDraggingItemId(null)
    if (!canEdit || !shown) return
    const result = moveStopOptimistic(shown, itemId, targetDayDate, targetIndex)
    if (!result) return
    setSelectedItemId(itemId)
    ensureDayVisible(targetDayDate, result.itinerary.days)
    queueMutation(shown, result, 'immediate')
  }

  function handleDropOnDayPill(itemId: number, targetDayDate: string) {
    setDraggingItemId(null)
    if (!canEdit || !shown) return
    const targetDay = shown.days.find((d) => d.date === targetDayDate)
    if (!targetDay) return
    handleDropStopAt(itemId, targetDayDate, targetDay.items.length)
  }

  function handleNudgeTime(itemId: number, deltaMin: number) {
    if (!canEdit || !shown) return
    const result = nudgeStopTimeOptimistic(shown, itemId, deltaMin)
    if (!result) return
    setSelectedItemId(itemId)
    queueMutation(shown, result, 'debounced')
  }

  function handleSetStartTime(itemId: number, startTime: string) {
    if (!canEdit || !shown) return
    const result = setStopStartTimeOptimistic(shown, itemId, startTime)
    if (!result) return
    setSelectedItemId(itemId)
    queueMutation(shown, result, 'debounced')
  }

  function handleAdjustDuration(itemId: number, nextDurationMin: number) {
    if (!canEdit || !shown) return
    const result = adjustStopDurationOptimistic(shown, itemId, nextDurationMin)
    if (!result) return
    setSelectedItemId(itemId)
    queueMutation(shown, result, 'debounced')
  }

  function handleToggleLock(item: ItineraryItem) {
    if (!canEdit || !shown) return
    const result = patchStopMetaOptimistic(shown, item.item_id, { locked: !item.locked })
    if (!result) return
    setSelectedItemId(item.item_id)
    queueMutation(shown, result, 'immediate')
  }

  function handleChangePriority(itemId: number, priority: ItineraryItem['priority']) {
    if (!canEdit || !shown) return
    const result = patchStopMetaOptimistic(shown, itemId, { priority })
    if (!result) return
    setSelectedItemId(itemId)
    queueMutation(shown, result, 'debounced')
  }

  function handleRemoveStop(itemId: number) {
    if (!canEdit || !shown) return
    const result = removeStopOptimistic(shown, itemId)
    if (!result) return
    if (selectedItemId === itemId) {
      setSelectedItemId(null)
    }
    queueMutation(shown, result, 'immediate', {
      snackbar: `Removed ${result.removedItem.attraction.name}`,
    })
  }

  function handleAddPlaceToDay(attraction: Attraction, dayDate: string) {
    const base = shown ?? buildEmptyItineraryShell(trip)
    const result = insertPlaceOptimistic(base, attraction, dayDate)
    setManualEmptyMode(true)
    setSelectedItemId(result.insertedItemId)
    ensureDayVisible(dayDate, result.itinerary.days)
    queueMutation(base, result, 'immediate')
  }

  async function handleQuickCreateCustom(name: string, dayDate: string) {
    setSyncError(null)
    try {
      const created = await createCustomPlace(trip.id, {
        name,
        type: 'other',
        visit_duration_min: 60,
      })
      customPlacesQuery.reload()
      handleAddPlaceToDay(created.attraction, dayDate)
    } catch (failure) {
      setSyncError(saveErrorMessage(failure))
    }
  }

  async function handleCreateCustomFromDialog(data: CustomPlaceCreate, scheduleNow: boolean) {
    const created = await createCustomPlace(trip.id, data)
    customPlacesQuery.reload()
    if (scheduleNow) {
      handleAddPlaceToDay(created.attraction, customDialog.targetDayDate)
    } else {
      showSnackbar(`Saved "${created.attraction.name}" to trip custom places`)
    }
  }

  async function handleUpdateCustomFromDialog(placeId: number, data: CustomPlaceUpdate) {
    // Flush any pending schedule edits first so versions align cleanly.
    if (pendingCommitRef.current) {
      await flushPendingCommit()
    }
    const response = await updateCustomPlace(trip.id, placeId, {
      ...data,
      expected_version: serverVersionRef.current >= 1 ? serverVersionRef.current : null,
    })
    customPlacesQuery.reload()
    if (response.itinerary) {
      serverVersionRef.current = response.itinerary.version
      serverItemIdsRef.current = collectItineraryItemIds(response.itinerary)
      setSavedOverride({ tripId: trip.id, tripUpdatedAt: trip.updated_at, data: response.itinerary })
      setOptimisticItinerary(null)
    }
    showSnackbar(`Updated "${response.custom_place.attraction.name}"`)
  }

  async function handleDeleteCustomPlace(placeId: number) {
    await deleteCustomPlace(trip.id, placeId)
    customPlacesQuery.reload()
  }

  function handleJumpToPlanned(attractionId: string) {
    if (!shown) return
    for (const day of shown.days) {
      const found = day.items.find((it) => it.attraction.attraction_id === attractionId)
      if (found) {
        setSelectedItemId(found.item_id)
        ensureDayVisible(day.date, shown.days)
        return
      }
    }
  }

  function openQuickAddForActiveDay(trigger: string = 'top') {
    lastQuickAddTriggerRef.current = trigger
    if (!shown) {
      setManualEmptyMode(true)
      setExpandedQuickAddDay(trip.start_date)
      return
    }
    const targetDay = effectiveActiveDay
    ensureDayVisible(targetDay, shown.days)
    setExpandedQuickAddDay(targetDay)
  }

  function handleExpandQuickAdd(dayDate: string | null) {
    if (dayDate) {
      lastQuickAddTriggerRef.current = dayDate
      setActiveDayDate(dayDate)
      setExpandedQuickAddDay(dayDate)
      return
    }
    const trigger = lastQuickAddTriggerRef.current
    lastQuickAddTriggerRef.current = null
    setExpandedQuickAddDay(null)
    if (trigger) {
      queueMicrotask(() => {
        const selector =
          trigger === 'top'
            ? '[data-top-trigger="add"]'
            : `[data-quick-add-day="${trigger}"]`
        pageRef.current?.querySelector<HTMLButtonElement>(selector)?.focus()
      })
    }
  }

  function closeCustomDialog() {
    setCustomDialog((prev) => ({ ...prev, isOpen: false }))
    queueMicrotask(() => {
      pageRef.current?.querySelector<HTMLButtonElement>('[data-top-trigger="custom-places"]')?.focus()
    })
  }

  function closeShortcutsDialog() {
    setShowShortcutsModal(false)
    queueMicrotask(() => {
      pageRef.current?.querySelector<HTMLButtonElement>('[data-top-trigger="shortcuts"]')?.focus()
    })
  }

  function handleWorkspaceKeyDown(event: KeyboardEvent<HTMLElement>) {
    const mod = event.ctrlKey || event.metaKey
    const hasOpenModalDialog =
      customDialog.isOpen ||
      showShortcutsModal ||
      (typeof document !== 'undefined' && document.querySelector('dialog[open]') !== null)

    if (event.key === 'Escape') {
      if (showShortcutsModal) {
        event.preventDefault()
        closeShortcutsDialog()
        return
      }
      if (customDialog.isOpen) {
        event.preventDefault()
        closeCustomDialog()
        return
      }
      if (hasOpenModalDialog) {
        return
      }
      if (expandedQuickAddDay !== null) {
        event.preventDefault()
        handleExpandQuickAdd(null)
        return
      }
      if (drawerMode !== 'none') {
        event.preventDefault()
        closeDrawer()
        return
      }
    }

    if (hasOpenModalDialog) {
      return
    }

    // Ctrl+K / Cmd+K opens quick-add cleanly when no modal dialog is open.
    if (mod && event.key.toLowerCase() === 'k') {
      if (!isUnsupportedDestination && (canEdit || hasNoSavedItinerary)) {
        event.preventDefault()
        openQuickAddForActiveDay()
      }
      return
    }

    if (isEditableElement(event.target)) {
      return
    }

    // Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z Undo & Redo
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      if (event.shiftKey) {
        handleRedo()
      } else {
        handleUndo()
      }
      return
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault()
      handleRedo()
      return
    }

    if (event.key === '?') {
      event.preventDefault()
      setShowShortcutsModal((prev) => !prev)
      return
    }

    if (!shown) return

    if ((event.key === 'a' || event.key === 'A' || event.key === '/') && !mod && !event.altKey) {
      if (canEdit) {
        event.preventDefault()
        openQuickAddForActiveDay()
      }
      return
    }

    // Alt + Arrow keys: reorder stop within day or across days!
    if (event.altKey && selectedVisit && canEdit) {
      const { item, day, indexInDay } = selectedVisit
      const dayIdx = shown.days.findIndex((d) => d.date === day)
      if (dayIdx === -1) return
      const curDay = shown.days[dayIdx]

      if (event.key === 'ArrowUp' && indexInDay > 0) {
        event.preventDefault()
        handleDropStopAt(item.item_id, day, indexInDay - 1)
        return
      }
      if (event.key === 'ArrowDown' && indexInDay < curDay.items.length - 1) {
        event.preventDefault()
        // Moving one slot after indexInDay + 1 means insert index indexInDay + 2 before removal adjustment
        handleDropStopAt(item.item_id, day, indexInDay + 2)
        return
      }
      if (event.key === 'ArrowLeft' && dayIdx > 0) {
        event.preventDefault()
        const prevDay = shown.days[dayIdx - 1]
        handleDropStopAt(item.item_id, prevDay.date, prevDay.items.length)
        return
      }
      if (event.key === 'ArrowRight' && dayIdx < shown.days.length - 1) {
        event.preventDefault()
        const nextDay = shown.days[dayIdx + 1]
        handleDropStopAt(item.item_id, nextDay.date, nextDay.items.length)
        return
      }
    }

    // Plain Arrow keys: move selection across stops and days
    if (!event.altKey && !mod) {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        if (!selectedVisit) return
        const curDay = shown.days[selectedVisit.dayNumber - 1]
        if (!curDay) return
        const nextIdx =
          event.key === 'ArrowUp' ? selectedVisit.indexInDay - 1 : selectedVisit.indexInDay + 1
        if (nextIdx >= 0 && nextIdx < curDay.items.length) {
          event.preventDefault()
          setSelectedItemId(curDay.items[nextIdx].item_id)
        }
        return
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const curDayIdx = shown.days.findIndex((d) => d.date === effectiveActiveDay)
        const step = event.key === 'ArrowLeft' ? -1 : 1
        const nextDayIdx = curDayIdx + step
        if (nextDayIdx >= 0 && nextDayIdx < shown.days.length) {
          event.preventDefault()
          const targetDay = shown.days[nextDayIdx]
          ensureDayVisible(targetDay.date, shown.days)
          if (targetDay.items.length > 0) {
            const clampedIdx = Math.min(
              selectedVisit?.indexInDay ?? 0,
              targetDay.items.length - 1,
            )
            setSelectedItemId(targetDay.items[clampedIdx].item_id)
          }
        }
        return
      }
    }

    // Single-key stop micro-adjustments when a stop is selected and editable
    if (!canEdit || !selectedVisit) return
    const targetItem = selectedVisit.item

    if (event.key === '[') {
      event.preventDefault()
      handleNudgeTime(targetItem.item_id, -15)
    } else if (event.key === ']') {
      event.preventDefault()
      handleNudgeTime(targetItem.item_id, 15)
    } else if (event.key === '{') {
      event.preventDefault()
      handleAdjustDuration(targetItem.item_id, targetItem.attraction.visit_duration_min - 15)
    } else if (event.key === '}') {
      event.preventDefault()
      handleAdjustDuration(targetItem.item_id, targetItem.attraction.visit_duration_min + 15)
    } else if (event.key === 'l' || event.key === 'L') {
      event.preventDefault()
      handleToggleLock(targetItem)
    } else if (event.key === '1') {
      event.preventDefault()
      handleChangePriority(targetItem.item_id, 'high')
    } else if (event.key === '2') {
      event.preventDefault()
      handleChangePriority(targetItem.item_id, 'medium')
    } else if (event.key === '3') {
      event.preventDefault()
      handleChangePriority(targetItem.item_id, 'low')
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      handleRemoveStop(targetItem.item_id)
    }
  }

  if (current.isLoading && !savedOverride) {
    return <LoadingState label="Loading itinerary" rows={5} />
  }

  // Empty trip state (before Version 1 exists and before manual board mode is opened)
  if (hasNoSavedItinerary && !manualEmptyMode && !optimisticItinerary) {
    const isPlannerOpen = drawerMode === 'plan'
    return (
      <section
        ref={pageRef}
        className={styles.page}
        aria-labelledby="itinerary-heading"
        onKeyDown={handleWorkspaceKeyDown}
      >
        <div className={styles.topBar}>
          <div className={styles.headingGroup}>
            <h2 id="itinerary-heading" className="md-title-large">
              Itinerary
            </h2>
            <p className={styles.headingMeta}>
              Auto-generate from the destination catalog, or build your schedule directly on the multi-day board.
            </p>
          </div>
          <div className={styles.topActions}>
            <Button
              data-top-trigger="custom-places"
              variant="outlined"
              icon={Sparkles}
              disabled={isUnsupportedDestination}
              onClick={() =>
                setCustomDialog({
                  isOpen: true,
                  mode: customPlaces.length > 0 ? 'library' : 'create',
                  initialName: '',
                  targetDayDate: trip.start_date,
                  editingPlace: null,
                })
              }
            >
              Custom places ({customPlaces.length})
            </Button>
          </div>
        </div>

        {hasBudgetFields && <ItineraryBudgetStrip trip={trip} savedBudget={savedBudget} />}

        {isPlannerOpen ? (
          <div className={styles.workspaceWithDrawer}>
            <div className={styles.mainColumn}>
              <GeneratePanel
                tripId={trip.id}
                trip={trip}
                current={undefined}
                customPlaces={customPlaces}
                onGenerated={(saved) => {
                  setDrawerMode('none')
                  serverVersionRef.current = saved.version
                  serverItemIdsRef.current = collectItineraryItemIds(saved)
                  setUndoStack([])
                  setRedoStack([])
                  setSavedOverride({ tripId: trip.id, tripUpdatedAt: trip.updated_at, data: saved })
                }}
                onCancel={closeDrawer}
                onFailed={reloadFromServer}
              />
            </div>
            <aside className={styles.sideColumn} aria-label="Planning guidance">
              <div className={styles.sideSticky}>
                <Card title="How TAOAS plans your days" size="regular">
                  <ul className={styles.guidanceList}>
                    <li>Pick must-see places and custom places, or leave empty for interest-based picks.</li>
                    <li>Known opening hours, typical visit duration, and route estimates are checked per day.</li>
                    <li>Drag stops across days or adjust times with single-click ±15m buttons anytime after.</li>
                  </ul>
                </Card>
              </div>
            </aside>
          </div>
        ) : (
          <EmptyState
            icon={CalendarPlus}
            title="No itinerary yet"
            message={
              isUnsupportedDestination
                ? `"${trip.destination}" is outside the Malaysia itinerary catalog. Choose a Malaysian destination in Edit trip above to generate or build a daily schedule.`
                : 'Auto-plan days from Malaysia attractions, or start adding catalog and custom places directly on the board.'
            }
            action={
              <div className={styles.emptyActionGroup}>
                <Button
                  data-top-trigger="plan"
                  variant="filled"
                  icon={CalendarPlus}
                  onClick={() => openDrawer('plan', 'plan')}
                >
                  Plan itinerary
                </Button>
                <Button
                  variant="tonal"
                  icon={Columns3}
                  disabled={isUnsupportedDestination}
                  onClick={() => {
                    setManualEmptyMode(true)
                    setExpandedQuickAddDay(trip.start_date)
                  }}
                >
                  Build manually on board
                </Button>
              </div>
            }
          />
        )}

        <CustomPlaceDialog
          isOpen={customDialog.isOpen}
          mode={customDialog.mode}
          tripId={trip.id}
          destination={trip.destination}
          initialName={customDialog.initialName}
          targetDayLabel="Day 1"
          editingPlace={customDialog.editingPlace}
          customPlaces={customPlaces}
          onClose={closeCustomDialog}
          onCreatePlace={handleCreateCustomFromDialog}
          onUpdatePlace={handleUpdateCustomFromDialog}
          onDeletePlace={handleDeleteCustomPlace}
          onScheduleExisting={(place) => handleAddPlaceToDay(place.attraction, trip.start_date)}
          onSwitchMode={(mode, place) =>
            setCustomDialog((prev) => ({ ...prev, mode, editingPlace: place ?? null }))
          }
        />
      </section>
    )
  }

  if ((current.error && !hasNoSavedItinerary && !authoritativeItinerary) || !baseLiveItinerary) {
    return (
      <ErrorState
        title="Could not load the itinerary"
        message={current.error?.message ?? ''}
        onRetry={current.reload}
      />
    )
  }

  const isStale = authoritativeItinerary?.is_stale ?? false
  const versionNumber = authoritativeItinerary?.version ?? 0
  const conflictIds = shown ? itemIdsWithConflicts(shown.conflicts) : new Set<number>()
  const conflictDateSet = shown ? datesWithConflicts(shown, conflictIds) : new Set<string>()

  const allDaysWithNumbers = (shown?.days ?? []).map((day, idx) => ({
    day,
    dayNumber: idx + 1,
  }))
  const clampedPageStart = Math.min(
    Math.max(0, pageStart),
    Math.max(0, allDaysWithNumbers.length - DAYS_PER_BOARD_PAGE),
  )
  const visibleBoardDays = allDaysWithNumbers.slice(
    clampedPageStart,
    clampedPageStart + DAYS_PER_BOARD_PAGE,
  )

  const activeDayIndex = Math.max(
    0,
    (shown?.days ?? []).findIndex((d) => d.date === effectiveActiveDay),
  )
  const activeDayLabel = `Day ${activeDayIndex + 1}`

  const showSidePane = viewMode === 'list' || drawerMode !== 'none'

  return (
    <section
      ref={pageRef}
      tabIndex={-1}
      className={styles.page}
      aria-labelledby="itinerary-heading"
      onKeyDown={handleWorkspaceKeyDown}
    >
      <div className={styles.topBar}>
        <div className={styles.headingGroup}>
          <div className={styles.headingTitleRow}>
            <h2 id="itinerary-heading" className="md-title-large">
              Itinerary
            </h2>
            {isHistory ? (
              <Badge tone="neutral">Read-only history</Badge>
            ) : isStale ? (
              <Badge tone="warning" icon={TriangleAlert}>
                Needs replan
              </Badge>
            ) : isSyncing ? (
              <Badge tone="neutral">Saving…</Badge>
            ) : versionNumber === 0 ? (
              <Badge tone="neutral">Manual draft</Badge>
            ) : (
              <Badge tone="accent">Saved</Badge>
            )}
          </div>
          <p className={styles.headingMeta}>
            {versionNumber > 0 && authoritativeItinerary ? (
              <>
                Version {authoritativeItinerary.version} ·{' '}
                {CHANGE_KIND_LABELS[authoritativeItinerary.change_kind]} ·{' '}
                {formatDateTime(authoritativeItinerary.generated_at)}
              </>
            ) : (
              'Add any catalog or custom place below to save Version 1.'
            )}
          </p>
        </div>

        <div className={styles.topActions}>
          <SegmentedControl
            ariaLabel="Itinerary layout view"
            options={VIEW_MODE_OPTIONS}
            value={viewMode}
            onChange={setViewMode}
          />

          {canEdit && (
            <div className={styles.undoGroup} role="group" aria-label="Undo and redo">
              <Button
                variant="text"
                size="small"
                icon={Undo2}
                disabled={undoStack.length === 0}
                aria-label="Undo"
                title="Undo (Ctrl+Z)"
                onClick={handleUndo}
              >
                Undo
              </Button>
              <Button
                variant="text"
                size="small"
                icon={Redo2}
                disabled={redoStack.length === 0}
                aria-label="Redo"
                title="Redo (Ctrl+Y)"
                onClick={handleRedo}
              >
                Redo
              </Button>
            </div>
          )}

          {canEdit && (
            <Button
              data-top-trigger="add"
              variant="outlined"
              icon={MapPinPlus}
              onClick={() => openQuickAddForActiveDay('top')}
            >
              Add a place
            </Button>
          )}

          {!isHistory && (
            <Button
              data-top-trigger="custom-places"
              variant="outlined"
              icon={Sparkles}
              disabled={isUnsupportedDestination}
              onClick={() =>
                setCustomDialog({
                  isOpen: true,
                  mode: customPlaces.length > 0 ? 'library' : 'create',
                  initialName: '',
                  targetDayDate: effectiveActiveDay,
                  editingPlace: null,
                })
              }
            >
              Custom places ({customPlaces.length})
            </Button>
          )}

          {!isHistory && (
            <Button
              data-top-trigger="plan"
              variant={isStale ? 'filled' : 'tonal'}
              icon={SlidersHorizontal}
              onClick={() =>
                drawerMode === 'plan' ? closeDrawer() : openDrawer('plan', 'plan')
              }
            >
              Plan again
            </Button>
          )}

          {versionNumber > 0 && viewMode === 'board' && (
            <Button
              data-top-trigger="history"
              variant={drawerMode === 'history' ? 'tonal' : 'text'}
              icon={History}
              onClick={() =>
                drawerMode === 'history' ? closeDrawer() : openDrawer('history', 'history')
              }
            >
              History (v{versionNumber})
            </Button>
          )}

          <Button
            data-top-trigger="shortcuts"
            variant="text"
            size="small"
            icon={Keyboard}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={() => setShowShortcutsModal(true)}
          >
            Shortcuts
          </Button>

          {!isHistory && !isStale && versionNumber > 0 && (
            <ButtonLink to={`/trips/${trip.id}/journal`} variant="tonal" icon={BookOpen}>
              Overview & journal
            </ButtonLink>
          )}
        </div>
      </div>

      {hasBudgetFields && <ItineraryBudgetStrip trip={trip} savedBudget={savedBudget} />}

      {syncError && (
        <div role="alert" className={styles.errorAlertRow}>
          <span>{syncError}</span>
          <Button variant="text" size="small" onClick={() => setSyncError(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {isStale && !isHistory && (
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

      {shown && shown.conflicts.length > 0 && (
        <Card
          tone="warning"
          size="regular"
          title={
            <span className={styles.conflictTitle}>
              <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
              {pluralize(shown.conflicts.length, 'conflict')} to review
            </span>
          }
        >
          <ul className={styles.conflictList}>
            {shown.conflicts.map((conflict, index) => (
              <li key={index}>{conflict.message}</li>
            ))}
          </ul>
        </Card>
      )}

      {shown && <UnscheduledList entries={shown.unscheduled} />}

      <div className={showSidePane ? styles.workspaceWithDrawer : styles.workspaceFull}>
        <div className={styles.mainColumn}>
          {isHistory && viewed.isLoading && <LoadingState label="Loading version" rows={3} />}
          {isHistory && viewed.error && (
            <ErrorState
              title="Could not load this version"
              message={viewed.error.message}
              onRetry={viewed.reload}
            />
          )}

          {shown && viewMode === 'board' && (
            <>
              <ItineraryDayStrip
                days={shown.days}
                conflictDays={conflictDateSet}
                pageStart={clampedPageStart}
                daysPerPage={DAYS_PER_BOARD_PAGE}
                activeDayDate={effectiveActiveDay}
                draggingItemId={draggingItemId}
                canEdit={canEdit}
                onSelectDay={(dayIdx, dayDate) => {
                  setActiveDayDate(dayDate)
                  if (
                    dayIdx < clampedPageStart ||
                    dayIdx >= clampedPageStart + DAYS_PER_BOARD_PAGE
                  ) {
                    const maxStart = Math.max(0, shown.days.length - DAYS_PER_BOARD_PAGE)
                    setPageStart(Math.min(maxStart, Math.max(0, dayIdx)))
                  }
                }}
                onPageChange={setPageStart}
                onDropOnDayPill={handleDropOnDayPill}
              />

              <ItineraryBoard
                visibleDays={visibleBoardDays}
                selectedItemId={selectedVisit?.item.item_id ?? null}
                activeDayDate={effectiveActiveDay}
                conflictItemIds={conflictIds}
                canEdit={canEdit}
                draggingItemId={draggingItemId}
                expandedQuickAddDay={expandedQuickAddDay}
                attractions={attractions}
                customPlaces={customPlaces}
                plannedCatalogDays={plannedCatalogDays}
                onSelectStop={(itemId, dayDate) => {
                  setSelectedItemId(itemId)
                  setActiveDayDate(dayDate)
                }}
                onFocusDay={setActiveDayDate}
                onExpandQuickAdd={handleExpandQuickAdd}
                onDragStartStop={(itemId) => setDraggingItemId(itemId)}
                onDragEndStop={() => setDraggingItemId(null)}
                onDropStopAt={handleDropStopAt}
                onNudgeTime={handleNudgeTime}
                onSetStartTime={handleSetStartTime}
                onAdjustDuration={handleAdjustDuration}
                onToggleLock={handleToggleLock}
                onChangePriority={handleChangePriority}
                onEditCustomPlace={(item) => {
                  const found = customPlaces.find(
                    (cp) => cp.attraction.attraction_id === item.attraction.attraction_id,
                  )
                  if (found) {
                    setCustomDialog({
                      isOpen: true,
                      mode: 'edit',
                      initialName: found.attraction.name,
                      targetDayDate: effectiveActiveDay,
                      editingPlace: found,
                    })
                  }
                }}
                onInspectDetails={(itemId) => {
                  setSelectedItemId(itemId)
                  openDrawer('details')
                }}
                onRemoveStop={handleRemoveStop}
                onAddPlaceToDay={handleAddPlaceToDay}
                onQuickCreateCustom={handleQuickCreateCustom}
                onOpenCustomDetails={(initialName, dayDate) =>
                  setCustomDialog({
                    isOpen: true,
                    mode: 'create',
                    initialName,
                    targetDayDate: dayDate,
                    editingPlace: null,
                  })
                }
                onJumpToPlanned={handleJumpToPlanned}
              />
            </>
          )}

          {shown && viewMode === 'list' && (
            <TimelineListView
              itinerary={shown}
              selectedItemId={selectedVisit?.item.item_id ?? null}
              conflictIds={conflictIds}
              canEdit={canEdit}
              draggingItemId={draggingItemId}
              expandedQuickAddDay={expandedQuickAddDay}
              attractions={attractions}
              customPlaces={customPlaces}
              plannedCatalogDays={plannedCatalogDays}
              onSelectStop={(itemId, dayDate) => {
                setSelectedItemId(itemId)
                setActiveDayDate(dayDate)
              }}
              onExpandQuickAdd={handleExpandQuickAdd}
              onDragStartStop={setDraggingItemId}
              onDragEndStop={() => setDraggingItemId(null)}
              onDropStopAt={handleDropStopAt}
              onNudgeTime={handleNudgeTime}
              onSetStartTime={handleSetStartTime}
              onAdjustDuration={handleAdjustDuration}
              onToggleLock={handleToggleLock}
              onChangePriority={handleChangePriority}
              onEditCustomPlace={(item) => {
                const found = customPlaces.find(
                  (cp) => cp.attraction.attraction_id === item.attraction.attraction_id,
                )
                if (found) {
                  setCustomDialog({
                    isOpen: true,
                    mode: 'edit',
                    initialName: found.attraction.name,
                    targetDayDate: effectiveActiveDay,
                    editingPlace: found,
                  })
                }
              }}
              onRemoveStop={handleRemoveStop}
              onAddPlaceToDay={handleAddPlaceToDay}
              onQuickCreateCustom={handleQuickCreateCustom}
              onOpenCustomDetails={(initialName, dayDate) =>
                setCustomDialog({
                  isOpen: true,
                  mode: 'create',
                  initialName,
                  targetDayDate: dayDate,
                  editingPlace: null,
                })
              }
              onJumpToPlanned={handleJumpToPlanned}
            />
          )}

          {versionNumber > 0 && viewMode === 'list' && (
            <VersionHistory
              tripId={trip.id}
              currentVersion={versionNumber}
              selectedVersion={viewedVersion}
              onSelect={(version) => {
                setViewedVersion(version)
                setDrawerMode('none')
              }}
            />
          )}
        </div>

        {showSidePane && (
          <aside className={styles.sideColumn} aria-label="Itinerary workspace panel">
            <div className={styles.sideSticky}>
              {!isHistory && drawerMode === 'plan' ? (
                <GeneratePanel
                  tripId={trip.id}
                  trip={trip}
                  current={authoritativeItinerary}
                  customPlaces={customPlaces}
                  onGenerated={(saved) => {
                    setDrawerMode('none')
                    serverVersionRef.current = saved.version
                    serverItemIdsRef.current = collectItineraryItemIds(saved)
                    setUndoStack([])
                    setRedoStack([])
                    setSavedOverride({ tripId: trip.id, tripUpdatedAt: trip.updated_at, data: saved })
                    setOptimisticItinerary(null)
                    if (saved.days[0]?.items[0]) {
                      setSelectedItemId(saved.days[0].items[0].item_id)
                    }
                  }}
                  onCancel={closeDrawer}
                  onFailed={reloadFromServer}
                />
              ) : drawerMode === 'history' && versionNumber > 0 ? (
                <div className={styles.drawerSectionWrap}>
                  <div className={styles.drawerCloseRow}>
                    <span className="md-label-large">Saved snapshots</span>
                    <Button variant="text" size="small" icon={X} onClick={closeDrawer}>
                      Close
                    </Button>
                  </div>
                  <VersionHistory
                    tripId={trip.id}
                    currentVersion={versionNumber}
                    selectedVersion={viewedVersion}
                    onSelect={(version) => setViewedVersion(version)}
                  />
                </div>
              ) : (
                <VisitProvenancePane
                  itinerary={shown}
                  selectedVisit={selectedVisit}
                  isHistory={isHistory}
                  isStale={isStale}
                  showClose={viewMode === 'board'}
                  onClose={closeDrawer}
                  onBackToCurrent={() => setViewedVersion(null)}
                  onOpenPlanner={() => openDrawer('plan', 'plan')}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      {snackbarMessage && (
        <div className={styles.snackbar} role="status" aria-live="polite">
          <span>{snackbarMessage}</span>
          {undoStack.length > 0 && canEdit && (
            <button type="button" className={styles.snackbarUndoBtn} onClick={handleUndo}>
              Undo
            </button>
          )}
          <button
            type="button"
            className={styles.snackbarDismissBtn}
            aria-label="Dismiss notification"
            onClick={() => setSnackbarMessage(null)}
          >
            <X size={15} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}

      <CustomPlaceDialog
        isOpen={customDialog.isOpen}
        mode={customDialog.mode}
        tripId={trip.id}
        destination={trip.destination}
        initialName={customDialog.initialName}
        targetDayLabel={activeDayLabel}
        editingPlace={customDialog.editingPlace}
        customPlaces={customPlaces}
        onClose={closeCustomDialog}
        onCreatePlace={handleCreateCustomFromDialog}
        onUpdatePlace={handleUpdateCustomFromDialog}
        onDeletePlace={handleDeleteCustomPlace}
        onScheduleExisting={(place) => handleAddPlaceToDay(place.attraction, effectiveActiveDay)}
        onSwitchMode={(mode, place) =>
          setCustomDialog((prev) => ({ ...prev, mode, editingPlace: place ?? null }))
        }
      />

      {showShortcutsModal && (
        <ShortcutsHelpDialog onClose={closeShortcutsDialog} />
      )}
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

interface TimelineListViewProps {
  itinerary: Itinerary
  selectedItemId: number | null
  conflictIds: Set<number>
  canEdit: boolean
  draggingItemId: number | null
  expandedQuickAddDay: string | null
  attractions: Attraction[]
  customPlaces: CustomPlaceRead[]
  plannedCatalogDays: Map<string, number>
  onSelectStop: (itemId: number, dayDate: string) => void
  onExpandQuickAdd: (dayDate: string | null) => void
  onDragStartStop: (itemId: number) => void
  onDragEndStop: () => void
  onDropStopAt: (itemId: number, targetDayDate: string, targetIndex: number) => void
  onNudgeTime: (itemId: number, deltaMinutes: number) => void
  onSetStartTime: (itemId: number, startTime: string) => void
  onAdjustDuration: (itemId: number, nextDurationMin: number) => void
  onToggleLock: (item: ItineraryItem) => void
  onChangePriority: (itemId: number, priority: ItineraryItem['priority']) => void
  onEditCustomPlace: (item: ItineraryItem) => void
  onRemoveStop: (itemId: number) => void
  onAddPlaceToDay: (attraction: Attraction, dayDate: string) => void
  onQuickCreateCustom: (name: string, dayDate: string) => Promise<void>
  onOpenCustomDetails: (initialName: string, dayDate: string) => void
  onJumpToPlanned: (attractionId: string) => void
}

/** Single-column vertical timeline alternative view (preserves drag & 1-click micro-controls). */
function TimelineListView({
  itinerary,
  selectedItemId,
  conflictIds,
  canEdit,
  draggingItemId,
  expandedQuickAddDay,
  attractions,
  customPlaces,
  plannedCatalogDays,
  onSelectStop,
  onExpandQuickAdd,
  onDragStartStop,
  onDragEndStop,
  onDropStopAt,
  onNudgeTime,
  onSetStartTime,
  onAdjustDuration,
  onToggleLock,
  onChangePriority,
  onEditCustomPlace,
  onRemoveStop,
  onAddPlaceToDay,
  onQuickCreateCustom,
  onOpenCustomDetails,
  onJumpToPlanned,
}: TimelineListViewProps) {
  return (
    <ol className={styles.days}>
      {itinerary.days.map((day, dayIndex) => (
        <li
          key={day.date}
          className={styles.day}
          onDragOver={(e) => {
            if (canEdit) e.preventDefault()
          }}
          onDrop={(e) => {
            if (!canEdit) return
            e.preventDefault()
            const id = draggingItemId ?? Number(e.dataTransfer?.getData('text/plain'))
            if (id) onDropStopAt(id, day.date, day.items.length)
          }}
        >
          <div className={styles.dayHeader}>
            <h3 className={styles.dayTitle}>
              <List size={16} strokeWidth={1.75} aria-hidden="true" />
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
                <li key={item.item_id} className={styles.timelineRow}>
                  <StopCard
                    item={item}
                    dayDate={day.date}
                    isSelected={selectedItemId === item.item_id}
                    hasConflict={conflictIds.has(item.item_id)}
                    canEdit={canEdit}
                    isDragging={draggingItemId === item.item_id}
                    onSelect={() => onSelectStop(item.item_id, day.date)}
                    onDragStart={(id) => onDragStartStop(id)}
                    onDragEnd={onDragEndStop}
                    onNudgeTime={(d) => onNudgeTime(item.item_id, d)}
                    onSetStartTime={(t) => onSetStartTime(item.item_id, t)}
                    onAdjustDuration={(d) => onAdjustDuration(item.item_id, d)}
                    onToggleLock={() => onToggleLock(item)}
                    onChangePriority={(p) => onChangePriority(item.item_id, p)}
                    onEditCustomPlace={() => onEditCustomPlace(item)}
                    onRemove={() => onRemoveStop(item.item_id)}
                  />
                </li>
              ))}
            </ol>
          )}

          {canEdit && (
            <QuickAddBar
              dayDate={day.date}
              dayNumber={dayIndex + 1}
              attractions={attractions}
              customPlaces={customPlaces}
              plannedCatalogDays={plannedCatalogDays}
              isExpanded={expandedQuickAddDay === day.date}
              onExpandChange={(open) => onExpandQuickAdd(open ? day.date : null)}
              onAddPlace={onAddPlaceToDay}
              onQuickCreateCustom={onQuickCreateCustom}
              onOpenCustomDetails={onOpenCustomDetails}
              onJumpToPlanned={onJumpToPlanned}
            />
          )}
        </li>
      ))}
    </ol>
  )
}

interface VisitProvenancePaneProps {
  itinerary: Itinerary | undefined
  selectedVisit: SelectedVisit | null
  isHistory: boolean
  isStale: boolean
  showClose: boolean
  onClose: () => void
  onBackToCurrent: () => void
  onOpenPlanner: () => void
}

function VisitProvenancePane({
  itinerary,
  selectedVisit,
  isHistory,
  isStale,
  showClose,
  onClose,
  onBackToCurrent,
  onOpenPlanner,
}: VisitProvenancePaneProps) {
  if (!itinerary || !selectedVisit) {
    return (
      <Card
        size="regular"
        title="Visit details"
        accessory={
          showClose ? (
            <Button variant="text" size="small" icon={X} onClick={onClose}>
              Close
            </Button>
          ) : undefined
        }
      >
        <div className={styles.detailPane}>
          <p className={styles.readOnlyNote}>
            {isHistory
              ? 'This historical version had no scheduled stops.'
              : 'Select any stop card to inspect its data sources, coordinates, and route provenance.'}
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
    <Card
      size="regular"
      title={`Selected visit: ${attraction.name}`}
      accessory={
        showClose ? (
          <Button variant="text" size="small" icon={X} onClick={onClose}>
            Close
          </Button>
        ) : undefined
      }
    >
      <div className={styles.detailPane}>
        <div className={styles.detailHeader}>
          <p className={styles.detailSubhead}>
            Day {dayNumber} · {formatWeekdayDate(day)} · {formatTime(item.start_time)}–{formatTime(item.end_time)}
          </p>
          <p className={styles.detailSubhead}>
            {ATTRACTION_TYPE_LABELS[attraction.type]} · {item.priority} priority
            {item.locked ? ' · fixed time' : ''}
            {attraction.is_custom ? ' · custom place' : ''}
          </p>
        </div>

        <dl className={styles.detailFacts}>
          <div>
            <dt>Stay duration</dt>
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
          <div>
            <dt>Coordinates</dt>
            <dd className="tabular-nums">
              {attraction.coordinates_status === 'available' &&
              attraction.lat != null &&
              attraction.lng != null
                ? `${attraction.lat.toFixed(4)}, ${attraction.lng.toFixed(4)}`
                : 'Unavailable'}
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

        {isHistory && (
          <p className={styles.readOnlyNote}>
            Historical snapshot — switch back to the current version to drag, re-time, or edit stops.
          </p>
        )}
        {isStale && !isHistory && (
          <p className={styles.readOnlyNote}>
            Editing is paused because the trip changed. Use Plan again above to update this schedule first.
          </p>
        )}
      </div>
    </Card>
  )
}

function ShortcutsHelpDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    function onWindowKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [onClose])

  return (
    <div className={styles.dialogBackdrop} onClick={onClose}>
      <dialog
        open
        aria-modal="true"
        aria-label="Itinerary keyboard shortcuts"
        className={styles.dialogSurface}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.dialogHeader}>
          <div>
            <h3 className="md-title-large">Keyboard & mouse shortcuts</h3>
            <p className={styles.dialogSubtitle}>
              Fast ways to rearrange, re-time, and add stops without opening nested forms.
            </p>
          </div>
          <button
            type="button"
            className={styles.iconCloseBtn}
            aria-label="Close keyboard shortcuts"
            onClick={onClose}
          >
            <X size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <dl className={styles.shortcutGrid}>
          <div>
            <dt>
              <kbd>Drag</kbd> / <kbd>Alt</kbd> + <kbd>↑ ↓ ← →</kbd>
            </dt>
            <dd>Move stop within day or across days (Smart Auto-Reflow)</dd>
          </div>
          <div>
            <dt>
              <kbd>↑ ↓ ← →</kbd>
            </dt>
            <dd>Select stops across day columns</dd>
          </div>
          <div>
            <dt>
              <kbd>A</kbd> / <kbd>/</kbd> / <kbd>Ctrl + K</kbd>
            </dt>
            <dd>Quick-search catalog or create custom place on Enter</dd>
          </div>
          <div>
            <dt>
              <kbd>[</kbd> / <kbd>]</kbd>
            </dt>
            <dd>Nudge start time -15 min / +15 min</dd>
          </div>
          <div>
            <dt>
              <kbd>Shift + [</kbd> / <kbd>Shift + ]</kbd>
            </dt>
            <dd>Shorten / extend stay duration by 15 min</dd>
          </div>
          <div>
            <dt>
              <kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd>
            </dt>
            <dd>Set High / Medium / Low priority</dd>
          </div>
          <div>
            <dt>
              <kbd>L</kbd>
            </dt>
            <dd>Lock or unlock stop time</dd>
          </div>
          <div>
            <dt>
              <kbd>Delete</kbd> / <kbd>Backspace</kbd>
            </dt>
            <dd>Remove selected stop (instant Undo)</dd>
          </div>
          <div>
            <dt>
              <kbd>Ctrl + Z</kbd> / <kbd>Ctrl + Y</kbd>
            </dt>
            <dd>Undo / Redo recent edits</dd>
          </div>
        </dl>

        <div className={styles.dialogFooter}>
          <Button variant="filled" onClick={onClose}>
            Got it
          </Button>
        </div>
      </dialog>
    </div>
  )
}
