import { enumLabel } from '@/i18n/labels'
import type { AdminTranslate } from '@/i18n/types'

const KIND_LABELS: Record<string, string> = { product: 'Item offer', order: 'Order offer', coupon: 'Coupon' }

/** POS1a: "Item offer", "Order offer", "Coupon"; unknown kinds from a newer server read as words. BN2a: with `t`, in the current language. */
export function promotionKindLabel(kind: string, t?: AdminTranslate): string {
  const fallback = KIND_LABELS[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1).replaceAll('_', ' ')
  return t ? enumLabel(t, 'sales.promotionKind', kind, fallback) : fallback
}
