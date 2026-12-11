import type { RefundableMethod, RefundInput, Settlement } from '@/features/returns/api'
import { compareDecimal, isZeroDecimal, MONEY_PATTERN, subtractDecimal, sumDecimals } from '@/lib/money'
import { methodLabel } from '@/i18n/labels'
import { currentI18n, translate } from '@/i18n/use-i18n'
import { REFUND_METHODS, type MobileWallet, type RefundMethod } from '@/lib/payment-methods'

/** WAL1: `wallet` — the wallet a mobile banking refund is sent from (optional). */
export type RefundRow = { key: string; method: RefundMethod; amount: string; reference: string; wallet?: MobileWallet | '' }

/** POS1b: refunds that move no money take no reference (store credit, a new credit note). */
const NO_REFERENCE: RefundMethod[] = ['cash', 'store_credit', 'gift_card']

export const takesReference = (method: RefundMethod) => !NO_REFERENCE.includes(method)

/** The server's label, except a gift card refund, which is a new credit note (POS1b). BN1: in Bangla, the dictionary's word for the method. */
export function refundOptionLabel(option: RefundableMethod): string {
  const { locale, t } = currentI18n()
  if (option.method === 'gift_card') return locale === 'en' ? REFUND_METHODS.gift_card : t('common.method.refund.gift_card')
  return locale === 'en' ? option.label : methodLabel(t, option.method)
}

export const newRefundKey = () => crypto.randomUUID()

/**
 * Prefill: card, mobile and points first, each up to what the invoice was paid that way
 * (the server's `refundable[].max`), the rest in cash.
 */
export function defaultRefunds(settlement: Settlement): RefundRow[] {
  let left = settlement.refund_due
  const rows: RefundRow[] = []
  for (const option of settlement.refundable) {
    if (option.max === null || isZeroDecimal(left)) continue
    const amount = compareDecimal(option.max, left) < 0 ? option.max : left
    if (isZeroDecimal(amount)) continue
    rows.push({ key: newRefundKey(), method: option.method, amount: subtractDecimal(amount, '0', 2), reference: '' })
    left = subtractDecimal(left, amount, 2)
  }
  if (!isZeroDecimal(left)) rows.push({ key: newRefundKey(), method: 'cash', amount: subtractDecimal(left, '0', 2), reference: '' })
  return rows
}

/** Refund due minus what the rows allocate (negative when over-allocated). */
export function refundsRemaining(rows: RefundRow[], refundDue: string): string {
  return subtractDecimal(refundDue, sumDecimals(rows.map((r) => r.amount)), 2)
}

/** Why the refunds cannot be submitted yet, or null when they add up exactly. */
export function refundsProblem(rows: RefundRow[], settlement: Settlement, currency?: string): string | null {
  for (const row of rows) {
    const amount = row.amount.trim()
    if (!MONEY_PATTERN.test(amount) || isZeroDecimal(amount)) return translate('common.refunds.error.amount')
    const option = settlement.refundable.find((o) => o.method === row.method)
    if (!option) return translate('common.refunds.error.method')
    if (option.max !== null && compareDecimal(amount, option.max) > 0) return translate('common.refunds.error.limit', { method: refundOptionLabel(option), amount: currentI18n().money(option.max, currency) })
  }
  const remaining = refundsRemaining(rows, settlement.refund_due)
  if (isZeroDecimal(remaining)) return null
  return remaining.startsWith('-')
    ? translate('common.refunds.error.exceed', { amount: currentI18n().money(remaining.slice(1), currency) })
    : translate('common.refunds.error.allocate', { amount: currentI18n().money(remaining, currency) })
}

export function toRefundInput(rows: RefundRow[]): RefundInput[] {
  return rows.map((r) => ({
    method: r.method,
    amount: r.amount.trim(),
    reference: takesReference(r.method) ? r.reference.trim() || null : null,
    ...(r.method === 'mobile_banking' && r.wallet ? { wallet: r.wallet } : {}),
  }))
}
