import styles from './Spinner.module.css'

interface SpinnerProps {
  /** Diameter in pixels. */
  size?: number
  /** Text for screen readers. Leave empty when a parent already says "Loading". */
  label?: string
}

/**
 * A small, quiet activity indicator in the current text colour.
 * Use it inside buttons and for short waits; for whole pages use LoadingState.
 */
export function Spinner({ size = 16, label }: SpinnerProps) {
  return (
    <span
      className={styles.spinner}
      style={{ width: size, height: size }}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  )
}
