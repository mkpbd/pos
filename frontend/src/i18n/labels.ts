import { paymentMethodLabel } from '@/lib/payment-methods'
import type { AdminMessageKey, AdminTranslate } from './types'
import { en } from './en'

/** A payment / refund method in the current language; unknown methods as the shared label ("bank transfer"). */
export function methodLabel(t: AdminTranslate, method: string): string {
  const key = `common.method.${method}`
  return Object.hasOwn(en, key) ? t(key as AdminMessageKey) : paymentMethodLabel(method)
}

/** A server enum value as `<prefix>.<value>` in the current language; a value the dictionary lacks (a newer server) as `fallback`. */
export function enumLabel(t: AdminTranslate, prefix: string, value: string, fallback: string = value): string {
  const key = `${prefix}.${value}`
  return Object.hasOwn(en, key) ? t(key as AdminMessageKey) : fallback
}

/** A gift card / voucher / credit note in the current language. */
export function giftCardKindLabel(t: AdminTranslate, kind: 'gift_card' | 'voucher' | 'credit_note'): string {
  return t(`pay.giftCard.kind.${kind}`)
}
