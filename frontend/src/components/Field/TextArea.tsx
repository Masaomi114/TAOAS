import { useId, type TextareaHTMLAttributes } from 'react'
import { FieldShell } from './FieldShell'
import { describedByIds, hasError } from './fieldHelpers'
import styles from './Field.module.css'

type NativeTextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'id'>

interface TextAreaProps extends NativeTextAreaProps {
  label: string
  value: string
  onChange: (value: string) => void
  hint?: string
  error?: string | string[]
}

/** A multi-line text input for longer text, such as a trip request or notes. */
export function TextArea({ label, value, onChange, hint, error, rows = 3, ...rest }: TextAreaProps) {
  const id = useId()
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <textarea
        id={id}
        rows={rows}
        className={`${styles.input} ${styles.textarea}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={hasError(error) || undefined}
        aria-describedby={describedByIds(id, hint, error)}
        {...rest}
      />
    </FieldShell>
  )
}
