import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, CircleAlert, MapPin } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { ApiError, FORM_ERROR_KEY, apiPatch, apiPost, type FieldErrors, type TripCreate, type TripRead, type TripUpdate } from '../api/client'
import {
  Button,
  DateField,
  DestinationPicker,
  LargeTitleHeader,
  NumberField,
  TextArea,
  TextField,
} from '../components'
import { countTripDays, formatDateRange, pluralize } from '../lib/format'
import { resolveDestination } from '../lib/malaysiaDestinations'
import { DEFAULT_DRAFT_VALUES, DRAFT_FIELDS, type DraftField, type DraftValues } from '../lib/tripDraft'
import { tripInfoToDraftValues } from '../lib/tripInfoDraft'
import {
  newTripState,
  tripCreateDraftId,
  tripCreateFrom,
  tripCreatePrefill,
  tripCreateReturn,
  tripCreatedState,
} from './tripCreateOrigin'
import { DraftSuggestions } from './DraftSuggestions'
import { useTripDraft } from './tripDraftContext'
import styles from './TripCreatePage.module.css'

const REQUIRED_FIELDS: DraftField[] = ['origin', 'destination', 'start_date', 'end_date', 'budget']

const END_DATE_MESSAGE = 'The end date must be on or after the start date.'

/**
 * Check the form before sending: required fields, the end date not before
 * the start date, and the number rules. The backend only reports the date
 * rule when every field is valid, so checking here lets all errors show
 * together. The backend still checks everything and may return 422.
 */
function findClientErrors(values: DraftValues): FieldErrors {
  const errors: FieldErrors = {}
  for (const field of REQUIRED_FIELDS) {
    if (values[field].trim() === '') {
      errors[field] = ['This field is required.']
    }
  }
  // "YYYY-MM-DD" strings sort in date order, so a text comparison is enough.
  if (values.start_date !== '' && values.end_date !== '' && values.end_date < values.start_date) {
    errors.end_date = [END_DATE_MESSAGE]
  }
  // The same number rules as the backend, so they show together with the date error.
  const travellers = Number(values.travellers)
  if (values.travellers.trim() !== '' && (!Number.isInteger(travellers) || travellers < 1)) {
    errors.travellers = ['Enter a whole number of at least 1.']
  }
  const budget = Number(values.budget)
  if (values.budget.trim() !== '' && (!Number.isFinite(budget) || budget < 0)) {
    errors.budget = ['Enter an amount of 0 or more.']
  }
  return errors
}

/** Turn the text values into the TripCreate body the backend expects. */
function toTripCreate(values: DraftValues): TripCreate {
  return {
    origin: values.origin.trim(),
    destination: values.destination.trim(),
    start_date: values.start_date,
    end_date: values.end_date,
    travellers: Number(values.travellers || '1'),
    budget: Number(values.budget),
    currency: values.currency.trim().toUpperCase() || 'MYR',
    // "nature, local markets" → ["nature", "local markets"]
    interests: values.interests
      .split(',')
      .map((interest) => interest.trim())
      .filter((interest) => interest !== ''),
    request_text: values.request_text.trim() === '' ? null : values.request_text.trim(),
  }
}

/**
 * The backend reports "end_date must not be before start_date" for the whole
 * form. Show it under the end date, where the user can fix it.
 */
function placeFormErrors(fieldErrors: FieldErrors): FieldErrors {
  const formMessages = fieldErrors[FORM_ERROR_KEY] ?? []
  const dateMessages = formMessages.filter((message) => message.includes('end_date'))
  const otherMessages = formMessages.filter((message) => !message.includes('end_date'))
  const placed: FieldErrors = { ...fieldErrors }
  delete placed[FORM_ERROR_KEY]
  if (dateMessages.length > 0) {
    placed.end_date = [...(placed.end_date ?? []), END_DATE_MESSAGE]
  }
  if (otherMessages.length > 0) {
    placed[FORM_ERROR_KEY] = otherMessages
  }
  return placed
}

const DESTINATION_MESSAGE = 'Choose a destination from the Malaysian list.'

/**
 * /trips/new — check the trip details and create the trip (design trip p. 3,
 * desk p. 7). The only page that creates a trip.
 *
 * The values live in the shared trip draft (useTripDraft), so they survive a
 * trip back to the assistant; this page keeps no copy of its own. Opened from
 * My trips it starts a separate draft; opened from the assistant it reviews
 * that chat's draft. An older page's one-time `prefill` only fills empty
 * fields and is then removed from the history entry.
 *
 * "Create trip" sends one POST /api/trips; double clicks and repeated Enter
 * are ignored while it runs, and nothing is ever re-sent automatically. On
 * success the draft is consumed and the trip opens on its Destination section.
 */
