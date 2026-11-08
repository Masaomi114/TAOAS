import { useId, type InputHTMLAttributes } from 'react'
import { FieldShell } from './FieldShell'
import { describedByIds, hasError } from './fieldHelpers'
import styles from './Field.module.css'

type NativeInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id' | 'type'>

export interface TextFieldProps extends NativeInputProps {
  label: string
  value: string
  /** Called with the new text on every keystroke. */
  onChange: (value: string) => void
  hint?: string
  error?: string | string[]
  type?: 'text' | 'email' | 'password' | 'search' | 'url' | 'tel'
}

/** A single-line text input with a label, hint and error text. */
export function TextField({ label, value, onChange, hint, error, type = 'text', ...rest }: TextFieldProps) {
  const id = useId()
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <input
        id={id}
        type={type}
        className={styles.input}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={hasError(error) || undefined}
        aria-describedby={describedByIds(id, hint, error)}
        {...rest}
      />
    </FieldShell>
  )
}
