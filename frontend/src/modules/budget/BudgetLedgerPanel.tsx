import { useEffect, useRef, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { apiDelete, apiGet, apiPatch, apiPost } from '../../api/client'
import type { components } from '../../api/target-schema'
import type { components as runtimeComponents } from '../../api/schema'
import { useApi } from '../../api/useApi'
import { Button, Money, OutlinedTextField, UnavailableValue } from '../../components'
import { BudgetDateField as DateField, BudgetNumberField as NumberField } from './BudgetFields'
import { useCurrentTrip } from '../../pages/tripContext'
import { budgetValueFor, toCents, type BudgetDraftValue, type BudgetMode } from './budgetAmounts'
import styles from './BudgetPage.module.css'

type Plan = components['schemas']['BudgetPlanRead']
type PlanInput = runtimeComponents['schemas']['BudgetPlanInput']
type Expense = components['schemas']['BudgetExpenseRead']
type ExpenseCreate = runtimeComponents['schemas']['BudgetExpenseCreate']
type ExpenseUpdate = runtimeComponents['schemas']['BudgetExpenseUpdate']
type Summary = components['schemas']['BudgetSummary']
type Category = 'travel' | 'accommodation' | 'other'
const categories: { key: Category; label: string }[] = [
  { key: 'travel', label: 'Travel' },
  { key: 'accommodation', label: 'Accommodation' },
  { key: 'other', label: 'Other' },
]

const MAX_DESCRIPTION_CODEPOINTS = 1000
const DESCRIPTION_TOO_LONG = 'Description must be 1000 characters or fewer.'

function codePointLength(value: string): number {
  return Array.from(value).length
}

function localToday(): string {
  const date = new Date()
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

function planDraft(plan: Plan | undefined): Record<Category, BudgetDraftValue> {
  const value = (key: Category): BudgetDraftValue => ({ mode: 'total', value: plan ? String(plan[key].total_budget) : '' })
  return { travel: value('travel'), accommodation: value('accommodation'), other: value('other') }
}

/** Category budgets and the currency-aware, editable trip ledger. */
export function BudgetLedgerPanel({ onBudgetPlanSaved }: { onBudgetPlanSaved?: () => void }) {
  const trip = useCurrentTrip()
  return <BudgetLedgerPanelContent key={`${trip.id}:${trip.currency}`} trip={trip} onBudgetPlanSaved={onBudgetPlanSaved} />
}

function BudgetLedgerPanelContent({
  trip,
  onBudgetPlanSaved,
}: {
  trip: ReturnType<typeof useCurrentTrip>
  onBudgetPlanSaved?: () => void
}) {
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const planQuery = useApi(`budget-plan-${trip.id}-${trip.currency}`, () => apiGet<Plan>(`/api/budget/v1/${trip.id}/plan`))
  const expensesQuery = useApi(`budget-expenses-${trip.id}-${trip.currency}`, () => apiGet<Expense[]>(`/api/budget/v1/${trip.id}/expenses`))
  const summaryQuery = useApi(`budget-summary-${trip.id}-${trip.currency}`, () => apiGet<Summary>(`/api/budget/v1/${trip.id}/summary`))
  const { reload: reloadExpenses } = expensesQuery
  const { reload: reloadSummary } = summaryQuery
  useEffect(() => {
    const refresh = () => { reloadExpenses(); reloadSummary() }
    window.addEventListener('budget-ledger-updated', refresh)
    return () => window.removeEventListener('budget-ledger-updated', refresh)
  }, [reloadExpenses, reloadSummary])

  const [savedPlan, setSavedPlan] = useState<Plan>()
  const plan = savedPlan ?? planQuery.data
  const sameCurrencyPlan = plan?.currency === trip.currency ? plan : undefined
  const [mode, setMode] = useState<BudgetMode>('total')
  const [draft, setDraft] = useState<Record<Category, BudgetDraftValue>>()
  const values = draft ?? planDraft(sameCurrencyPlan)
  const [adultDraft, setAdultDraft] = useState<string>()
  const [minorDraft, setMinorDraft] = useState<string>()
  const adults = adultDraft ?? String(plan?.adults ?? trip.travellers)
  const minors = minorDraft ?? String(plan?.minors ?? 0)
  const [planError, setPlanError] = useState('')
  const [planMessage, setPlanMessage] = useState('')
  const [replaceCurrency, setReplaceCurrency] = useState(false)
  const [savingPlan, setSavingPlan] = useState(false)
  const [kind, setKind] = useState<'income' | 'expense'>('expense')
  const [category, setCategory] = useState<Category>('other')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(localToday)
  const [description, setDescription] = useState('')
  const [descriptionInvalid, setDescriptionInvalid] = useState(false)
  const [traveller, setTraveller] = useState('')
  const [ledgerError, setLedgerError] = useState('')
  const [ledgerMessage, setLedgerMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<Expense>()
  const [editAmount, setEditAmount] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editDescriptionInvalid, setEditDescriptionInvalid] = useState(false)
  const [editTraveller, setEditTraveller] = useState('')
  const [deleting, setDeleting] = useState<number>()
  const focusTarget = useRef<string | null>(null)
  useEffect(() => {
    if (!focusTarget.current) return
    const target = document.getElementById(focusTarget.current)
    if (target) { target.focus(); focusTarget.current = null }
  }, [editing, expensesQuery.data])

  async function savePlan() {
    if (plan && plan.currency !== trip.currency && !replaceCurrency) {
      setPlanError(`Confirm replacement in ${trip.currency} before saving.`)
      return
    }
    const adultCount = Number(adults)
    const minorCount = Number(minors)
    if (!adults || !minors || !Number.isInteger(adultCount) || adultCount < 1 || !Number.isInteger(minorCount) || minorCount < 0) {
      setPlanError('Enter at least one adult and a valid number of minors.')
      return
    }
    if (categories.some(({ key }) => toCents(values[key].value) === null)) {
      setPlanError('Enter a non-negative amount for each category.')
      return
    }
    const input = (key: Category) => values[key].mode === 'total'
      ? { total_budget: Number(values[key].value) }
      : { per_person_budget: Number(values[key].value) }
    const body: PlanInput = { adults: adultCount, minors: minorCount, travel: input('travel'), accommodation: input('accommodation'), other: input('other'), expected_currency: trip.currency }
    setSavingPlan(true); setPlanError(''); setPlanMessage('')
    try {
      const saved = await apiPost<Plan, PlanInput>(`/api/budget/v1/${trip.id}/plan`, body)
      if (!mountedRef.current) return
      setSavedPlan(saved)
      setDraft(undefined); setAdultDraft(undefined); setMinorDraft(undefined); setMode('total')
      setReplaceCurrency(false)
      setPlanMessage('Category budgets saved.')
      reloadSummary()
      onBudgetPlanSaved?.()
    } catch (error) {
      if (!mountedRef.current) return
      setPlanError(error instanceof Error ? error.message : 'Could not save budgets.')
    }
    finally {
      if (mountedRef.current) setSavingPlan(false)
    }
  }

  async function addEntry() {
    const trimmedDescription = description.trim()
    if (toCents(amount) === null || !trimmedDescription || !date) {
      setLedgerError('Enter a valid amount, date and description.')
      return
    }
    if (codePointLength(trimmedDescription) > MAX_DESCRIPTION_CODEPOINTS) {
      setDescriptionInvalid(true)
      setLedgerError(DESCRIPTION_TOO_LONG)
      return
    }
    setBusy(true); setDescriptionInvalid(false); setLedgerError(''); setLedgerMessage('')
    const body: ExpenseCreate = { kind, category, amount: Number(amount), expense_date: date, description: trimmedDescription, traveller_name: traveller.trim() || null, expected_currency: trip.currency }
    try {
      await apiPost<Expense, ExpenseCreate>(`/api/budget/v1/${trip.id}/expenses`, body)
      if (!mountedRef.current) return
      setAmount(''); setDescription(''); setTraveller(''); setDate(localToday())
      setLedgerMessage('Entry added.'); reloadExpenses(); reloadSummary()
    } catch (error) {
      if (!mountedRef.current) return
      setLedgerError(error instanceof Error ? error.message : 'Could not add the entry.')
    }
    finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  function beginEdit(row: Expense) {
    setEditing(row); setDeleting(undefined); setEditAmount(String(row.amount))
    setEditDate(row.expense_date ?? ''); setEditDescription(row.description); setEditDescriptionInvalid(false); setEditTraveller(row.traveller_name ?? '')
    setLedgerError(''); setLedgerMessage('')
  }

  function finishEdit(id: number) {
    focusTarget.current = 'budget-edit-' + id
    setEditDescriptionInvalid(false)
    setEditing(undefined)
  }

  async function saveEdit() {
    const trimmedDescription = editDescription.trim()
    if (!editing || toCents(editAmount) === null || !trimmedDescription || !editDate) {
      setLedgerError('Enter a valid amount, date and description.')
      return
    }
    const descriptionChanged = editDescription !== editing.description
    if (descriptionChanged && codePointLength(trimmedDescription) > MAX_DESCRIPTION_CODEPOINTS) {
      setEditDescriptionInvalid(true)
      setLedgerError(DESCRIPTION_TOO_LONG)
      return
    }
    setBusy(true); setEditDescriptionInvalid(false); setLedgerError('')
    const body: ExpenseUpdate = {
      amount: Number(editAmount),
      expense_date: editDate,
      traveller_name: editTraveller.trim() || null,
      ...(descriptionChanged ? { description: trimmedDescription } : {}),
    }
    try {
      await apiPatch<Expense, ExpenseUpdate>(`/api/budget/v1/${trip.id}/expenses/${editing.expense_id}`, body)
      if (!mountedRef.current) return
      finishEdit(editing.expense_id); setLedgerMessage('Entry updated.'); reloadExpenses(); reloadSummary()
    } catch (error) {
      if (!mountedRef.current) return
      setLedgerError(error instanceof Error ? error.message : 'Could not update the entry.')
    }
    finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  async function removeEntry(id: number) {
    setBusy(true); setLedgerError('')
    try {
      await apiDelete(`/api/budget/v1/${trip.id}/expenses/${id}`)
      if (!mountedRef.current) return
      setDeleting(undefined); setLedgerMessage('Entry deleted.'); reloadExpenses(); reloadSummary()
    } catch (error) {
      if (!mountedRef.current) return
      setLedgerError(error instanceof Error ? error.message : 'Could not delete the entry.')
    }
    finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const summary = summaryQuery.data
  return <div className={styles.page}>
    <section className={styles.surface} aria-labelledby="trip-summary-heading">
      <h3 id="trip-summary-heading" className="md-title-medium">Trip summary</h3>
      <p className="md-body-medium">Totals in {trip.currency}. Other and unknown currencies are excluded.</p>
      {summaryQuery.isLoading && <p role="status">Loading summary…</p>}
      {summaryQuery.error && <p role="alert">Could not load summary. <Button variant="text" onClick={reloadSummary}>Retry summary</Button></p>}
      {summary && <div className={styles.summaryGrid}>
        <div><span>Income</span><strong><Money amount={summary.total_income} currency={summary.currency} /></strong></div>
        <div><span>Expenses</span><strong><Money amount={summary.total_expenses} currency={summary.currency} /></strong></div>
        <div><span>Trip budget</span><strong><Money amount={trip.budget} currency={trip.currency} /></strong></div>
        <p className="md-body-medium">{trip.budget > 0 ? Math.round(summary.total_expenses / trip.budget * 100) + '% of trip budget used' : 'Trip budget is zero; percentage unavailable.'}</p>
        {Boolean(summary.excluded_entry_count) && <p>{summary.excluded_entry_count} entries excluded from this currency total.</p>}
      </div>}
    </section>
    <section className={styles.surface} aria-labelledby="category-heading">
      <h3 id="category-heading" className="md-title-medium">Category budgets</h3>
      <p className="md-body-medium">Independent budgets. Only adults participate in per-person calculations.</p>
      {planQuery.isLoading && <p role="status">Loading budgets…</p>}
      {planQuery.error && planQuery.error.kind !== 'not_found' && <p role="alert">Could not load budgets. <Button variant="text" onClick={planQuery.reload}>Retry budgets</Button></p>}
      {!plan && !planQuery.isLoading && (!planQuery.error || planQuery.error.kind === 'not_found') && <p>No category budgets configured.</p>}
      {plan && plan.currency !== trip.currency && <p className={styles.notice} role="status">Saved budgets use {plan.currency ?? 'an unknown currency'}. Saving will replace them with {trip.currency} budgets.</p>}
      {plan && plan.currency !== trip.currency && <label className={styles.confirmCurrency}>
        <input type="checkbox" checked={replaceCurrency} onChange={(event) => setReplaceCurrency(event.target.checked)} />
        Confirm replacement in {trip.currency}
      </label>}
      <div className={styles.formGrid}>
        <NumberField label="Adults" value={adults} onChange={setAdultDraft} min="1" />
        <NumberField label="Minors" value={minors} onChange={setMinorDraft} min="0" />
        <label className={styles.selectField}>Budget entry method
          <select value={mode} onChange={(event) => setMode(event.target.value as BudgetMode)}>
            <option value="total">Total budget</option><option value="per_person">Per-person budget</option>
          </select>
        </label>
      </div>
      <div className={styles.formGrid}>
        {categories.map(({ key, label }) => <div key={key} className={styles.categoryField}>
          <NumberField label={label + (mode === 'total' ? ' total' : ' per person')}
            value={budgetValueFor(values[key], mode, Number(adults))}
            onChange={(value) => setDraft({ ...values, [key]: { value, mode } })} allowDecimals min="0"
            error={planError && toCents(values[key].value) === null ? 'Enter a non-negative amount.' : undefined} />
          <p className="md-body-small">{mode === 'total' ? 'Per adult' : 'Total'}: {budgetValueFor(values[key], mode === 'total' ? 'per_person' : 'total', Number(adults)) || 'Unavailable'} {trip.currency}</p>
          {summary && <p className="md-body-small">Used: <Money amount={summary[key + '_expenses' as 'travel_expenses' | 'accommodation_expenses' | 'other_expenses']} currency={summary.currency} /> · Remaining: <UnavailableValue
            value={summary[key + '_remaining' as 'travel_remaining' | 'accommodation_remaining' | 'other_remaining'].amount}
            status={summary[key + '_remaining' as 'travel_remaining' | 'accommodation_remaining' | 'other_remaining'].amount_status}
            format={(value) => <Money amount={value} currency={summary.currency} />} reason="No budget in the current currency" /></p>}
        </div>)}
      </div>
      <div className={styles.formAction}><Button variant="filled" onClick={savePlan} loading={savingPlan}
        disabled={planQuery.isLoading || Boolean(planQuery.error && planQuery.error.kind !== 'not_found') ||
          Boolean(plan && plan.currency !== trip.currency && !replaceCurrency)}>Save budgets</Button></div>
      {planError && <p className={styles.error} role="alert">{planError}</p>}
      {planMessage && <p role="status">{planMessage}</p>}
    </section>
    <section className={styles.surface} aria-labelledby="add-entry-heading">
      <h3 id="add-entry-heading" className="md-title-medium">Add income or expense</h3>
      <div className={styles.formGrid}>
        <label className={styles.selectField}>Entry type<select value={kind} onChange={(event) => setKind(event.target.value as 'income' | 'expense')}><option value="expense">Expense</option><option value="income">Income</option></select></label>
        <label className={styles.selectField}>Category<select value={category} onChange={(event) => setCategory(event.target.value as Category)}>{categories.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}</select></label>
        <NumberField label={'Amount (' + trip.currency + ')'} value={amount} onChange={setAmount} allowDecimals min="0" />
        <DateField label="Record date" value={date} onChange={setDate} />
        <OutlinedTextField type="text" autoComplete="off" label="Description" value={description} invalid={descriptionInvalid}
          onChange={(value) => { setDescription(value); if (descriptionInvalid) { setDescriptionInvalid(false); setLedgerError('') } }} />
        <OutlinedTextField type="text" autoComplete="off" label="Traveller (optional)" value={traveller} onChange={setTraveller} />
      </div>
      <div className={styles.formAction}><Button variant="filled" icon={Plus} loading={busy} onClick={addEntry}>Add entry</Button></div>
    </section>
    <section className={styles.surface} aria-labelledby="ledger-heading">
      <h3 id="ledger-heading" className="md-title-medium">Expense ledger</h3>
      {expensesQuery.isLoading && <p role="status">Loading entries…</p>}
      {expensesQuery.error && <p role="alert">Could not load entries. <Button variant="text" onClick={reloadExpenses}>Retry entries</Button></p>}
      {expensesQuery.data?.length === 0 && <p>No income or expenses yet. Add an entry above.</p>}
      {expensesQuery.data?.map((row) => <article className={styles.ledgerRow} key={row.expense_id}>
        {editing?.expense_id === row.expense_id ? <div className={styles.editForm}>
          <NumberField label={'Amount (' + (row.currency ?? 'unknown currency') + ')'} value={editAmount} onChange={setEditAmount} allowDecimals min="0" />
          <DateField label="Record date" value={editDate} onChange={setEditDate} />
          <OutlinedTextField type="text" autoComplete="off" label="Description" value={editDescription} invalid={editDescriptionInvalid}
            onChange={(value) => { setEditDescription(value); if (editDescriptionInvalid) { setEditDescriptionInvalid(false); setLedgerError('') } }} />
          <OutlinedTextField type="text" autoComplete="off" label="Traveller" value={editTraveller} onChange={setEditTraveller} />
          <div className={styles.formAction}><Button variant="filled" loading={busy} onClick={saveEdit}>Save edit</Button><Button variant="text" onClick={() => finishEdit(row.expense_id)}>Cancel</Button></div>
        </div> : <>
          <div className={styles.rowText}><strong>{row.description}</strong><p className="md-body-small">{row.expense_date ?? 'Date unavailable'} · {row.kind} · {row.category}{row.traveller_name ? ' · ' + row.traveller_name : ''}</p></div>
          <div className={styles.rowAmount}>{row.currency ? <Money amount={row.amount} currency={row.currency} /> : <><span>{row.amount}</span> <UnavailableValue value={null} status="unavailable" reason="Currency was not recorded" /></>}</div>
          <div className={styles.rowActions}><Button id={'budget-edit-' + row.expense_id} aria-label={'Edit ' + row.description}
            variant="text" icon={Pencil} onClick={() => beginEdit(row)}>Edit</Button>
            <Button aria-label={'Delete ' + row.description} variant="text" icon={Trash2} onClick={() => { setDeleting(row.expense_id); setEditing(undefined) }}>Delete</Button></div>
          {deleting === row.expense_id && <div className={styles.formAction}><span>Delete this entry?</span><Button variant="filled" loading={busy} onClick={() => void removeEntry(row.expense_id)}>Confirm delete</Button><Button variant="text" onClick={() => setDeleting(undefined)}>Cancel</Button></div>}
        </>}
      </article>)}
    </section>
    {ledgerError && <p className={styles.error} role="alert">{ledgerError}</p>}
    {ledgerMessage && <p role="status">{ledgerMessage}</p>}
  </div>
}