export function TripCreatePage() {
  const navigate = useNavigate()
  const location = useLocation()
  const draft = useTripDraft()
  const from = tripCreateFrom(location.state)
  // Back and Cancel return to the assistant or to My trips, whichever opened this form.
  const returnTo = tripCreateReturn(location.state)
  const setUpRef = useRef(false)

  // Once per visit: pick the draft to review and take in an older hand-over.
  useEffect(() => {
    if (setUpRef.current) return
    setUpRef.current = true
    const requestedId = tripCreateDraftId(location.state)
    let draftId = requestedId && draft.activate(requestedId) ? requestedId : null
    if (draftId === null) {
      // "New Trip" on My trips is a new trip: never reuse a chat's draft silently.
      draftId = from === 'trips' ? draft.startDraft() : (draft.activeId ?? draft.startDraft())
    }
    const prefill = tripInfoToDraftValues(tripCreatePrefill(location.state))
    if (Object.keys(prefill).length > 0) {
      // Empty fields take the hand-over; so do the replaceable defaults
      // (1 traveller, MYR). Anything the user typed or cleared is kept.
      draft.fillEmpty(prefill)
      const meta = draft.getDraft(draftId)?.meta
      const overDefaults = Object.fromEntries(
        Object.entries(prefill).filter(
          ([field]) =>
            DEFAULT_DRAFT_VALUES[field as DraftField] !== '' &&
            (meta?.[field as DraftField].source ?? 'default') === 'default',
        ),
      )
      if (Object.keys(overDefaults).length > 0) {
        draft.mergeSuggestion(draftId, overDefaults, Number.MAX_SAFE_INTEGER)
      }
    }
    // Remember the draft in this history entry and drop the one-time prefill,
    // so Back / Forward return to the same draft without filling it again.
    if (draftId !== requestedId || tripCreatePrefill(location.state) !== undefined) {
      navigate(location.pathname, {
        replace: true,
        state: from ? newTripState(from, draftId) : { draftId },
      })
    }
  }, [draft, from, location.pathname, location.state, navigate])

  return <div className={styles.page}>
    <LargeTitleHeader title="Check your trip" subtitle="Nothing is saved until you create the trip." back={returnTo} />
    <TripForm mode="create" draft={draft} browse={from === 'trips'} onCancel={() => navigate(returnTo.to)}
      onSaved={(trip) => navigate(`/trips/${trip.id}/destination`, { replace: true, state: tripCreatedState() })} />
  </div>
}

function savedValues(trip: TripRead): DraftValues {
  return {
    origin: trip.origin, destination: trip.destination,
    start_date: trip.start_date, end_date: trip.end_date,
    travellers: String(trip.travellers), budget: String(trip.budget), currency: trip.currency,
    interests: trip.interests.join(', '), request_text: trip.request_text ?? '',
  }
}

type TripFormProps = {
  onSaved: (trip: TripRead) => void
  onCancel: () => void
} & (
  | { mode: 'create', draft: ReturnType<typeof useTripDraft>, browse: boolean }
  | { mode: 'edit', trip: TripRead, focusDestination?: boolean }
)

