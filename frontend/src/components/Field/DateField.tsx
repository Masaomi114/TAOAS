import { useId, useState, type FocusEvent, type InputHTMLAttributes } from 'react'
import { CalendarDays } from 'lucide-react'
import { FieldShell } from './FieldShell'
import { describedByIds, hasError } from './fieldHelpers'
import styles from './Field.module.css'

type NativeInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id' | 'type'>

interface DateFieldProps extends NativeInputProps {
  label: string
  /** The date as "YYYY-MM-DD", or "" when empty — the format the backend uses. */
  value: string
  onChange: (value: string) => void
  language?: 'en' | 'zh'
  hint?: string
  error?: string | string[]
}

function formatDateForInput(value: string, language: 'en' | 'zh'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return ''
  const [, year, month, day] = match
  return language === 'en' ? `${day}/${month}/${year}` : `${year}/${month}/${day}`
}

function parseDateFromInput(value: string, language: 'en' | 'zh'): string | null {
  const parts = value.trim().replace(/[.\s-]/g, '/').split('/')
  if (parts.length !== 3) return null

  const [yearText, monthText, dayText] = language === 'en'
    ? [parts[2], parts[1], parts[0]]
    : parts
  if (!/^\d{4}$/.test(yearText) || !/^\d{1,2}$/.test(monthText) || !/^\d{1,2}$/.test(dayText)) return null

  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${yearText}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * A date picker. It uses the browser's own calendar (which works well with
 * keyboards and screen readers), styled to match the app.
 */
export function DateField({ label, value, onChange, hint, error, min, max, onBlur, language = 'en', ...rest }: DateFieldProps) {
  const id = useId()
  const [draft, setDraft] = useState<{ sourceValue: string; language: 'en' | 'zh'; text: string } | null>(null)
  const [inputError, setInputError] = useState<string | undefined>()
  const draftIsCurrent = draft?.sourceValue === value && draft.language === language
  const displayedValue = draftIsCurrent ? draft.text : formatDateForInput(value, language)
  const placeholder = language === 'en' ? 'Day / Month / Year' : '年 / 月 / 日'
  const pickerLabel = language === 'en' ? 'Choose a date' : '选择日期'

  function parseAndCheckDate(input: string): string | null {
    const parsed = parseDateFromInput(input, language)
    if (!parsed || (min && parsed < min) || (max && parsed > max)) return null
    return parsed
  }

  function handleTextChange(input: string) {
    setDraft({ sourceValue: value, language, text: input })
    setInputError(undefined)
    const parsed = parseAndCheckDate(input)
    if (parsed) onChange(parsed)
  }

  function handleBlur(event: FocusEvent<HTMLInputElement>) {
    const parsedDate = parseDateFromInput(displayedValue, language)
    if (!displayedValue.trim()) {
      onChange('')
      setDraft(null)
      setInputError(undefined)
    } else if (!parsedDate) {
      setInputError(language === 'en'
        ? `Enter a valid date as ${placeholder}${min || max ? ', within the allowed date range' : ''}.`
        : `请输入有效日期，格式为${placeholder}${min || max ? '，并确保日期在允许范围内' : ''}。`)
      onChange('')
      setDraft(null)
    } else {
      onChange(parsedDate)
      setDraft(null)
      setInputError(undefined)
    }
    onBlur?.(event)
  }

  const displayedError = inputError ?? error
  return (
    <FieldShell id={id} label={label} hint={hint} error={displayedError}>
      <div className={styles.dateControl}>
        <input
          {...rest}
          id={id}
          type="text"
          className={`${styles.input} ${styles.dateText}`}
          value={displayedValue}
          placeholder={placeholder}
          inputMode="numeric"
          autoComplete="off"
          aria-invalid={hasError(displayedError) || undefined}
          aria-describedby={describedByIds(id, hint, displayedError)}
          onChange={(event) => handleTextChange(event.target.value)}
          onBlur={handleBlur}
        />
        <span className={styles.datePickerTrigger}>
          <CalendarDays size={20} strokeWidth={1.75} aria-hidden="true" />
          <input
            type="date"
            className={styles.datePickerOverlay}
            value={value}
            min={min}
            max={max}
            lang={language === 'en' ? 'en-GB' : 'zh-CN'}
            aria-label={pickerLabel}
            title={pickerLabel}
            onChange={(event) => {
              onChange(event.target.value)
              setDraft(null)
              setInputError(undefined)
            }}
            {...(rest.disabled ? { disabled: true } : {})}
          />
        </span>
      </div>
    </FieldShell>
  )
}
