// Owner: itinerary teammate.
// MD3 modal dialog for creating, editing, geocoding, and managing trip-scoped custom places.

import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Compass, MapPin, MapPinPlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import type {
  Attraction,
  CustomPlaceCreate,
  CustomPlaceGeocodeResponse,
  CustomPlaceRead,
  CustomPlaceUpdate,
} from '../../api/client'
import { Badge, Button, SourceInfo } from '../../components'
import { geocodeCustomPlace } from './itineraryApi'
import { ATTRACTION_TYPE_LABELS, DURATION_PRESETS_MIN } from './labels'
import { TimeInput } from './TimeInput'
import styles from './ItineraryPage.module.css'

const PLACE_TYPES: Attraction['type'][] = [
  'other',
  'market',
  'cultural',
  'historical',
  'natural',
  'protected_area',
  'wildlife',
]

export interface CustomPlaceDialogProps {
  isOpen: boolean
  mode: 'create' | 'edit' | 'library'
  tripId: number
  destination: string
  initialName?: string
  targetDayLabel?: string
  editingPlace?: CustomPlaceRead | null
  customPlaces: CustomPlaceRead[]
  onClose: () => void
  onCreatePlace: (data: CustomPlaceCreate, scheduleNow: boolean) => Promise<void>
  onUpdatePlace: (placeId: number, data: CustomPlaceUpdate) => Promise<void>
  onDeletePlace: (placeId: number) => Promise<void>
  onScheduleExisting: (place: CustomPlaceRead) => void
  onSwitchMode: (mode: 'create' | 'edit' | 'library', place?: CustomPlaceRead | null) => void
}

export function CustomPlaceDialog(props: CustomPlaceDialogProps) {
  if (!props.isOpen) return null
  const resetKey = `${props.mode}:${props.editingPlace?.id ?? 'new'}:${props.editingPlace?.updated_at ?? ''}:${props.initialName ?? ''}`
  return <CustomPlaceDialogBody key={resetKey} {...props} />
}

