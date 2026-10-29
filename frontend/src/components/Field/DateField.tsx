import { useId, type InputHTMLAttributes } from 'react'
import { FieldShell } from './FieldShell'
import { describedByIds, hasError } from './fieldHelpers'
import styles from './Field.module.css'

type NativeInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id' | 'type'>

interface DateFieldProps extends NativeInputProps {
  label: string
  /** The date as "YYYY-MM-DD", or "" when empty — the format the backend uses. */
  value: string
  onChange: (value: string) => void
  hint?: string
  error?: string | string[]
}

/**
 * A date picker. It uses the browser's own calendar (which works well with
 * keyboards and screen readers), styled to match the app.
 */
export function DateField({ label, value, onChange, hint, error, ...rest }: DateFieldProps) {
  const id = useId()
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <input
        id={id}
        type="date"
        className={`${styles.input} ${styles.date}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={hasError(error) || undefined}
        aria-describedby={describedByIds(id, hint, error)}
        {...rest}
      />
    </FieldShell>
  )
}
