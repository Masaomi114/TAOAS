// Owner: itinerary teammate.

import { useId } from 'react'
import { withSeconds } from './labels'
import styles from './ItineraryForms.module.css'

interface TimeInputProps {
  label: string
  /** "HH:MM:SS" as the backend sends it. */
  value: string
  /** Called with "HH:MM:SS". */
  onChange: (value: string) => void
  disabled?: boolean
}

/** A labelled local-time picker using the browser's own time input. */
export function TimeInput({ label, value, onChange, disabled }: TimeInputProps) {
  const id = useId()
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <input
        id={id}
        type="time"
        step={60}
        className={styles.input}
        value={value.slice(0, 5)}
        disabled={disabled}
        onChange={(event) => onChange(withSeconds(event.target.value))}
      />
    </div>
  )
}