function CustomPlaceDialogBody({
  mode,
  tripId,
  destination,
  initialName = '',
  targetDayLabel,
  editingPlace,
  customPlaces,
  onClose,
  onCreatePlace,
  onUpdatePlace,
  onDeletePlace,
  onScheduleExisting,
  onSwitchMode,
}: CustomPlaceDialogProps) {
  const headingId = useId()
  const nameId = useId()
  const typeId = useId()
  const durationId = useId()
  const notesId = useId()
  const latId = useId()
  const lngId = useId()

  const editAttr = mode === 'edit' && editingPlace ? editingPlace.attraction : null
  const hasEditCoords =
    editAttr !== null &&
    editAttr.coordinates_status === 'available' &&
    editAttr.lat != null &&
    editAttr.lng != null

  const [name, setName] = useState(editAttr ? editAttr.name : initialName)
  const [placeType, setPlaceType] = useState<Attraction['type']>(editAttr ? editAttr.type : 'other')
  const [durationMin, setDurationMin] = useState(editAttr ? editAttr.visit_duration_min : 60)
  const [notes, setNotes] = useState(editAttr?.notes ?? '')
  const [hasHours, setHasHours] = useState(Boolean(editAttr?.opening_hours))
  const [openTime, setOpenTime] = useState(editAttr?.opening_hours?.open_time ?? '09:00:00')
  const [closeTime, setCloseTime] = useState(editAttr?.opening_hours?.close_time ?? '21:00:00')
  const [latText, setLatText] = useState(hasEditCoords && editAttr ? String(editAttr.lat) : '')
  const [lngText, setLngText] = useState(hasEditCoords && editAttr ? String(editAttr.lng) : '')
  const [coordSource, setCoordSource] = useState<string | null>(
    hasEditCoords && editAttr ? editAttr.source : null,
  )
  const [coordRetrievedAt, setCoordRetrievedAt] = useState<string | null>(
    hasEditCoords && editAttr ? editAttr.retrieved_at : null,
  )
  const [geocodeHint, setGeocodeHint] = useState<string | null>(null)
  const [isGeocoding, setIsGeocoding] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    function onWindowKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape' && !isSaving) {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [isSaving, onClose])

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && !isSaving) {
      event.stopPropagation()
      onClose()
    }
  }

  async function handleMatchCoordinates() {
    const query = name.trim()
    if (!query) {
      setGeocodeHint('Enter a place name first to search for coordinates.')
      return
    }
    setIsGeocoding(true)
    setGeocodeHint(null)
    setError(null)
    try {
      const result: CustomPlaceGeocodeResponse = await geocodeCustomPlace(tripId, { query })
      if (result.coordinates_status === 'available' && result.lat != null && result.lng != null) {
        setLatText(String(result.lat))
        setLngText(String(result.lng))
        setCoordSource(result.source ?? null)
        setCoordRetrievedAt(result.retrieved_at ?? null)
        setGeocodeHint(`Matched "${result.matched_name ?? query}" in Malaysia.`)
      } else {
        setGeocodeHint(
          'No Malaysia coordinates matched — travel times to and from this stop will show as Unavailable.',
        )
      }
    } catch {
      setGeocodeHint('Geocoding service unavailable — you can still save without coordinates.')
    } finally {
      setIsGeocoding(false)
    }
  }

  function clearCoordinates() {
    setLatText('')
    setLngText('')
    setCoordSource(null)
    setCoordRetrievedAt(null)
    setGeocodeHint('Coordinates cleared — route travel time will show as Unavailable.')
  }

  function parseCoordinates(): { lat: number | null; lng: number | null; errorMsg: string | null } {
    const rawLat = latText.trim()
    const rawLng = lngText.trim()
    if (!rawLat && !rawLng) {
      return { lat: null, lng: null, errorMsg: null }
    }
    if (!rawLat || !rawLng) {
      return { lat: null, lng: null, errorMsg: 'Provide both latitude and longitude, or leave both blank.' }
    }
    const parsedLat = Number(rawLat)
    const parsedLng = Number(rawLng)
    if (Number.isNaN(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      return { lat: null, lng: null, errorMsg: 'Latitude must be a number between -90 and 90.' }
    }
    if (Number.isNaN(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      return { lat: null, lng: null, errorMsg: 'Longitude must be a number between -180 and 180.' }
    }
    return { lat: parsedLat, lng: parsedLng, errorMsg: null }
  }

  async function submitForm(scheduleNow: boolean, event?: FormEvent) {
    event?.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Enter a name for this custom place.')
      return
    }
    if (durationMin < 15 || durationMin > 720 || Number.isNaN(durationMin)) {
      setError('Stay duration must be between 15 and 720 minutes.')
      return
    }
    if (hasHours && closeTime <= openTime) {
      setError('Closing time must be later than opening time on the same day.')
      return
    }
    const coords = parseCoordinates()
    if (coords.errorMsg) {
      setError(coords.errorMsg)
      return
    }

    setIsSaving(true)
    setError(null)
    try {
      if (mode === 'edit' && editingPlace) {
        const updatePayload: CustomPlaceUpdate = {
          name: trimmedName,
          type: placeType,
          visit_duration_min: durationMin,
          notes: notes.trim() || null,
          clear_notes: notes.trim().length === 0,
          opening_hours: hasHours ? { open_time: openTime, close_time: closeTime } : null,
          clear_opening_hours: !hasHours,
          lat: coords.lat,
          lng: coords.lng,
          clear_coordinates: coords.lat === null,
          coord_source: coords.lat !== null ? coordSource : null,
        }
        await onUpdatePlace(editingPlace.id, updatePayload)
      } else {
        const createPayload: CustomPlaceCreate = {
          name: trimmedName,
          type: placeType,
          visit_duration_min: durationMin,
          notes: notes.trim() || null,
          opening_hours: hasHours ? { open_time: openTime, close_time: closeTime } : null,
          lat: coords.lat,
          lng: coords.lng,
          coord_source: coords.lat !== null ? coordSource : null,
        }
        await onCreatePlace(createPayload, scheduleNow)
      }
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save custom place.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className={styles.dialogBackdrop} onKeyDown={handleKeyDown}>
      <dialog
        open
        aria-modal="true"
        aria-labelledby={headingId}
        className={styles.dialogSurface}
      >
        <div className={styles.dialogHeader}>
          <div>
            <h3 id={headingId} className="md-title-large">
              {mode === 'library'
                ? `Custom places (${customPlaces.length})`
                : mode === 'edit'
                  ? 'Edit custom place'
                  : 'New custom place'}
            </h3>
            <p className={styles.dialogSubtitle}>
              {mode === 'library'
                ? `Saved for this ${destination} trip — reusable across any day and kept during replanning.`
                : mode === 'edit'
                  ? 'Changes update your trip library and all scheduled stops using this custom place.'
                  : `Only a name is required. Coordinates are optional for ${destination}.`}
            </p>
          </div>
          <button
            type="button"
            className={styles.iconCloseBtn}
            aria-label="Close custom place dialog"
            onClick={onClose}
          >
            <X size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {mode === 'library' ? (
          <div className={styles.dialogBody}>
            {customPlaces.length === 0 ? (
              <p className={styles.dialogHint}>
                No custom places created yet. Add hotels, cafés, hawker stalls, or meeting points.
              </p>
            ) : (
              <ul className={styles.customLibraryList} aria-label="Trip custom places">
                {customPlaces.map((place) => (
                  <li key={place.id} className={styles.customLibraryItem}>
                    <div className={styles.customLibraryInfo}>
                      <div className={styles.customLibraryTitleRow}>
                        <span className={styles.customLibraryName}>{place.attraction.name}</span>
                        <Badge tone="accent">Custom</Badge>
                        {place.attraction.coordinates_status === 'available' ? (
                          <Badge tone="neutral">Coordinates matched</Badge>
                        ) : (
                          <Badge tone="neutral">No coordinates</Badge>
                        )}
                      </div>
                      <span className={styles.customLibraryMeta}>
                        {ATTRACTION_TYPE_LABELS[place.attraction.type]} · {place.attraction.visit_duration_min} min
                        {place.attraction.notes ? ` · ${place.attraction.notes}` : ''}
                      </span>
                    </div>
                    <div className={styles.customLibraryActions}>
                      <Button
                        variant="tonal"
                        size="small"
                        icon={MapPinPlus}
                        onClick={() => {
                          onScheduleExisting(place)
                          onClose()
                        }}
                      >
                        {targetDayLabel ? `Add to ${targetDayLabel}` : 'Add to day'}
                      </Button>
                      <Button
                        variant="outlined"
                        size="small"
                        icon={Pencil}
                        onClick={() => onSwitchMode('edit', place)}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="text"
                        size="small"
                        icon={Trash2}
                        aria-label={`Delete ${place.attraction.name}`}
                        onClick={() => void onDeletePlace(place.id)}
                      >
                        Delete
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className={styles.dialogFooter}>
              <Button variant="filled" icon={Plus} onClick={() => onSwitchMode('create', null)}>
                Create custom place
              </Button>
              <Button variant="text" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form className={styles.dialogBody} onSubmit={(e) => void submitForm(true, e)}>
            <div className={styles.formField}>
              <label htmlFor={nameId} className={styles.formLabel}>
                Place name *
              </label>
              <input
                id={nameId}
                type="text"
                required
                autoFocus
                maxLength={200}
                placeholder="e.g. Hotel Check-in, Chulia Night Hawker, Uncle Lim Cafe"
                className={styles.formInput}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className={styles.formGridTwo}>
              <div className={styles.formField}>
                <label htmlFor={typeId} className={styles.formLabel}>
                  Category
                </label>
                <select
                  id={typeId}
                  className={styles.formInput}
                  value={placeType}
                  onChange={(e) => setPlaceType(e.target.value as Attraction['type'])}
                >
                  {PLACE_TYPES.map((typeKey) => (
                    <option key={typeKey} value={typeKey}>
                      {ATTRACTION_TYPE_LABELS[typeKey]}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.formField}>
                <label htmlFor={durationId} className={styles.formLabel}>
                  Stay duration (minutes)
                </label>
                <div className={styles.durationInputGroup}>
                  <input
                    id={durationId}
                    type="number"
                    min={15}
                    max={720}
                    step={15}
                    className={styles.formInput}
                    value={durationMin}
                    onChange={(e) => setDurationMin(Number(e.target.value))}
                  />
                  <div className={styles.presetChipRow}>
                    {DURATION_PRESETS_MIN.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={
                          durationMin === preset
                            ? `${styles.microChip} ${styles.microChipActive}`
                            : styles.microChip
                        }
                        onClick={() => setDurationMin(preset)}
                      >
                        {preset}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className={styles.formField}>
              <label htmlFor={notesId} className={styles.formLabel}>
                Note or reminder (optional)
              </label>
              <input
                id={notesId}
                type="text"
                maxLength={500}
                placeholder="e.g. Room ready after 15:00 · Cash only · Booking ref #A12"
                className={styles.formInput}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className={styles.optionalBox}>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  checked={hasHours}
                  onChange={(e) => setHasHours(e.target.checked)}
                />
                <span>Specify known daily opening hours</span>
              </label>
              {hasHours && (
                <div className={styles.formGridTwo}>
                  <TimeInput label="Opens" value={openTime} onChange={setOpenTime} />
                  <TimeInput label="Closes" value={closeTime} onChange={setCloseTime} />
                </div>
              )}
            </div>

            <div className={styles.optionalBox}>
              <div className={styles.coordHeader}>
                <span className={styles.formLabel}>
                  <MapPin size={14} strokeWidth={1.75} aria-hidden="true" /> Coordinates (optional — for route travel times)
                </span>
                <div className={styles.coordHeaderActions}>
                  <Button
                    type="button"
                    variant="tonal"
                    size="small"
                    icon={Compass}
                    loading={isGeocoding}
                    onClick={() => void handleMatchCoordinates()}
                  >
                    Match coordinates
                  </Button>
                  {(latText || lngText) && (
                    <Button type="button" variant="text" size="small" onClick={clearCoordinates}>
                      Clear
                    </Button>
                  )}
                </div>
              </div>

              <div className={styles.formGridTwo}>
                <div className={styles.formField}>
                  <label htmlFor={latId} className={styles.formLabel}>
                    Latitude
                  </label>
                  <input
                    id={latId}
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 5.4141"
                    className={styles.formInput}
                    value={latText}
                    onChange={(e) => {
                      setLatText(e.target.value)
                      setCoordSource('User-entered coordinates')
                    }}
                  />
                </div>
                <div className={styles.formField}>
                  <label htmlFor={lngId} className={styles.formLabel}>
                    Longitude
                  </label>
                  <input
                    id={lngId}
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 100.3288"
                    className={styles.formInput}
                    value={lngText}
                    onChange={(e) => {
                      setLngText(e.target.value)
                      setCoordSource('User-entered coordinates')
                    }}
                  />
                </div>
              </div>

              {coordSource && coordRetrievedAt && (
                <SourceInfo source={`Coordinates: ${coordSource}`} retrievedAt={coordRetrievedAt} />
              )}
              <p className={styles.dialogHint}>
                {geocodeHint ??
                  'Leave blank if unknown — adjacent route travel times will honestly show as Unavailable instead of 0 min.'}
              </p>
            </div>

            {error && (
              <p role="alert" className={styles.errorAlert}>
                {error}
              </p>
            )}

            <div className={styles.dialogFooter}>
              <Button type="submit" variant="filled" icon={MapPinPlus} loading={isSaving}>
                {mode === 'edit'
                  ? 'Save changes'
                  : targetDayLabel
                    ? `Save & add to ${targetDayLabel}`
                    : 'Save & add to itinerary'}
              </Button>
              {mode === 'create' && (
                <Button
                  type="button"
                  variant="outlined"
                  disabled={isSaving}
                  onClick={() => void submitForm(false)}
                >
                  Save to library only
                </Button>
              )}
              {customPlaces.length > 0 && (
                <Button
                  type="button"
                  variant="text"
                  disabled={isSaving}
                  onClick={() => onSwitchMode('library', null)}
                >
                  View all custom places ({customPlaces.length})
                </Button>
              )}
              <Button type="button" variant="text" disabled={isSaving} onClick={onClose}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  )
}
