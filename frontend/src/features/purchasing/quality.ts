import { acceptedQuantity } from '@/components/common/line-values'
import { enumLabel } from '@/i18n/labels'
import { currentI18n, translate } from '@/i18n/use-i18n'

/**
 * SC5: the quality check at receiving. Each receipt line keeps the delivered `quantity`; the
 * rejected part (with a reason) is not stocked, costed or billed — accepted = delivered − rejected.
 * Free (bonus) units stay accepted. The server recomputes everything.
 */

export type RejectionReason = 'damaged' | 'expired' | 'short_expiry' | 'wrong_item' | 'quality' | 'other'

export const REJECTION_REASONS: Record<RejectionReason, string> = {
  damaged: 'Damaged',
  expired: 'Expired',
  short_expiry: 'Short expiry',
  wrong_item: 'Wrong item',
  quality: 'Quality problem',
  other: 'Other',
}

/** A rejection reason in the current language (BN2b); unknown reasons as sent. */
export const rejectionReasonLabel = (reason: string | null | undefined): string =>
  reason ? enumLabel(currentI18n().t, 'purchasing.rejection', reason, REJECTION_REASONS[reason as RejectionReason] ?? reason) : '—'

/** The reasons to choose from, labelled in the current language. */
export const rejectionReasons = (): Record<RejectionReason, string> =>
  Object.fromEntries(Object.keys(REJECTION_REASONS).map((r) => [r, rejectionReasonLabel(r)])) as Record<RejectionReason, string>

export type ReceiptStatus = 'posted' | 'awaiting_inspection'

const QUANTITY = /^\d{1,15}(\.\d{1,3})?$/
const NOTE_MAX = 500

export type RejectionInput = { quantity: string; rejected: string; reason: string; note: string; allowDecimal?: boolean; unit?: string | null }

/** Field errors of one line's rejection (empty = nothing rejected = fine). */
export function rejectionErrors({ quantity, rejected, reason, note, allowDecimal = true, unit }: RejectionInput): { rejected_quantity?: string; rejection_reason?: string; rejection_note?: string } {
  const r = rejected.trim()
  if (r === '') return {}
  const errors: { rejected_quantity?: string; rejection_reason?: string; rejection_note?: string } = {}
  if (!QUANTITY.test(r)) errors.rejected_quantity = translate('purchasing.quality.quantity')
  else if (QUANTITY.test(quantity.trim()) && acceptedQuantity(quantity, r) === null) errors.rejected_quantity = translate('purchasing.quality.atMost')
  else if (!allowDecimal && r.includes('.') && !/\.0+$/.test(r)) errors.rejected_quantity = translate('purchasing.quality.whole', { unit: unit ?? translate('purchasing.quality.units') })
  const rejects = QUANTITY.test(r) && !/^0+(\.0+)?$/.test(r)
  if (rejects && !reason) errors.rejection_reason = translate('purchasing.quality.chooseReason')
  if (note.trim().length > NOTE_MAX) errors.rejection_note = translate('purchasing.quality.noteMax', { max: NOTE_MAX })
  return errors
}

/** True when a line rejected anything. */
export const hasRejection = (line: { rejected_quantity?: string | null }): boolean => {
  const r = (line.rejected_quantity ?? '').trim()
  return QUANTITY.test(r) && !/^0+(\.0+)?$/.test(r)
}
