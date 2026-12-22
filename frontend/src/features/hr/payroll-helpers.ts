import { useAuth } from '@/features/auth/use-auth'
import type { LineWarning, RunStatus, SalaryAmounts, UnpaidBreakdown } from '@/features/hr/payroll-api'
import { en } from '@/i18n/en'
import type { AdminMessageKey, AdminTranslate } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'
import { MONEY_PATTERN } from '@/lib/money'

/** HR2 helpers shared by the payroll screens (kept out of component files for fast refresh). */

/** Amounts in the organization's currency, through the language's formatter (Latin digits, ৳ first in Bangla). */
export function useMoney(): (amount: string | null | undefined) => string {
  const { money } = useI18n()
  const currency = useAuth().organization?.base_currency
  return (amount) => money(amount, currency)
}

/** "2026-11" → "November 2026" in the user's language. */
export function useMonthLabel(): (period: string) => string {
  const { date } = useI18n()
  return (period) => (/^\d{4}-\d{2}$/.test(period) ? date(`${period}-01T00:00:00`, { month: 'long', year: 'numeric' }) : period)
}

/** This month as YYYY-MM in the browser's zone. */
export const thisPeriod = () => new Date().toLocaleDateString('en-CA').slice(0, 7)

/** A money field: blank is not allowed; up to 2 decimals, non-negative. */
export const isMoney = (value: string) => MONEY_PATTERN.test(value.trim())

/** "2026-11" moved by `months` → "2027-01". */
export function shiftPeriod(period: string, months: number): string {
  const [year = 0, month = 1] = period.split('-').map(Number)
  const index = year * 12 + (month - 1) + months
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

/**
 * UX-HR-04: how an advance is recovered, as the server does it (each salary run takes the
 * installment, or what is left when that is less). Null unless both are money and 0 < installment ≤ amount.
 */
export function installmentPlan(amount: string, installment: string): { count: number; last: string } | null {
  if (!isMoney(amount) || !isMoney(installment)) return null
  const cents = (v: string) => {
    const [whole = '0', fraction = ''] = v.trim().split('.')
    return BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2))
  }
  const total = cents(amount)
  const each = cents(installment)
  if (each <= 0n || each > total) return null
  const count = (total + each - 1n) / each
  const last = total - (count - 1n) * each
  return { count: Number(count), last: `${last / 100n}.${(last % 100n).toString().padStart(2, '0')}` }
}

/** A warning as text: known codes from the dictionary with their figures (amounts formatted), an unknown code as it is. */
export function warningText(t: AdminTranslate, warning: LineWarning, money: (amount: string) => string): string {
  const vars: Record<string, string> = {}
  for (const [name, value] of Object.entries(warning)) {
    if (typeof value === 'number') vars[name] = String(value)
    else if (typeof value === 'string') vars[name] = /^-?\d+\.\d+$/.test(value) ? money(value) : value
  }
  if (typeof warning.counted_as === 'string') vars.counted_as = t(warning.counted_as === 'absent' ? 'hr.payroll.countedAbsent' : 'hr.payroll.countedPresent')
  const key = `hr.payroll.warning.${warning.code}`
  return Object.hasOwn(en, key) ? t(key as AdminMessageKey, vars) : warning.code
}

/** Unpaid days of a salary line, part by part: "Absent 1 · Half days 2 · Lates 1" (non-zero parts only). */
export function unpaidParts(t: AdminTranslate, b: UnpaidBreakdown): string {
  const parts: [AdminMessageKey, number | string | undefined][] = [
    ['hr.payroll.unpaid.absent', b.absent],
    ['hr.payroll.unpaid.leave', b.unpaid_leave],
    ['hr.payroll.unpaid.halfDays', b.half_days],
    ['hr.payroll.unpaid.lates', b.lates_converted],
    ['hr.payroll.unpaid.unmarked', b.unmarked_as_absent],
  ]
  return parts.filter(([, v]) => v !== undefined && Number(v) !== 0).map(([key, v]) => `${t(key)} ${v}`).join(' · ')
}

export const RUN_STATUS_VARIANT: Record<RunStatus, 'success' | 'warning' | 'outline' | 'secondary'> = { draft: 'warning', approved: 'secondary', paid: 'success', cancelled: 'outline' }

/** The parts of a salary, in slip order (gross = their sum). */
export const SALARY_PARTS: [keyof SalaryAmounts, AdminMessageKey][] = [
  ['basic', 'hr.salary.basic'],
  ['house_rent', 'hr.salary.houseRent'],
  ['medical', 'hr.salary.medical'],
  ['conveyance', 'hr.salary.conveyance'],
  ['other_allowance', 'hr.salary.other'],
]

/** Giving (and cancelling) an advance pays money out: the permissions the backend asks for (HR2 §5). */
export const ADVANCE_GIVE_PERMISSIONS = ['payroll.manage', 'payroll.pay']
