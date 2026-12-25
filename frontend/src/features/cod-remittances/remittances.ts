import { REMITTANCE_SORTS, type CodRemittance, type CodRemittanceLine, type CodRemittanceListParams, type CodRemittanceRow, type RemittanceMethod, type RemittanceSort } from '@/features/cod-remittances/api'
import { PAGE_SIZES, serverLabel, type PageSize } from '@/features/web-orders/orders'
import { currentI18n, translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { addPercent, compareDecimal, decimalPattern, MONEY_PATTERN, subtractDecimal, sumDecimals, timesDecimal } from '@/lib/money'

/* BN2a: labels and messages are dictionary keys (`cod.*`), read in the language on screen. */

export const REMITTANCE_METHODS: readonly RemittanceMethod[] = ['bank_transfer', 'cash', 'mobile_banking']

export function methodLabel(method: string): string {
  return (REMITTANCE_METHODS as readonly string[]).includes(method) ? translate(`cod.method.${method as RemittanceMethod}`) : method.replaceAll('_', ' ')
}

/** A recorded remittance's method: the server's label in English, the dictionary's in Bangla. */
export function remittanceMethodLabel(method: string, label: string | null | undefined): string {
  return serverLabel(label, methodLabel(method))
}

export type InvalidReason = 'not_cod' | 'not_delivered' | 'already_paid' | 'other_courier' | 'not_found'

const INVALID_REASONS: readonly string[] = ['not_cod', 'not_delivered', 'already_paid', 'other_courier', 'not_found'] satisfies InvalidReason[]

export function reasonLabel(reason: string): string {
  return INVALID_REASONS.includes(reason) ? translate(`cod.invalid.${reason as InvalidReason}`) : reason.replaceAll('_', ' ')
}

export type InvalidOrder = { id: string; number: string | null; reason: string }

/** The orders a REMITTANCE_INVALID answer refused, with why; empty for any other error. */
export function invalidOrders(error: unknown): InvalidOrder[] {
  if (!(error instanceof ApiError) || error.code !== 'REMITTANCE_INVALID') return []
  const raw = error.details.orders
  if (!Array.isArray(raw)) return []
  return raw
    .filter((o): o is Record<string, unknown> => typeof o === 'object' && o !== null && 'id' in o)
    .map((o) => ({ id: String(o.id), number: typeof o.number === 'string' ? o.number : null, reason: String(o.reason ?? 'other') }))
}

export function courierName(row: Pick<CodRemittanceRow, 'courier' | 'courier_name'>): string {
  return row.courier?.name ?? row.courier_name ?? '—'
}

export function lineNumber(line: CodRemittanceLine): string {
  return line.order_number ?? line.number ?? line.order_id ?? ''
}

/** Gross of the selected orders (their totals). */
export function grossOf(totals: string[]): string {
  return sumDecimals(totals, 2)
}

/** Fee: a non-negative amount with at most 2 decimals, never above the gross. Null when valid. */
export function feeError(fee: string, gross: string): string | null {
  const v = fee.trim()
  if (!MONEY_PATTERN.test(v)) return translate('cod.error.fee')
  if (compareDecimal(v, gross) > 0) return translate('cod.error.feeOverGross')
  return null
}

export function netOf(gross: string, fee: string): string {
  return MONEY_PATTERN.test(fee.trim()) ? subtractDecimal(gross, fee.trim(), 2) : gross
}

export type RemittanceFilters = { page: number; courierId: string | null; from: string; to: string; search?: string; sort?: RemittanceSort; perPage?: PageSize }

const DATE = /^\d{4}-\d{2}-\d{2}$/

export function remittanceFiltersFromSearchParams(params: URLSearchParams): RemittanceFilters {
  const page = Number(params.get('page'))
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const rawSort = params.get('sort')
  const sort = (REMITTANCE_SORTS as readonly string[]).includes(rawSort ?? '') ? (rawSort as RemittanceSort) : undefined
  const rawPerPage = Number(params.get('per_page'))
  const perPage = (PAGE_SIZES as readonly number[]).includes(rawPerPage) ? (rawPerPage as PageSize) : undefined
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    courierId: params.get('courier_id') || null,
    from: DATE.test(from) ? from : '',
    to: DATE.test(to) ? to : '',
    ...(params.get('search')?.trim() ? { search: params.get('search')!.trim() } : {}),
    ...(sort && sort !== '-number' ? { sort } : {}),
    ...(perPage && perPage !== PAGE_SIZES[0] ? { perPage } : {}),
  }
}

export function remittanceFiltersToSearchParams(f: RemittanceFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (f.courierId) params.set('courier_id', f.courierId)
  if (f.from) params.set('from', f.from)
  if (f.to) params.set('to', f.to)
  if (f.search) params.set('search', f.search)
  if (f.sort) params.set('sort', f.sort)
  if (f.perPage) params.set('per_page', String(f.perPage))
  if (f.page > 1) params.set('page', String(f.page))
  return params
}

