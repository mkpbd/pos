import type { CustomerPayment } from '@/features/customers/api'
import type { SlipData } from '@/features/pos/components/stored-value-slip'
import { receiptLanguage, receiptText } from '@/features/sales/receipt-text'
import { formatMoney } from '@/lib/money'

/**
 * CT2: the slip of a due payment: what the customer owed, paid and owes now, as it was then, in the
 * store's receipt language. `copy` marks a reprint; a voided payment prints as cancelled.
 */
export function moneyReceiptSlip(payment: CustomerPayment, copy = false): SlipData {
  const language = receiptLanguage(payment.receipt)
  const { t, paymentRow } = receiptText(language)
  const { label, reference } = paymentRow({ ...payment, reference: payment.reference })
  const rows: SlipData['rows'] = []
  if (payment.customer) rows.push({ label: t('customerLabel'), value: `${payment.customer.name} (${payment.customer.code})` })
  if (payment.balance_before != null) rows.push({ label: t('previousDue'), value: formatMoney(payment.balance_before) })
  rows.push({ label: t('amountPaid'), value: formatMoney(payment.amount, payment.currency), bold: true })
  rows.push({ label: t('paidBy'), value: `${label}${reference ? ` (${reference})` : ''}` })
  if (payment.balance_after != null) rows.push({ label: t('dueNow'), value: formatMoney(payment.balance_after, payment.currency), bold: true })
  return {
    organization: payment.receipt?.organization_name ?? null,
    branch: payment.receipt?.branch?.name ?? null,
    title: t('moneyReceipt'),
    number: payment.number,
    at: payment.created_at,
    cashier: payment.created_by?.name ?? null,
    rows,
    footer: t('paymentThanks'),
    language,
    timeZone: payment.receipt?.timezone ?? null,
    banner: payment.voided_at ? t('cancelled') : copy ? t('copy') : null,
  }
}