/** Saved trips use isolated values. Editing never consumes the assistant's draft. */
export function TripForm(props: TripFormProps) {
  const editing = props.mode === 'edit'
  const [initial] = useState(() => editing ? savedValues(props.trip) : DEFAULT_DRAFT_VALUES)
  const [edited, setEdited] = useState(initial)
  const values = editing ? edited : props.draft.fields
  const selected = editing ? resolveDestination(edited.destination) : props.draft.selectedDestination
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [changingDestination, setChangingDestination] = useState(() => editing && Boolean(props.focusDestination))
  const [preferencesOpen, setPreferencesOpen] = useState(() => values.interests !== '' || values.request_text !== '')
  const savingRef = useRef(false)
  const initialFocusDestinationRef = useRef(editing && (Boolean(props.focusDestination) || selected === null))
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    if (initialFocusDestinationRef.current) {
      queueMicrotask(() => {
        node?.querySelector<HTMLElement>('[role="combobox"]')?.focus()
      })
    }
    return () => node?.close()
  }, [])

  /** Update one field and clear its error. */
  function setField(field: DraftField, value: string) {
    if (editing) setFormError(null)
    if (editing) setEdited((current) => ({ ...current, [field]: value }))
    else props.draft.setManual(field, value)
    setFieldErrors((current) => ({ ...current, [field]: [] }))
  }

  function chooseDestination(name: string | null) {
    if (editing) setField('destination', name ?? '')
    else props.draft.selectDestination(name)
    setFieldErrors((current) => ({ ...current, destination: [] }))
    setChangingDestination(false)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (savingRef.current) return
    setFormError(null)

    const clientErrors = findClientErrors(values)
    if (selected === null) {
      clientErrors.destination = [DESTINATION_MESSAGE]
    }
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors)
      setFormError('Please fix the highlighted fields.')
      return
    }

    savingRef.current = true
    setIsSaving(true)
    const body = toTripCreate({
      ...values,
      destination: editing && values.destination === initial.destination
        ? values.destination
        : (selected ?? ''),
    })
    try {
      if (editing) {
        const changed = DRAFT_FIELDS.filter((field) => values[field] !== initial[field])
        if (!changed.length) return props.onCancel()
        const patch: TripUpdate = Object.fromEntries(changed.map((field) => [field, body[field]]))
        props.onSaved(await apiPatch<TripRead, TripUpdate>(`/api/trips/${props.trip.id}`, patch))
      } else {
        const draftId = props.draft.activeId
        const trip = await apiPost<TripRead, TripCreate>('/api/trips', body)
        if (draftId) props.draft.consume(draftId)
        props.onSaved(trip)
      }
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'validation') {
        const placed = placeFormErrors(error.fieldErrors)
        setFieldErrors(placed)
        setFormError(placed[FORM_ERROR_KEY]?.join(' ') ?? 'Please fix the highlighted fields.')
      } else if (error instanceof ApiError && error.kind === 'network') {
        // The trip may or may not exist now: say so, and never resend by ourselves.
        setFormError(editing
          ? 'Could not confirm the update. Check your connection and try again.'
          : 'We could not reach TAOAS, so we do not know whether the trip was created. Check My trips before trying again.',
        )
      } else {
        setFormError(error instanceof Error ? error.message : 'Could not save the trip.')
      }
      savingRef.current = false
      setIsSaving(false)
    }
  }

  const suggested = selected === null && values.destination !== '' ? resolveDestination(values.destination) : null
  const showPicker = selected === null || changingDestination
  const dayCount =
    values.start_date && values.end_date && values.end_date >= values.start_date
      ? countTripDays(values.start_date, values.end_date)
      : null

  const form = (
      <form className={editing ? styles.editForm : styles.layout} onSubmit={handleSubmit} noValidate>
        <div className={styles.form}>
          {formError && (
            <div className={styles.formError} role="alert">
              <CircleAlert size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {!editing && <DraftSuggestions />}

          <section className={styles.section} aria-labelledby="trip-where">
            <h2 id="trip-where" className="md-title-medium">
              Where
            </h2>
            <TextField
              label="From"
              value={values.origin}
              onChange={(value) => setField('origin', value)}
              error={fieldErrors.origin}
              hint="Any city or place you start from."
              autoComplete="off"
            />

            <div className={styles.destination}>
              <span className={styles.fieldLabel} id="trip-destination-label">
                To
              </span>
              {selected !== null && !changingDestination && (
                <div className={styles.chosen}>
                  <MapPin size={20} strokeWidth={1.75} aria-hidden="true" />
                  <span className={styles.chosenName} aria-labelledby="trip-destination-label">
                    {selected}
                  </span>
                  <Button variant="text" onClick={() => setChangingDestination(true)}>
                    Change destination
                  </Button>
                </div>
              )}
              {selected === null && values.destination !== '' && (
                <div className={styles.suggestion} role="note">
                  {suggested ? (
                    <>
                      <span>
                        Suggested destination: <strong>{suggested}</strong>
                      </span>
                      <Button variant="tonal" onClick={() => chooseDestination(suggested)}>
                        Use {suggested}
                      </Button>
                    </>
                  ) : (
                    <span>
                      “{values.destination}” is not in the Malaysian destination list. Destination analysis, cost
                      snapshots, and itinerary generation require a listed Malaysian destination (category budget plans,
                      expense ledger entries, and journal posts remain available). Choose one below.
                    </span>
                  )}
                </div>
              )}
              {showPicker && (
                <DestinationPicker
                  value={selected}
                  onSelect={chooseDestination}
                  onClear={() => chooseDestination(null)}
                  onCancel={() => setChangingDestination(false)}
                  view={!editing && props.browse && selected === null && values.destination === '' ? 'browse' : 'compact'}
                  label="Search a destination in Malaysia"
                />
              )}
              {fieldErrors.destination && fieldErrors.destination.length > 0 && (
                <p className={styles.fieldError} role="alert">
                  {fieldErrors.destination.join(' ')}
                </p>
              )}
            </div>
          </section>

          <section className={styles.section} aria-labelledby="trip-when">
            <h2 id="trip-when" className="md-title-medium">
              When
            </h2>
            <div className={styles.pair}>
              <DateField
                label="Start date"
                value={values.start_date}
                onChange={(value) => setField('start_date', value)}
                error={fieldErrors.start_date}
              />
              <DateField
                label="End date"
                value={values.end_date}
                min={values.start_date || undefined}
                onChange={(value) => setField('end_date', value)}
                error={fieldErrors.end_date}
              />
            </div>
          </section>

          <section className={styles.section} aria-labelledby="trip-who">
            <h2 id="trip-who" className="md-title-medium">
              Travellers and budget
            </h2>
            <div className={styles.triple}>
              <NumberField
                label="Travellers"
                value={values.travellers}
                min={1}
                onChange={(value) => setField('travellers', value)}
                error={fieldErrors.travellers}
              />
              <NumberField
                label="Budget limit"
                value={values.budget}
                min={0}
                allowDecimals
                onChange={(value) => setField('budget', value)}
                error={fieldErrors.budget}
                hint="Total for the whole trip and everyone."
              />
              <TextField
                label="Currency"
                value={values.currency}
                maxLength={3}
                onChange={(value) => setField('currency', value.toUpperCase())}
                error={fieldErrors.currency}
                hint="e.g. MYR"
                autoComplete="off"
              />
            </div>
          </section>

          <section className={styles.section}>
            <button
              type="button"
              className={styles.disclosure}
              aria-expanded={preferencesOpen}
              aria-controls="trip-preferences"
              onClick={() => setPreferencesOpen((open) => !open)}
            >
              <ChevronDown
                size={20}
                strokeWidth={1.75}
                aria-hidden="true"
                className={preferencesOpen ? styles.chevronOpen : undefined}
              />
              Preferences <span className={styles.optional}>Optional</span>
            </button>
            {preferencesOpen && (
              <div id="trip-preferences" className={styles.preferences}>
                <TextField
                  label="Interests"
                  value={values.interests}
                  onChange={(value) => setField('interests', value)}
                  error={fieldErrors.interests}
                  hint="Separate with commas, e.g. nature, local markets."
                  autoComplete="off"
                />
                <TextArea
                  label="Special requests"
                  value={values.request_text}
                  onChange={(value) => setField('request_text', value)}
                  error={fieldErrors.request_text}
                  hint="Describe the trip in your own words."
                />
              </div>
            )}
          </section>

          {editing && <p className="md-body-small">Changes may require a new budget estimate and itinerary.</p>}
          <div className={styles.actions}>
            <Button variant="text" disabled={isSaving} onClick={props.onCancel}>
              Cancel
            </Button>
            <Button type="submit" variant="filled" loading={isSaving} disabled={editing && changingDestination}>
              {editing ? 'Save changes' : 'Create trip'}
            </Button>
          </div>
        </div>

        {/* Read-only preview, derived from the same draft values. */}
        {!editing && <aside className={styles.preview} aria-label="Trip preview">
          <h2 className="md-title-medium">Trip preview</h2>
          <dl>
            <div>
              <dt>Route</dt>
              <dd>
                {values.origin || '—'} → {selected ?? '—'}
              </dd>
            </div>
            <div>
              <dt>Dates</dt>
              <dd>
                {values.start_date && values.end_date
                  ? `${formatDateRange(values.start_date, values.end_date)}${dayCount ? ` · ${pluralize(dayCount, 'day')}` : ''}`
                  : '—'}
              </dd>
            </div>
            <div>
              <dt>Travellers</dt>
              <dd>{values.travellers || '—'}</dd>
            </div>
            <div>
              <dt>Budget limit</dt>
              <dd>{values.budget === '' ? 'Not set' : `${values.currency || 'MYR'} ${values.budget}`}</dd>
            </div>
          </dl>
          <p className={styles.previewNote}>
            Transport and hotel prices come later, on the trip&apos;s Budget section.
          </p>
        </aside>}
      </form>
  )
  if (!editing) return form
  return <dialog ref={dialog} className={styles.editor} aria-labelledby="edit-trip-title"
    onCancel={(event) => { event.preventDefault(); if (!savingRef.current) props.onCancel() }}>
    <h2 id="edit-trip-title" className="md-headline-small">Edit trip</h2>
    {form}
  </dialog>
}
