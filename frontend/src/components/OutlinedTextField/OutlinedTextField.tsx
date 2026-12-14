import { useId, useState, type Ref } from 'react'
import { AlertCircle, Eye, EyeOff } from 'lucide-react'
import styles from './OutlinedTextField.module.css'

interface OutlinedTextFieldProps {
  label: string
  /** "text", "email" or "password". */
  type: 'text' | 'email' | 'password'
  value: string
  onChange: (value: string) => void
  autoComplete: string
  /** Message below the field in the error colour (Material 3 "supporting text"). */
  error?: string
  /** Marks the field as wrong without its own message (the message is elsewhere). */
  invalid?: boolean
  /** For type="password": an eye button that shows or hides the password. */
  passwordToggle?: boolean
  inputRef?: Ref<HTMLInputElement>
  autoFocus?: boolean
}

/**
 * A Material 3 outlined text field for the sign-in and sign-up pages: a 56 px
 * box with a label that floats into the outline when the field has focus or a
 * value, and an error outline, label and message when it is wrong.
 */
export function OutlinedTextField({
  label,
  type,
  value,
  onChange,
  autoComplete,
  error,
  invalid = false,
  passwordToggle = false,
  inputRef,
  autoFocus,
}: OutlinedTextFieldProps) {
  const id = useId()
  const supportingId = `${id}-supporting`
  const [isPasswordShown, setIsPasswordShown] = useState(false)
  const hasToggle = passwordToggle && type === 'password'
  const isInvalid = invalid || Boolean(error)
  const classNames = [styles.field, isInvalid ? styles.fieldError : '', hasToggle ? styles.fieldWithTrailing : '']

  return (
    <div className={classNames.filter(Boolean).join(' ')}>
      <div className={styles.fieldBox}>
        {/* placeholder=" " lets CSS know when the field is empty (:placeholder-shown). */}
        <input
          ref={inputRef}
          id={id}
          className={styles.input}
          type={hasToggle && isPasswordShown ? 'text' : type}
          value={value}
          placeholder=" "
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          spellCheck={false}
          aria-invalid={isInvalid}
          aria-describedby={error ? supportingId : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        {hasToggle && (
          <div className={styles.trailing}>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={isPasswordShown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
              aria-pressed={isPasswordShown}
              onClick={() => setIsPasswordShown((shown) => !shown)}
            >
              {isPasswordShown ? (
                <EyeOff size={24} strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Eye size={24} strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </div>
        )}
      </div>
      {error && (
        <p id={supportingId} className={styles.supportingText} role="alert">
          <AlertCircle size={16} strokeWidth={2} aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  )
}
