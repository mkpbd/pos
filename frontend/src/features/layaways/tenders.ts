import type { LayawayTender } from '@/features/layaways/api'
import { currentI18n } from '@/i18n/use-i18n'
import { addDecimal, compareDecimal, MONEY_PATTERN } from '@/lib/money'
import type { MobileWallet, MoneyMethod } from '@/lib/payment-methods'

/** LAY1: the tender rows of the layaway dialogs (deposits in, refunds out) and their checks. */

export type TenderRow = { method: MoneyMethod; amount: string; reference: string; wallet: MobileWallet | '' }

export const emptyTender = (amount = ''): TenderRow => ({ method: 'cash', amount, reference: '', wallet: '' })

/** The rows' sum ("0" when none is a valid amount). */
export function tendersTotal(rows: TenderRow[]): string {
  return rows.reduce((sum, r) => (MONEY_PATTERN.test(r.amount.trim()) ? addDecimal(sum, r.amount.trim(), 2) : sum), '0.00')
}

/** Why the rows cannot be sent, or null. `cashReady` = the cashier's register session is open here. */
export function tendersProblem(rows: TenderRow[], cashReady: boolean): string | null {
  const { t } = currentI18n()
  for (const r of rows) {
    const v = r.amount.trim()
    if (v === '') return t('layaways.tender.amountRequired')
    if (!MONEY_PATTERN.test(v)) return t('layaways.tender.decimals')
    if (compareDecimal(v, '0') <= 0) return t('layaways.tender.positive')
    if ((r.method === 'bank_transfer' || r.method === 'cheque') && r.reference.trim() === '') return t('layaways.tender.referenceRequired')
    if (r.method === 'mobile_banking' && !r.wallet) return t('common.wallet.choose')
    if (r.method === 'cash' && !cashReady) return t('layaways.tender.cashNeedsSession')
  }
  return null
}

export function toTenders(rows: TenderRow[]): LayawayTender[] {
  return rows.map((r) => ({
    method: r.method,
    amount: r.amount.trim(),
    reference: r.method === 'cash' ? null : r.reference.trim() || null,
    ...(r.method === 'mobile_banking' ? { wallet: r.wallet || null } : {}),
  }))
}

/** `percent`% of a 2-decimal amount, rounded half up to 2 decimals (a preview; the server decides). Never a float. */
export function percentOf(amount: string, percent: number): string {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim())
  if (!match || !Number.isInteger(percent)) return '0.00'
  const cents = BigInt(match[1] as string) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'))
  const scaled = cents * BigInt(percent)
  const rounded = (scaled + 50n) / 100n
  const whole = rounded / 100n
  const frac = rounded % 100n
  return `${whole}.${frac.toString().padStart(2, '0')}`
}
