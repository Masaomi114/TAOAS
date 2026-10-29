import { formatMoney } from '../../lib/format'
import styles from './Money.module.css'

interface MoneyProps {
  amount: number
  /** ISO currency code from the API. Defaults to Malaysian ringgit. */
  currency?: string
  /** "+" in front of positive numbers, e.g. for a difference. */
  showPlusSign?: boolean
}

/**
 * Shows an amount of money with its currency and tabular (aligned) digits.
 * Use it for every price, total and budget.
 */
export function Money({ amount, currency = 'MYR', showPlusSign = false }: MoneyProps) {
  return <span className={styles.money}>{formatMoney(amount, currency, showPlusSign)}</span>
}
