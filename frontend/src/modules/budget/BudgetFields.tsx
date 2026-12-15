import { useId } from 'react'
import styles from './BudgetPage.module.css'

interface FieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
}

/** An outlined numeric input that keeps an empty value distinct from zero. */
export function BudgetNumberField({ label, value, onChange, error, allowDecimals = false, min = '0' }:
  FieldProps & { allowDecimals?: boolean; min?: string; placeholder?: string }) {
  const id = useId()
  return <div className={styles.inputField}>
    <label htmlFor={id}>{label}</label>
    <input id={id} type="number" inputMode={allowDecimals ? 'decimal' : 'numeric'} min={min}
      step={allowDecimals ? 'any' : 1} value={value} onChange={(event) => onChange(event.target.value)}
      aria-invalid={Boolean(error)} aria-describedby={error ? id + '-error' : undefined} />
    {error && <span id={id + '-error'} role="alert">{error}</span>}
  </div>
}

/** Use the browser's accessible calendar and ISO date value. */
export function BudgetDateField({ label, value, onChange, error }: FieldProps) {
  const id = useId()
  return <div className={styles.inputField}>
    <label htmlFor={id}>{label}</label>
    <input id={id} type="date" value={value} onChange={(event) => onChange(event.target.value)}
      aria-invalid={Boolean(error)} aria-describedby={error ? id + '-error' : undefined} />
    {error && <span id={id + '-error'} role="alert">{error}</span>}
  </div>
}
