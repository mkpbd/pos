import type { PaymentMethod } from '@/features/pos/api'
import type { MobileWallet } from '@/lib/payment-methods'
import { giftCardReasonText, maskedCard, normalizeGiftCode, type GiftCardLookup } from '@/features/pos/stored-value-api'
import { compareDecimal, MONEY_PATTERN, subtractDecimal, sumDecimals } from '@/lib/money'
import { currentI18n } from '@/i18n/use-i18n'

/** POS1b: pure helpers of the store credit / gift card tenders in the payment dialog. */

/** A gift card code checked with `POST /gift-cards/lookup` (`code` = the normalised code checked). */
export type GiftCheck =
  | { status: 'checking'; code: string }
  | { status: 'checked'; code: string; card: GiftCardLookup }
  | { status: 'failed'; code: string; message: string }

/** WAL1: `wallet` — the mobile wallet of a mobile banking tender ('' = not chosen yet). */
export type TenderRow = { id: number; method: PaymentMethod; amount: string; reference: string; wallet?: MobileWallet | ''; check?: GiftCheck }

/** Tenders whose money goes through the till (they take what the others leave). */
const ORDINARY: PaymentMethod[] = ['cash', 'card', 'mobile_banking', 'bank_transfer', 'cheque']

const positive = (v: string) => MONEY_PATTERN.test(v.trim()) && !/^0+(\.0+)?$/.test(v.trim())
const min = (a: string, b: string) => (compareDecimal(a, b) <= 0 ? a : b)
const clamp0 = (v: string) => (v.startsWith('-') ? '0.00' : v)

/** The card a gift card row has checked, when the check is for the code currently typed. */
export function checkedCard(t: TenderRow): GiftCardLookup | null {
  return t.method === 'gift_card' && t.check?.status === 'checked' && t.check.code === normalizeGiftCode(t.reference) ? t.check.card : null
}

/**
 * Puts up to `limit` (the balance; null = unknown) on tender `id` and lets the first ordinary
 * tender (cash / card / mobile) take what is still due, dropping it when nothing is left for it.
 */
export function allocate(tenders: TenderRow[], id: number, limit: string | null, total: string): TenderRow[] {
  const target = tenders.find((t) => t.id !== id && ORDINARY.includes(t.method))
  const others = tenders.filter((t) => t.id !== id && t !== target && positive(t.amount)).map((t) => t.amount.trim())
  const room = clamp0(subtractDecimal(total, sumDecimals(others), 2))
  const amount = limit === null ? room : min(clamp0(subtractDecimal(limit, '0', 2)), room)
  const rest = subtractDecimal(room, amount, 2)
  return tenders
    .map((t) => (t.id === id ? { ...t, amount } : t === target ? { ...t, amount: rest } : t))
    .filter((t) => t.id !== target?.id || !/^0+(\.0+)?$/.test(rest))
}

/** Why the stored-value tenders cannot be taken as they are, or null. */
export function storedValueProblem(
  tenders: TenderRow[],
  ctx: { hasCustomer: boolean; creditBalance: string | null; currency: string },
): string | null {
  const { t: tr, money } = currentI18n()
  const credit = tenders.filter((t) => t.method === 'store_credit' && t.amount.trim() !== '')
  if (credit.length > 1) return tr('pay.error.oneCredit')
  const creditRow = credit[0]
  if (creditRow) {
    if (!ctx.hasCustomer) return tr('pay.error.creditCustomer')
    if (ctx.creditBalance !== null && positive(creditRow.amount) && compareDecimal(creditRow.amount.trim(), ctx.creditBalance) > 0) {
      return tr('pay.error.creditOnly', { amount: money(ctx.creditBalance, ctx.currency) })
    }
  }

  const cards = tenders.filter((t) => t.method === 'gift_card' && (t.reference.trim() !== '' || t.amount.trim() !== ''))
  const codes = cards.map((t) => normalizeGiftCode(t.reference))
  if (new Set(codes).size !== codes.length) return tr('pay.error.cardOnce')
  for (const t of cards) {
    const code = normalizeGiftCode(t.reference)
    if (code === '') return tr('pay.error.cardCode')
    if (t.check?.status === 'checking' && t.check.code === code) return tr('pay.error.cardChecking')
    const card = checkedCard(t)
    if (!card) return t.check?.status === 'failed' && t.check.code === code ? t.check.message : tr('pay.error.cardCheckFirst')
    if (!card.usable) return giftCardReasonText(card.reason)
    if (card.currency && card.currency !== ctx.currency) return giftCardReasonText('wrong_currency')
    if (t.amount.trim() === '') return tr('pay.error.cardAmount')
    if (card.balance !== null && positive(t.amount) && compareDecimal(t.amount.trim(), card.balance) > 0) {
      return tr('pay.error.cardLeft', { amount: money(card.balance, ctx.currency), card: maskedCard(card.code_last4) })
    }
  }
  return null
}
