import { acceptedQuantity } from '@/components/common/line-values'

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

export const rejectionReasonLabel = (reason: string | null | undefined): string => (reason ? (REJECTION_REASONS[reason as RejectionReason] ?? reason) : '—')

export type ReceiptStatus = 'posted' | 'awaiting_inspection'

const QUANTITY = /^\d{1,15}(\.\d{1,3})?$/
const NOTE_MAX = 500

export type RejectionInput = { quantity: string; rejected: string; reason: string; note: string; allowDecimal?: boolean; unit?: string | null }

/** Field errors of one line's rejection (empty = nothing rejected = fine). */
export function rejectionErrors({ quantity, rejected, reason, note, allowDecimal = true, unit }: RejectionInput): { rejected_quantity?: string; rejection_reason?: string; rejection_note?: string } {
  const r = rejected.trim()
  if (r === '') return {}
  const errors: { rejected_quantity?: string; rejection_reason?: string; rejection_note?: string } = {}
  if (!QUANTITY.test(r)) errors.rejected_quantity = 'A quantity (up to 3 decimals).'
  else if (QUANTITY.test(quantity.trim()) && acceptedQuantity(quantity, r) === null) errors.rejected_quantity = 'At most the delivered quantity.'
  else if (!allowDecimal && r.includes('.') && !/\.0+$/.test(r)) errors.rejected_quantity = `Whole ${unit ?? 'units'} only.`
  const rejects = QUANTITY.test(r) && !/^0+(\.0+)?$/.test(r)
  if (rejects && !reason) errors.rejection_reason = 'Choose a reason.'
  if (note.trim().length > NOTE_MAX) errors.rejection_note = `At most ${NOTE_MAX} characters.`
  return errors
}

/** True when a line rejected anything. */
export const hasRejection = (line: { rejected_quantity?: string | null }): boolean => {
  const r = (line.rejected_quantity ?? '').trim()
  return QUANTITY.test(r) && !/^0+(\.0+)?$/.test(r)
}