export function toRemittanceListParams(f: RemittanceFilters): CodRemittanceListParams {
  const params: CodRemittanceListParams = { page: f.page }
  if (f.courierId) params.courier_id = f.courierId
  if (f.from) params.date_from = f.from
  if (f.to) params.date_to = f.to
  if (f.search) params.search = f.search
  if (f.sort) params.sort = f.sort
  if (f.perPage) params.per_page = f.perPage
  return params
}

// ── CR1: money still with couriers ───────────────────────────────────────────

/** Whole days since a moment (0 today); null without one. */
export function daysSince(at: string | null | undefined, now = new Date()): number | null {
  if (!at) return null
  const ms = now.getTime() - new Date(at).getTime()
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 86_400_000)) : null
}

// ── CR1: the courier's statement ─────────────────────────────────────────────

/** At most this many statement values are checked at once (server cap). */
export const MAX_STATEMENT_VALUES = 1000
// Amounts ("60.50") and short counts ("3") in a statement row are not order or tracking numbers.
const NOT_A_NUMBER_OF_ORDER = /^-?\d+\.\d{1,2}$|^\d{1,4}$/

/**
 * The order or tracking numbers in pasted statement text: one per line or cell (comma, tab
 * or semicolon), trimmed, without quotes, amounts ("60.50"), short counts and repeats.
 */
export function statementValues(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/[\r\n\t,;]+/)) {
    const value = raw.trim().replace(/^["']+|["']+$/g, '').trim()
    if (!value || NOT_A_NUMBER_OF_ORDER.test(value) || value.length > 80) continue
    const key = value.toUpperCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(value)
  }
  return out.slice(0, MAX_STATEMENT_VALUES)
}

// ── CR1: the fee ─────────────────────────────────────────────────────────────

export type FeeMode = 'amount' | 'percent' | 'per_order'
export const FEE_MODES: readonly FeeMode[] = ['amount', 'percent', 'per_order']
const PERCENT = decimalPattern(2)

/**
 * The fee from what was typed: the amount itself, a percent of the gross (half up to the
 * paisa) or a rate times the orders. Null when the input is not a valid number.
 */
export function computedFee(mode: FeeMode, input: string, gross: string, orders: number): string | null {
  const v = input.trim()
  if (mode === 'amount') return MONEY_PATTERN.test(v) ? v : null
  if (mode === 'percent') {
    if (!PERCENT.test(v) || compareDecimal(v, '100') > 0) return null
    return subtractDecimal(addPercent(gross, v), gross, 2)
  }
  return MONEY_PATTERN.test(v) ? timesDecimal(v, orders, 2) : null
}

/** What the courier sent minus the net we expect (negative = short); null without a valid amount. */
export function receivedDifference(received: string, net: string): string | null {
  const v = received.trim()
  return v && MONEY_PATTERN.test(v) ? subtractDecimal(v, net, 2) : null
}

// ── CR1: the remittance's orders as a spreadsheet ────────────────────────────

const csvCell = (v: unknown) => {
  let s = String(v ?? '')
  // A cell starting like a formula is kept as text in Excel.
  if (/^[=+\-@]/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** The remittance's orders as UTF-8 CSV (BOM, opens in Excel with Bangla intact), with a total row. */
export function remittanceCsv(r: Pick<CodRemittance, 'number' | 'gross_amount' | 'lines'>, header: { order: string; tracking: string; customer: string; phone: string; delivered: string; amount: string; total: string }): string {
  const rows: unknown[][] = [
    [header.order, header.tracking, header.customer, header.phone, header.delivered, header.amount],
    ...r.lines.map((l) => [lineNumber(l), l.tracking_number ?? '', l.contact_name ?? '', l.contact_phone ?? '', l.delivered_at ? l.delivered_at.slice(0, 10) : '', l.amount]),
    [header.total, '', '', '', '', r.gross_amount],
  ]
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

/** Today's calendar day in the organization's timezone (Y-m-d). */
export function todayIn(timeZone: string | undefined): string {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone })
  } catch {
    return new Date().toLocaleDateString('en-CA')
  }
}

/** A received date as a calendar day; timestamps are shown in the organization's timezone (Bangla with Latin digits). */
export function formatDay(value: string | null | undefined, timeZone: string | undefined): string {
  if (!value) return '—'
  const day = DATE.test(value) ? new Date(`${value}T00:00:00Z`) : new Date(value)
  if (Number.isNaN(day.getTime())) return value
  const { date } = currentI18n()
  try {
    return date(day, { dateStyle: 'medium', timeZone: DATE.test(value) ? 'UTC' : timeZone })
  } catch {
    return date(day, { dateStyle: 'medium' })
  }
}
