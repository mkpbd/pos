import { en } from '@/i18n/en'
import type { AdminMessageKey } from '@/i18n/types'
import type { I18n } from '@/i18n/use-i18n'

/**
 * BN3a: the default chart's system accounts are seeded in English. In Bangla an account keeps
 * its stored name unless it is a system account still under its default English name (found by
 * system key, else by its default code): then `accounting.system.<key>` is shown. Renamed
 * system accounts and accounts users created are data and stay as they are.
 */

/** Default chart code → system key (backend SystemAccount::DEFAULT_CHART). */
const DEFAULT_CODES: Record<string, string> = {
  '1010': 'cash', '1020': 'card', '1030': 'mobile', '1040': 'bank', '1050': 'cash_transfers', '1100': 'receivables',
  '1110': 'courier_receivables', '1200': 'inventory', '1300': 'vat_input', '1400': 'employee_advances', '1900': 'suspense',
  '1910': 'exchange_clearing', '2010': 'payables', '2100': 'vat_output', '2200': 'store_credit', '2210': 'gift_cards',
  '2400': 'salaries_payable', '2410': 'tds_payable', '2420': 'pf_payable', '3010': 'capital', '3020': 'opening_equity',
  '3100': 'retained_earnings', '4010': 'sales', '4020': 'sales_returns', '4030': 'delivery_income', '4090': 'other_income',
  '5010': 'cogs', '5020': 'inventory_adjustments', '6010': 'expenses', '6020': 'courier_charges', '6030': 'promotional_vouchers',
  '6050': 'salaries', '6090': 'cash_over_short',
}

type AccountLike = { name: string; code?: string | null; system_key?: string | null }

/** The account's name in the current language (see above). */
export function accountName({ t, locale }: Pick<I18n, 't' | 'locale'>, account: AccountLike): string {
  if (locale === 'en') return account.name
  const systemKey = account.system_key ?? (account.code ? DEFAULT_CODES[account.code] : undefined)
  const key = systemKey ? `accounting.system.${systemKey}` : null
  if (key && Object.hasOwn(en, key) && en[key as AdminMessageKey] === account.name) return t(key as AdminMessageKey)
  return account.name
}

/** "1010 Cash in hand" in the current language. */
export const accountLabel = (lang: Pick<I18n, 't' | 'locale'>, account: AccountLike & { code: string }) => `${account.code} ${accountName(lang, account)}`
