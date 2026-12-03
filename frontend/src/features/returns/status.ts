import type { ReturnStatus } from '@/features/returns/api'
import type { SaleLine } from '@/features/sales/api'
import type { AdminMessageKey } from '@/i18n/types'
import { subtractDecimal } from '@/lib/money'

/** `label` is a dictionary key (BN2a). */
export const RETURN_STATUS: Record<ReturnStatus, { label: AdminMessageKey; variant: 'warning' | 'success' | 'destructive' }> = {
  pending: { label: 'returns.status.pending', variant: 'warning' },
  completed: { label: 'returns.status.completed', variant: 'success' },
  rejected: { label: 'returns.status.rejected', variant: 'destructive' },
}

/** Quantity still returnable on an invoice line: sold − returned − reserved by pending returns. */
export function returnableQuantity(line: Pick<SaleLine, 'quantity' | 'returned_quantity' | 'pending_return_quantity'>): string {
  return subtractDecimal(subtractDecimal(line.quantity, line.returned_quantity), line.pending_return_quantity)
}
