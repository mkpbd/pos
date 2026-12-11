import { addDecimal, compareDecimal, isZeroDecimal, subtractDecimal } from '@/lib/money'

/**
 * TM1: the increments a shop may round cash totals to (the organization's `cash_rounding`
 * setting, sent back on the priced cart as `cash_rounding`).
 */
export const CASH_ROUNDINGS = ['0.50', '1.00'] as const
export type CashRounding = (typeof CASH_ROUNDINGS)[number]

/**
 * What the cash part of the total is rounded by, as the server will compute it: the amount left
 * after the other tenders, taken to the nearest increment (half up), when it is paid in cash in
 * full. '0.00' when the shop does not round, no cash is tendered, or the sale is left partly due.
 * Amounts have at most 2 decimals, so the arithmetic is done in whole cents.
 */
export function cashRounding(total: string, nonCash: string, cash: string, roundTo: string | null | undefined): string {
  if (!roundTo || !(CASH_ROUNDINGS as readonly string[]).includes(roundTo) || compareDecimal(cash, '0') <= 0) return '0.00'
  const cashDue = subtractDecimal(total, nonCash, 2)
  if (compareDecimal(cashDue, '0') <= 0) return '0.00'
  const step = Math.round(Number(roundTo) * 100)
  const dueCents = Math.round(Number(cashDue) * 100)
  const rounded = (Math.floor(dueCents / step + 0.5) * step) / 100
  const roundedText = rounded.toFixed(2)
  if (compareDecimal(cash, roundedText) < 0) return '0.00'
  return subtractDecimal(roundedText, cashDue, 2)
}

/** total + rounding, the amount the customer actually pays. */
export function payableTotal(total: string, rounding: string): string {
  return isZeroDecimal(rounding) ? total : addDecimal(total, rounding, 2)
}
