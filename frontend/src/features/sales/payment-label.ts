import { methodLabel, walletLabel } from '@/i18n/labels'
import type { I18n } from '@/i18n/use-i18n'
import { paymentMethodLabel } from '@/lib/payment-methods'

type PaymentRow = { method: string; method_label: string | null; reference: string | null; wallet?: string | null; wallet_label?: string | null }

/**
 * POS1b: how a payment / refund row reads. A gift card row's reference already names the card
 * ("Gift card ••••1234", "Credit note ••••9WXY"; never the full code), so it is shown in place of
 * label + reference; a bare "••••1234" is put after the label.
 * POS1c: an `exchange` row reads "Exchange RET-…" (on the new sale; the return number) or
 * "Exchange INV-…" (on the return; the new sale's number). A missing label falls back to the method's.
 * WAL1: a mobile banking row with a wallet reads as the wallet ("bKash").
 */
export function paymentRowLabel(p: PaymentRow): { label: string; reference: string | null } {
  const reference = p.reference?.trim() || null
  const methodLabel = p.wallet_label?.trim() || p.method_label?.trim() || paymentMethodLabel(p.method)
  if (reference && p.method === 'gift_card' && /[•*]{2,}\s?\w{4}$/.test(reference)) {
    return { label: /^[•*]/.test(reference) ? `${methodLabel} ${reference}` : reference, reference: null }
  }
  if (reference && p.method === 'exchange') return { label: `${methodLabel} ${reference}`, reference: null }
  return { label: methodLabel, reference }
}

/** BN2a: the same on an admin screen; in Bangla the method is the dictionary's word, not the server's label. */
export function localPaymentRowLabel(p: PaymentRow, { locale, t }: Pick<I18n, 'locale' | 't'>): { label: string; reference: string | null } {
  return paymentRowLabel(locale === 'en' ? p : { ...p, method_label: methodLabel(t, p.method), wallet_label: p.wallet ? walletLabel(t, p.wallet, p.wallet_label) : null })
}
