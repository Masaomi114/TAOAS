import { useId, type InputHTMLAttributes } from 'react'
import { FieldShell } from './FieldShell'
import { describedByIds, hasError } from './fieldHelpers'
import styles from './Field.module.css'

type NativeInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id' | 'type'>

interface NumberFieldProps extends NativeInputProps {
  label: string
  /**
   * The number as text, exactly as typed ("" when empty). Keeping it as text
   * lets the user clear the field; convert it with Number(value) on submit.
   */
  value: string
  onChange: (value: string) => void
  hint?: string
  error?: string | string[]
  /** Allow decimals (money) or whole numbers only (people, nights). */
  allowDecimals?: boolean
}

/** A number input with tabular digits and no spinner arrows. */
export function NumberField({
  label,
  value,
  onChange,
  hint,
  error,
  allowDecimals = false,
  ...rest
}: NumberFieldProps) {
  const id = useId()
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <input
        id={id}
        type="number"
        inputMode={allowDecimals ? 'decimal' : 'numeric'}
        step={allowDecimals ? 'any' : 1}
        className={`${styles.input} ${styles.number}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={hasError(error) || undefined}
        aria-describedby={describedByIds(id, hint, error)}
        {...rest}
      />
    </FieldShell>
  )
}
