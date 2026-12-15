import { useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { apiDelete, apiGet, apiPatch, apiPost } from '../../api/client'
import type { components } from '../../api/target-schema'
import { useApi } from '../../api/useApi'
import { Button, Card, DateField, GroupedList, GroupedListRow, Money, NumberField, TextField, UnavailableValue } from '../../components'
import { useCurrentTrip } from '../../pages/tripContext'
import styles from './BudgetPage.module.css'

type BudgetPlan = components['schemas']['BudgetPlanRead']
type BudgetPlanInput = components['schemas']['BudgetPlanInput']
type CategoryInput = components['schemas']['BudgetCategoryInput']
type Expense = components['schemas']['BudgetExpenseRead']
type ExpenseCreate = components['schemas']['BudgetExpenseCreate']
type ExpenseUpdate = components['schemas']['BudgetExpenseUpdate']
type Summary = components['schemas']['BudgetSummary']
type CategoryName = 'travel' | 'accommodation' | 'other'
type BudgetValues = Record<CategoryName, string>

const categories: { key: CategoryName; label: string }[] = [
  { key: 'travel', label: 'Travel' },
  { key: 'accommodation', label: 'Accommodation' },
  { key: 'other', label: 'Other' },
]

function rounded(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function localToday(): string {
  const today = new Date()
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
}

/** Category budget setup and editable income/expense ledger for one trip. */
export function BudgetLedgerPanel({ onBudgetPlanSaved }: { onBudgetPlanSaved?: () => void }) {
  const trip = useCurrentTrip()
  const planQuery = useApi(`budget-plan-${trip.id}`, () => apiGet<BudgetPlan>(`/api/budget/v1/${trip.id}/plan`))
  const expensesQuery = useApi(`budget-expenses-${trip.id}`, () => apiGet<Expense[]>(`/api/budget/v1/${trip.id}/expenses`))
  const summaryQuery = useApi(`budget-summary-${trip.id}`, () => apiGet<Summary>(`/api/budget/v1/${trip.id}/summary`))
  const reloadExpenses = expensesQuery.reload
  const reloadSummary = summaryQuery.reload

  useEffect(() => {
    const refreshLedger = () => {
      reloadExpenses()
      reloadSummary()
    }
    window.addEventListener('budget-ledger-updated', refreshLedger)
    return () => window.removeEventListener('budget-ledger-updated', refreshLedger)
  }, [reloadExpenses, reloadSummary])

  const [savedPlan, setSavedPlan] = useState<BudgetPlan>()
  const [adultsDraft, setAdultsDraft] = useState<string>()
  const [minorsDraft, setMinorsDraft] = useState<string>()
  const [budgetMode, setBudgetMode] = useState<'total' | 'per_person'>('total')
  const [budgetDraft, setBudgetDraft] = useState<BudgetValues>()
  const [budgetError, setBudgetError] = useState('')
  const [savingPlan, setSavingPlan] = useState(false)

  const [kind, setKind] = useState<'income' | 'expense'>('expense')
  const [category, setCategory] = useState<CategoryName>('other')
  const [amount, setAmount] = useState('')
  const [expenseDate, setExpenseDate] = useState(localToday)
  const [description, setDescription] = useState('')
  const [traveller, setTraveller] = useState('')
  const [ledgerError, setLedgerError] = useState('')
  const [savingExpense, setSavingExpense] = useState(false)
  const [editing, setEditing] = useState<Expense>()
  const [editAmount, setEditAmount] = useState('')
  const [editExpenseDate, setEditExpenseDate] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editTraveller, setEditTraveller] = useState('')

  const plan = savedPlan ?? planQuery.data
  const adults = adultsDraft ?? String(plan?.adults ?? trip.travellers)
  const minors = minorsDraft ?? String(plan?.minors ?? 0)
  const budgets = budgetDraft ?? {
    travel: plan ? String(plan.travel.total_budget) : '',
    accommodation: plan ? String(plan.accommodation.total_budget) : '',
    other: plan ? String(plan.other.total_budget) : '',
  }

  function categoryInput(value: string): CategoryInput {
    const numeric = value === '' ? null : Number(value)
    return budgetMode === 'total'
      ? { total_budget: numeric, per_person_budget: null }
      : { total_budget: null, per_person_budget: numeric }
  }

  function changeBudgetMode(nextMode: 'total' | 'per_person') {
    if (nextMode === budgetMode) return
    const adultCount = Number(adults)
    if (adultCount >= 1) {
      setBudgetDraft((current) => {
        const converted: BudgetValues = { ...(current ?? budgets) }
        for (const { key } of categories) {
          if (converted[key] === '') continue
          const numeric = Number(converted[key])
          converted[key] = String(rounded(budgetMode === 'total' ? numeric / adultCount : numeric * adultCount))
        }
        return converted
      })
    }
    setBudgetMode(nextMode)
  }

  function calculatedValue(value: string): string {
    const numeric = Number(value)
    const adultCount = Number(adults)
    if (value === '' || !Number.isFinite(numeric) || adultCount < 1) return '—'
    return String(rounded(budgetMode === 'total' ? numeric / adultCount : numeric * adultCount))
  }

  async function savePlan() {
    const adultCount = Number(adults)
    const minorCount = Number(minors)
    if (!Number.isInteger(adultCount) || adultCount < 1 || !Number.isInteger(minorCount) || minorCount < 0) {
      setBudgetError('Enter at least one adult and a valid number of minors.')
      return
    }
    if (categories.some(({ key }) => budgets[key] === '' || !Number.isFinite(Number(budgets[key])) || Number(budgets[key]) < 0)) {
      setBudgetError('Enter a non-negative value for each category.')
      return
    }
    setSavingPlan(true)
    setBudgetError('')
    const body: BudgetPlanInput = {
      adults: adultCount,
      minors: minorCount,
      travel: categoryInput(budgets.travel),
      accommodation: categoryInput(budgets.accommodation),
      other: categoryInput(budgets.other),
    }
    try {
      const result = await apiPost<BudgetPlan, BudgetPlanInput>(`/api/budget/v1/${trip.id}/plan`, body)
      setSavedPlan(result)
      setBudgetMode('total')
      setAdultsDraft(undefined)
      setMinorsDraft(undefined)
      setBudgetDraft(undefined)
      onBudgetPlanSaved?.()
    } catch (caught) {
      setBudgetError(caught instanceof Error ? caught.message : 'Could not save the budgets.')
    } finally {
      setSavingPlan(false)
    }
  }

  async function addExpense() {
    if (amount === '' || !Number.isFinite(Number(amount)) || Number(amount) < 0 || !description.trim()) {
      setLedgerError('Enter a valid amount and description.')
      return
    }
    setSavingExpense(true)
    setLedgerError('')
    const body: ExpenseCreate = {
      kind,
      category,
      amount: Number(amount),
      expense_date: expenseDate,
      description: description.trim(),
      traveller_name: traveller.trim() || null,
    }
    try {
      await apiPost<Expense, ExpenseCreate>(`/api/budget/v1/${trip.id}/expenses`, body)
      setAmount('')
      setExpenseDate(localToday())
      setDescription('')
      setTraveller('')
      expensesQuery.reload()
      summaryQuery.reload()
    } catch (caught) {
      setLedgerError(caught instanceof Error ? caught.message : 'Could not add this ledger entry.')
    } finally {
      setSavingExpense(false)
    }
  }

  function beginEdit(row: Expense) {
    setEditing(row)
    setEditAmount(String(row.amount))
    setEditExpenseDate(row.expense_date ?? localToday())
    setEditDescription(row.description)
    setEditTraveller(row.traveller_name ?? '')
  }

  async function saveEdit() {
    if (!editing || editAmount === '' || !Number.isFinite(Number(editAmount)) || Number(editAmount) < 0 || !editDescription.trim()) {
      setLedgerError('Enter a valid amount and description.')
      return
    }
    const body: Partial<ExpenseUpdate> = {
      amount: Number(editAmount),
      expense_date: editExpenseDate,
      description: editDescription.trim(),
      traveller_name: editTraveller.trim() || null,
    }
    try {
      await apiPatch<Expense, Partial<ExpenseUpdate>>(
        `/api/budget/v1/${trip.id}/expenses/${editing.expense_id}`,
        body,
      )
      setEditing(undefined)
      setLedgerError('')
      expensesQuery.reload()
      summaryQuery.reload()
    } catch (caught) {
      setLedgerError(caught instanceof Error ? caught.message : 'Could not update this ledger entry.')
    }
  }

  async function removeExpense(row: Expense) {
    try {
      await apiDelete(`/api/budget/v1/${trip.id}/expenses/${row.expense_id}`)
      setLedgerError('')
      expensesQuery.reload()
      summaryQuery.reload()
    } catch (caught) {
      setLedgerError(caught instanceof Error ? caught.message : 'Could not delete this ledger entry.')
    }
  }

  const currency = trip.currency

  return (
    <div className={styles.page}>
      <GroupedList header="Category budgets" as="div" footer="Per-person amounts are calculated using adults only. Minors are covered by the adults' budgets.">
        <div className={styles.planForm}>
          <div className={styles.formGrid}>
            <NumberField label="Adults" value={adults} onChange={setAdultsDraft} min="1" />
            <NumberField label="Minors" value={minors} onChange={setMinorsDraft} min="0" />
          </div>
          <div className={styles.selectField}>
            <span>Budget entry method</span>
            <select value={budgetMode} onChange={(event) => changeBudgetMode(event.target.value as 'total' | 'per_person')}>
              <option value="total">Total budget</option>
              <option value="per_person">Per-person budget</option>
            </select>
          </div>
          <div className={styles.formGrid}>
            {categories.map(({ key, label }) => (
              <div key={key}>
                <NumberField
                  label={`${label} ${budgetMode === 'total' ? 'total' : 'per person'}`}
                  value={budgets[key]}
                  onChange={(value) => setBudgetDraft((current) => ({ ...(current ?? budgets), [key]: value }))}
                  allowDecimals
                  min="0"
                />
                <p className="text-footnote text-secondary">
                  {budgetMode === 'total' ? 'Per adult' : 'Total, including minors'}: {calculatedValue(budgets[key])} {currency}
                </p>
              </div>
            ))}
          </div>
          <div className={styles.formAction}>
            <Button variant="primary" onClick={savePlan} loading={savingPlan}>Save budgets</Button>
            {budgetError && <p className="text-footnote" role="alert">{budgetError}</p>}
          </div>
          {plan && <p className="text-footnote text-secondary">Saved {new Date(plan.updated_at).toLocaleString()}</p>}
        </div>
      </GroupedList>

      <GroupedList header="Trip summary">
        <GroupedListRow title="Total income" value={<Money amount={summaryQuery.data?.total_income ?? 0} currency={currency} />} />
        <GroupedListRow title="Total expenses" value={<Money amount={summaryQuery.data?.total_expenses ?? 0} currency={currency} />} />
        <GroupedListRow
          title="Overall budget used"
          value={<span><Money amount={summaryQuery.data?.total_expenses ?? 0} currency={currency} /> / <Money amount={trip.budget} currency={currency} />{trip.budget > 0 && ` · ${Math.round(((summaryQuery.data?.total_expenses ?? 0) / trip.budget) * 100)}%`}</span>}
        />
        {categories.map(({ key, label }) => {
          const amountLeft = summaryQuery.data?.[`${key}_remaining` as `${CategoryName}_remaining`]
          const spent = summaryQuery.data?.[`${key}_expenses` as `${CategoryName}_expenses`]
          return (
            <GroupedListRow
              key={key}
              title={`${label} expenses`}
              value={<Money amount={spent ?? 0} currency={currency} />}
            >
              <span className="text-footnote text-secondary">
                Remaining: <UnavailableValue
                  value={amountLeft?.amount ?? null}
                  status={amountLeft?.amount_status ?? 'unavailable'}
                  format={(value) => <Money amount={value} currency={currency} />}
                  reason="Save category budgets to calculate the remaining amount"
                />
              </span>
            </GroupedListRow>
          )
        })}
      </GroupedList>

      <Card>
        <div className={styles.formHeading}>
          <h3 className="text-headline">Add income or expense</h3>
          <p className="text-subheadline text-secondary">Record an entry for the trip and optionally assign it to a traveller.</p>
        </div>
        <div className={styles.formGrid}>
          <label className={styles.selectField}>
            <span>Entry type</span>
            <select value={kind} onChange={(event) => setKind(event.target.value as 'income' | 'expense')}>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
          </label>
          <label className={styles.selectField}>
            <span>Category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value as CategoryName)}>
              {categories.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <NumberField label={`Amount (${currency})`} value={amount} onChange={setAmount} allowDecimals min="0" />
          <DateField label="Record date" value={expenseDate} onChange={setExpenseDate} />
          <TextField label="Description" value={description} onChange={setDescription} />
          <TextField label="Traveller (optional)" value={traveller} onChange={setTraveller} />
        </div>
        <div className={styles.formAction}>
          <Button variant="primary" icon={Plus} onClick={addExpense} loading={savingExpense}>Add entry</Button>
          {ledgerError && <p className="text-footnote" role="alert">{ledgerError}</p>}
        </div>
      </Card>

      <GroupedList header="Expense ledger">
        {(expensesQuery.data ?? []).map((row) => (
          <GroupedListRow
            key={row.expense_id}
            title={row.description}
            subtitle={`${row.expense_date ?? 'Date unavailable'} · ${row.kind === 'income' ? 'Income' : 'Expense'} · ${row.category}${row.traveller_name ? ` · ${row.traveller_name}` : ''}`}
            value={<Money amount={row.amount} currency={currency} />}
          >
            {editing?.expense_id === row.expense_id ? (
              <div className={styles.editForm}>
                <NumberField label="Amount" value={editAmount} onChange={setEditAmount} allowDecimals min="0" />
                <DateField label="Record date" value={editExpenseDate} onChange={setEditExpenseDate} />
                <TextField label="Description" value={editDescription} onChange={setEditDescription} />
                <TextField label="Traveller" value={editTraveller} onChange={setEditTraveller} />
                <Button size="small" onClick={saveEdit}>Save edit</Button>
                <Button size="small" variant="plain" onClick={() => setEditing(undefined)}>Cancel</Button>
              </div>
            ) : (
              <div className={styles.rowActions}>
                <Button size="small" variant="plain" icon={Pencil} onClick={() => beginEdit(row)}>Edit</Button>
                <Button size="small" variant="plain" icon={Trash2} onClick={() => removeExpense(row)}>Delete</Button>
              </div>
            )}
          </GroupedListRow>
        ))}
        {expensesQuery.data?.length === 0 && <GroupedListRow title="No income or expenses yet" />}
      </GroupedList>
    </div>
  )
}
