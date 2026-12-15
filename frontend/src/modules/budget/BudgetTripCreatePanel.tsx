import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { apiPost, type TripCreate, type TripRead } from '../../api/client'
import type { components } from '../../api/target-schema'
import { Button, Card, DateField, NumberField, TextField } from '../../components'
import styles from './BudgetPage.module.css'
import { calculateReturnDate } from './tripDates'

type BudgetPlanInput = components['schemas']['BudgetPlanInput']
type BudgetPlanRead = components['schemas']['BudgetPlanRead']

/** Create a My Trip from Module 2 through the shared trips API. */
export function BudgetTripCreatePanel({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [startDate, setStartDate] = useState('')
  const [duration, setDuration] = useState('')
  const [adults, setAdults] = useState('1')
  const [minors, setMinors] = useState('0')
  const [tripBudget, setTripBudget] = useState('')
  const [currency, setCurrency] = useState('MYR')
  const [budgetMode, setBudgetMode] = useState<'total' | 'per_person'>('total')
  const [categoryBudgets, setCategoryBudgets] = useState({ travel: '', accommodation: '', other: '' })
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [createdTrip, setCreatedTrip] = useState<TripRead>()

  const returnDate = calculateReturnDate(startDate, Number(duration))

  function updateCategory(category: keyof typeof categoryBudgets, value: string) {
    setCategoryBudgets((current) => ({ ...current, [category]: value }))
  }

  function calculatedCategoryValue(value: string): string {
    const entered = Number(value)
    const adultCount = Number(adults)
    if (value === '' || !Number.isFinite(entered) || !Number.isInteger(adultCount) || adultCount < 1) return '—'
    const converted = budgetMode === 'total' ? entered / adultCount : entered * adultCount
    return String(Math.round((converted + Number.EPSILON) * 100) / 100)
  }

  async function createTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const adultCount = Number(adults)
    const minorCount = Number(minors)
    const overallBudget = Number(tripBudget)
    const categoriesValid = Object.values(categoryBudgets).every((value) =>
      value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0,
    )
    if (!origin.trim() || !destination.trim() || !startDate || !returnDate
      || !Number.isInteger(adultCount) || adultCount < 1
      || !Number.isInteger(minorCount) || minorCount < 0
      || !Number.isFinite(overallBudget) || overallBudget < 0
      || !/^[A-Z]{3}$/.test(currency) || !categoriesValid) {
      setError('Complete the trip details, traveller counts, overall budget, and three category budgets.')
      return
    }

    const tripInput: TripCreate = {
      origin: origin.trim(),
      destination: destination.trim(),
      start_date: startDate,
      end_date: returnDate,
      travellers: adultCount + minorCount,
      budget: overallBudget,
      currency,
      interests: [],
      request_text: null,
    }
    const categoryInput = (value: string) => budgetMode === 'total'
      ? { total_budget: Number(value), per_person_budget: null }
      : { total_budget: null, per_person_budget: Number(value) }
    const planInput: BudgetPlanInput = {
      adults: adultCount,
      minors: minorCount,
      travel: categoryInput(categoryBudgets.travel),
      accommodation: categoryInput(categoryBudgets.accommodation),
      other: categoryInput(categoryBudgets.other),
    }

    setIsSaving(true)
    setError('')
    try {
      const trip = await apiPost<TripRead, TripCreate>('/api/trips', tripInput)
      setCreatedTrip(trip)
      await apiPost<BudgetPlanRead, BudgetPlanInput>(`/api/budget/v1/${trip.id}/plan`, planInput)
      navigate(`/trips/${trip.id}/budget`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not finish creating the trip.')
    } finally {
      setIsSaving(false)
    }
  }

  return <Card>
    <div className={styles.formHeading}>
      <h3 className="text-headline">Create My Trip</h3>
      <p className="text-subheadline text-secondary">The return date is calculated from the departure date and inclusive trip duration.</p>
    </div>
    <form onSubmit={createTrip}>
      <div className={styles.formGrid}>
        <TextField label="Origin" value={origin} onChange={setOrigin} />
        <TextField label="Destination" value={destination} onChange={setDestination} />
        <DateField label="Departure date" value={startDate} onChange={setStartDate} />
        <NumberField label="Trip duration (days)" value={duration} onChange={setDuration} min="1" />
        <NumberField label="Adults" value={adults} onChange={setAdults} min="1" />
        <NumberField label="Minors" value={minors} onChange={setMinors} min="0" />
        <NumberField label="Overall trip budget" value={tripBudget} onChange={setTripBudget} allowDecimals min="0" />
        <TextField label="Currency (3-letter code)" value={currency} onChange={(value) => setCurrency(value.toUpperCase())} maxLength={3} />
        <label className={styles.selectField}>
          <span>Category budget entry method</span>
          <select aria-label="Category budget entry method" value={budgetMode} onChange={(event) => setBudgetMode(event.target.value as 'total' | 'per_person')}>
            <option value="total">Total budget</option>
            <option value="per_person">Per-person budget</option>
          </select>
        </label>
        {(['travel', 'accommodation', 'other'] as const).map((category) => (
          <div key={category}>
            <NumberField
              label={`${category === 'travel' ? 'Travel' : category === 'accommodation' ? 'Accommodation' : 'Other'} ${budgetMode === 'total' ? 'total' : 'per person'} (${currency})`}
              value={categoryBudgets[category]}
              onChange={(value) => updateCategory(category, value)}
              allowDecimals
              min="0"
            />
            <p className="text-footnote text-secondary">
              {budgetMode === 'total' ? 'Per adult' : 'Total, including minors'}: {calculatedCategoryValue(categoryBudgets[category])} {currency}
            </p>
          </div>
        ))}
      </div>
      <p className="text-footnote text-secondary">Calculated return date: <output>{returnDate || '—'}</output></p>
      <p className="text-footnote text-secondary">Travel goals use the shared Module 1 integration; this form does not duplicate goal capture.</p>
      <div className={styles.formAction}>
        <Button type="submit" variant="primary" loading={isSaving} disabled={createdTrip !== undefined}>Create trip</Button>
        <Button type="button" variant="secondary" onClick={onClose} disabled={isSaving}>Cancel</Button>
        {createdTrip && <Button type="button" variant="secondary" onClick={() => navigate(`/trips/${createdTrip.id}/budget`)}>Open created trip</Button>}
        {error && <p className="text-footnote" role="alert">{error}</p>}
      </div>
    </form>
  </Card>
}
