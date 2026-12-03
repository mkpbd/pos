import type { WebOrder } from '@/features/web-orders/api'
import type { PaymentClaim, PaymentClaimStatus, PaymentPurpose } from '@/features/web-orders/payment-claims-api'
import { errorMessage } from '@/i18n/api-errors'
import { translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { compareDecimal, isZeroDecimal, subtractDecimal } from '@/lib/money'

/** BD1c: Send Money claims on the order page (pure helpers). */

type BadgeVariant = 'warning' | 'success' | 'destructive' | 'outline'

const CLAIM_STATUS_VARIANT: Record<PaymentClaimStatus, BadgeVariant> = {
  submitted: 'warning',
  confirmed: 'success',
  rejected: 'destructive',
}

export function claimBadge(status: string): { label: string; variant: BadgeVariant } {
  const variant = CLAIM_STATUS_VARIANT[status as PaymentClaimStatus]
  return variant ? { label: translate(`webOrders.claims.status.${status as PaymentClaimStatus}`), variant } : { label: status, variant: 'outline' }
}

const PURPOSES: readonly string[] = ['full', 'advance'] satisfies PaymentPurpose[]

export function purposeLabel(purpose: string): string {
  return PURPOSES.includes(purpose) ? translate(`webOrders.claims.purpose.${purpose as PaymentPurpose}`) : purpose
}

const ACCOUNT_TYPES = ['personal', 'agent', 'merchant'] as const

/** "Personal" / "Agent" / "Merchant"; other values as sent. */
export function accountTypeName(type: string): string {
  return (ACCOUNT_TYPES as readonly string[]).includes(type) ? translate(`webOrders.claims.account.${type as (typeof ACCOUNT_TYPES)[number]}`) : type
}

export const REJECT_REASON_MAX = 200

/** The claim staff can act on now: the newest one still waiting to be checked. */
export function openClaim(claims: PaymentClaim[] | undefined): PaymentClaim | null {
  return claims?.find((c) => c.status === 'submitted') ?? null
}

/** Whether the order page shows the Send Money card: something is due, a claim exists or an advance was asked. */
export function hasSendMoneyPayment(order: Pick<WebOrder, 'payment_due' | 'payment_claims' | 'advance_amount'>): boolean {
  return !!order.payment_due || (order.payment_claims?.length ?? 0) > 0 || !isZeroDecimal(order.advance_amount)
}

/**
 * What is still to be collected on delivery after an advance: total − paid, as a 2-decimal string;
 * null when nothing has been paid yet or nothing is left.
 */
export function remainingAfterAdvance(order: Pick<WebOrder, 'total' | 'paid_total' | 'payment_status'>): string | null {
  if (order.payment_status !== 'partially_paid' || !order.paid_total) return null
  const rest = subtractDecimal(order.total, order.paid_total, 2)
  return compareDecimal(rest, '0') > 0 ? rest : null
}

const CLAIM_ERRORS = ['INVALID_STATUS_TRANSITION', 'TRANSACTION_ID_USED', 'PAYMENT_NOT_DUE'] as const

export function claimErrorMessage(error: unknown): string {
  if (error instanceof ApiError && (CLAIM_ERRORS as readonly string[]).includes(error.code)) return translate(`webOrders.claims.error.${error.code as (typeof CLAIM_ERRORS)[number]}`)
  return errorMessage(error)
}

/** A refused review whose premise is gone (claim already checked): close the dialog and show the fresh order. */
export function isStaleClaimError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'INVALID_STATUS_TRANSITION' || error.code === 'PAYMENT_NOT_DUE' || error.status === 404)
}
