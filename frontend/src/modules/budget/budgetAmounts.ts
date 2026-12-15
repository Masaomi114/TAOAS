/** Preserve the last value the user actually entered for each category. */
export type BudgetMode = 'total' | 'per_person'
export interface BudgetDraftValue {
  value: string
  mode: BudgetMode
}

/** Round a nonnegative decimal input to cents using half-up rounding. */
export function toCents(value: string): number | null {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(value.trim())
  if (!match) return null
  const fraction = (match[2] ?? '').padEnd(3, '0')
  const cents = Number(match[1]) * 100 + Number(fraction.slice(0, 2)) + (Number(fraction[2]) >= 5 ? 1 : 0)
  return Number.isSafeInteger(cents) ? cents : null
}

/** Format cents without changing the original input. */
function displayCents(cents: number): string {
  return (cents / 100).toFixed(2)
}

/** Derive either view from the original input and the current adult count. */
export function budgetValueFor(draft: BudgetDraftValue, mode: BudgetMode, adults: number): string {
  if (draft.mode === mode) return draft.value
  const cents = toCents(draft.value)
  if (cents === null || !Number.isInteger(adults) || adults < 1) return ''
  return displayCents(mode === 'total' ? cents * adults : Math.floor(cents / adults + 0.5))
}
