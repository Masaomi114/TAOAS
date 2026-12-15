import { useState, type FormEvent } from 'react'
import { CircleAlert } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { ApiError, FORM_ERROR_KEY, apiPost, type FieldErrors, type TripCreate, type TripRead } from '../api/client'
import {
  Button,
  DateField,
  GroupedList,
  LargeTitleHeader,
  NumberField,
  TextArea,
  TextField,
} from '../components'
import { tripCreateReturn } from './tripCreateOrigin'
import styles from './TripCreatePage.module.css'

/** The form values, all kept as text exactly as the user typed them. */
interface TripFormValues {
  origin: string
  destination: string
  start_date: string
  end_date: string
  travellers: string
  budget: string
  currency: string
  interests: string
  request_text: string
}

const EMPTY_FORM: TripFormValues = {
  origin: '',
  destination: '',
  start_date: '',
  end_date: '',
  travellers: '1',
  budget: '',
  currency: 'MYR',
  interests: '',
  request_text: '',
}

const REQUIRED_FIELDS: (keyof TripFormValues)[] = ['origin', 'destination', 'start_date', 'end_date', 'budget']

const END_DATE_MESSAGE = 'The end date must be on or after the start date.'

/**
 * Check the form before sending: required fields, the end date not before
 * the start date, and the number rules. The backend only reports the date
 * rule when every field is valid, so checking here lets all errors show
 * together. The backend still checks everything and may return 422.
 */
function findClientErrors(values: TripFormValues): FieldErrors {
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
function toTripCreate(values: TripFormValues): TripCreate {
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

/** /trips/new — the form to create a trip. */
export function TripCreatePage() {
  const navigate = useNavigate()
  const location = useLocation()
  // Back and Cancel return to the assistant or to My trips, whichever opened this form.
  const returnTo = tripCreateReturn(location.state)
  const [values, setValues] = useState<TripFormValues>(EMPTY_FORM)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  /** Update one field and clear its error. */
  function setField(field: keyof TripFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => ({ ...current, [field]: [] }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)

    const clientErrors = findClientErrors(values)
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors)
      setFormError('Please fix the highlighted fields.')
      return
    }

    setIsSaving(true)
    try {
      const trip = await apiPost<TripRead, TripCreate>('/api/trips', toTripCreate(values))
      navigate(`/trips/${trip.id}`)
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'validation') {
        const placed = placeFormErrors(error.fieldErrors)
        setFieldErrors(placed)
        setFormError(placed[FORM_ERROR_KEY]?.join(' ') ?? 'Please fix the highlighted fields.')
      } else {
        setFormError(error instanceof Error ? error.message : 'Could not create the trip.')
      }
      setIsSaving(false)
    }
  }

  return (
    <div className={styles.page}>
      <LargeTitleHeader title="New Trip" back={returnTo} />

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {formError && (
          <div className={styles.formError} role="alert">
            <CircleAlert size={18} strokeWidth={1.75} aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}

        <GroupedList as="div" header="Route">
          <TextField
            label="From"
            value={values.origin}
            onChange={(value) => setField('origin', value)}
            error={fieldErrors.origin}
            autoComplete="off"
          />
          <TextField
            label="To"
            value={values.destination}
            onChange={(value) => setField('destination', value)}
            error={fieldErrors.destination}
            autoComplete="off"
          />
        </GroupedList>

        <GroupedList as="div" header="Dates">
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
        </GroupedList>

        <GroupedList as="div" header="Travellers and budget">
          <NumberField
            label="Travellers"
            value={values.travellers}
            min={1}
            onChange={(value) => setField('travellers', value)}
            error={fieldErrors.travellers}
          />
          <NumberField
            label="Budget"
            value={values.budget}
            min={0}
            allowDecimals
            onChange={(value) => setField('budget', value)}
            error={fieldErrors.budget}
            hint="The total for the whole trip and all travellers."
          />
          <TextField
            label="Currency"
            value={values.currency}
            maxLength={3}
            onChange={(value) => setField('currency', value)}
            error={fieldErrors.currency}
            hint="Three-letter code, e.g. MYR."
            autoComplete="off"
          />
        </GroupedList>

        <GroupedList as="div" header="Preferences">
          <TextField
            label="Interests"
            value={values.interests}
            onChange={(value) => setField('interests', value)}
            error={fieldErrors.interests}
            hint="Separate with commas, e.g. nature, local markets."
            autoComplete="off"
          />
          <TextArea
            label="Request"
            value={values.request_text}
            onChange={(value) => setField('request_text', value)}
            error={fieldErrors.request_text}
            hint="Optional. Describe the trip in your own words."
          />
        </GroupedList>

        <div className={styles.actions}>
          <Button variant="plain" onClick={() => navigate(returnTo.to)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isSaving}>
            Create Trip
          </Button>
        </div>
      </form>
    </div>
  )
}
