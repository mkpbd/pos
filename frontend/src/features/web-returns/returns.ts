import {
  WEB_REFUND_METHODS,
  WEB_RETURN_ACTIONS,
  WEB_RETURN_REASONS,
  WEB_RETURN_SORTS,
  WEB_RETURN_STATUSES,
  type WebRefundMethod,
  type WebReturn,
  type WebReturnAction,
  type WebReturnHistoryEntry,
  type WebReturnLine,
  type WebReturnReason,
  type BulkReturnStep,
  type WebReturnRow,
  type WebReturnSort,
  type WebReturnsListParams,
  type WebReturnStatus,
  type WebReturnStatusCounts,
} from '@/features/web-returns/api'
import type { WebOrder, WebOrderLine } from '@/features/web-orders/api'
import { PAGE_SIZES, serverLabel, type PageSize } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { compareDecimal, isZeroDecimal, MONEY_PATTERN, trimDecimal } from '@/lib/money'

/* BN2a: labels and messages are dictionary keys (`webReturns.*`), read in the language on screen. */

type BadgeVariant = 'warning' | 'success' | 'destructive' | 'info' | 'soft' | 'outline'

const RETURN_STATUS_VARIANT: Record<WebReturnStatus, BadgeVariant> = {
  requested: 'warning',
  approved: 'info',
  received: 'soft',
  refunded: 'success',
  rejected: 'destructive',
  cancelled: 'outline',
}

export function returnStatusBadge(status: string, label?: string | null): { label: string; variant: BadgeVariant } {
  const variant = RETURN_STATUS_VARIANT[status as WebReturnStatus]
  const ours = variant ? translate(`webReturns.status.${status as WebReturnStatus}`) : status
  return { label: serverLabel(label, ours), variant: variant ?? 'outline' }
}

const REASONS: readonly string[] = WEB_RETURN_REASONS

/** "Damaged", "Wrong item"…; unknown codes read as words. */
export function reasonName(code: string): string {
  return REASONS.includes(code) ? translate(`webReturns.reason.${code as WebReturnReason}`) : code.replaceAll('_', ' ')
}

export function reasonLabel(code: string, label?: string | null): string {
  return serverLabel(label, reasonName(code))
}

/** "Cash", "Bank transfer", "Mobile banking". */
export function refundMethodName(method: WebRefundMethod): string {
  return translate(`webReturns.refundMethod.${method}`)
}

export function refundMethodLabel(method: string | null | undefined, label?: string | null): string {
  if (!method) return '—'
  const ours = (WEB_REFUND_METHODS as readonly string[]).includes(method) ? refundMethodName(method as WebRefundMethod) : method.replaceAll('_', ' ')
  return serverLabel(label, ours)
}

export function returnActionLabel(action: WebReturnAction): string {
  return translate(`webReturns.action.${action}`)
}

/** Steps each status allows when the server does not list them. */
const ACTIONS_BY_STATUS: Record<WebReturnStatus, WebReturnAction[]> = {
  requested: ['approve', 'reject'],
  approved: ['receive'],
  received: ['refund'],
  refunded: [],
  rejected: [],
  cancelled: [],
}

/** Steps to offer, in order: the server's `allowed_actions`, else what the status allows. */
export function returnActions(ret: Pick<WebReturn, 'status' | 'allowed_actions'>): WebReturnAction[] {
  const allowed = ret.allowed_actions ?? ACTIONS_BY_STATUS[ret.status] ?? []
  return WEB_RETURN_ACTIONS.filter((a) => allowed.includes(a))
}

export function customerName(row: Pick<WebReturnRow, 'customer_name' | 'customer' | 'contact_name'>): string | null {
  if (row.customer_name) return row.customer_name
  if (row.customer) return typeof row.customer === 'string' ? row.customer : row.customer.name
  return row.contact_name ?? null
}

export function lineName(line: Pick<WebReturnLine, 'product_name' | 'variant_name'>): string {
  return line.variant_name ? `${line.product_name} — ${line.variant_name}` : line.product_name
}

export function historyActor(entry: WebReturnHistoryEntry): string {
  if (entry.actor_name) return entry.actor_name
  if (entry.actor && typeof entry.actor === 'object') return entry.actor.name ?? translate('webOrders.actor.staff')
  const kind = typeof entry.actor === 'string' ? entry.actor : entry.actor_type
  if (kind === 'customer') return translate('webOrders.actor.customer')
  if (kind === 'system') return translate('webOrders.actor.system')
  if (kind === 'staff') return translate('webOrders.actor.staff')
  return '—'
}

/** Cap for the delivery refund at approval: the order's delivery charge. */
export function shippingCap(ret: Pick<WebReturn, 'order' | 'order_shipping_total'>): string | null {
  return ret.order.shipping_total ?? ret.order_shipping_total ?? null
}

/** What a line may be approved up to: what was asked for. */
export function approvableQuantity(line: Pick<WebReturnLine, 'quantity' | 'requested_quantity'>): string {
  return trimQuantity(line.requested_quantity ?? line.quantity)
}

// ── List filters ─────────────────────────────────────────────────────────────

export type ReturnTab = 'all' | WebReturnStatus
export const RETURN_TABS: ReturnTab[] = ['all', ...WEB_RETURN_STATUSES]

export function tabLabel(tab: ReturnTab): string {
  return tab === 'all' ? translate('webOrders.tab.all') : translate(`webReturns.status.${tab}`)
}

/** Count shown on a tab; null when the server sends no counts. */
export function tabCount(tab: ReturnTab, counts: WebReturnStatusCounts | null): number | null {
  if (!counts) return null
  if (tab === 'all') {
    if (typeof counts.all === 'number') return counts.all
    const values = WEB_RETURN_STATUSES.map((s) => counts[s] ?? 0)
    return values.reduce((a, b) => a + b, 0)
  }
  return counts[tab] ?? 0
}

export const PAGE_SIZE = 25

export type ReturnRequester = 'customer' | 'staff'

export type ReturnFilters = {
  page: number
  tab: ReturnTab
  search: string
  /** WR1: absent = any. */
  reason?: WebReturnReason
  requestedBy?: ReturnRequester
  from?: string
  to?: string
  sort?: WebReturnSort
  perPage?: PageSize
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const isOneOf = <T extends string>(list: readonly T[], value: string | null): value is T => value !== null && (list as readonly string[]).includes(value)

export function returnFiltersFromSearchParams(params: URLSearchParams): ReturnFilters {
  const status = params.get('status')
  const page = Number(params.get('page'))
  const reason = params.get('reason')
  const by = params.get('requested_by')
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const sort = params.get('sort')
  const perPage = Number(params.get('per_page'))
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    tab: status && (WEB_RETURN_STATUSES as readonly string[]).includes(status) ? (status as WebReturnStatus) : 'all',
    search: params.get('search') ?? '',
    ...(isOneOf(WEB_RETURN_REASONS, reason) ? { reason } : {}),
    ...(by === 'customer' || by === 'staff' ? { requestedBy: by } : {}),
    ...(DATE.test(from) ? { from } : {}),
    ...(DATE.test(to) ? { to } : {}),
    ...(isOneOf(WEB_RETURN_SORTS, sort) && sort !== '-created_at' ? { sort } : {}),
    ...((PAGE_SIZES as readonly number[]).includes(perPage) && perPage !== PAGE_SIZE ? { perPage: perPage as PageSize } : {}),
  }
}

export function returnFiltersToSearchParams(filters: ReturnFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.tab !== 'all') params.set('status', filters.tab)
  if (filters.search) params.set('search', filters.search)
  if (filters.reason) params.set('reason', filters.reason)
  if (filters.requestedBy) params.set('requested_by', filters.requestedBy)
  if (filters.from) params.set('from', filters.from)
  if (filters.to) params.set('to', filters.to)
  if (filters.sort && filters.sort !== '-created_at') params.set('sort', filters.sort)
  if (filters.perPage && filters.perPage !== PAGE_SIZE) params.set('per_page', String(filters.perPage))
  if (filters.page > 1) params.set('page', String(filters.page))
  return params
}

/** Whether anything besides the tab and sort narrows the list. */
export function hasReturnFilters(filters: ReturnFilters, search: string): boolean {
  return !!(search || filters.reason || filters.requestedBy || filters.from || filters.to)
}

export function toReturnListParams(filters: ReturnFilters, search: string): WebReturnsListParams {
  const params: WebReturnsListParams = { page: filters.page, per_page: filters.perPage ?? PAGE_SIZE }
  if (filters.tab !== 'all') params.status = filters.tab
  if (search) params.search = search
  if (filters.reason) params.reason_code = filters.reason
  if (filters.requestedBy) params.requested_by = filters.requestedBy
  if (filters.from) params.date_from = filters.from
  if (filters.to) params.date_to = filters.to
  if (filters.sort && filters.sort !== '-created_at') params.sort = filters.sort
  return params
}

// ── WR1: waiting time ────────────────────────────────────────────────────────

/** Whole days a return has waited in its step (null when it waits on nobody). */
export function waitingDays(since: string | null | undefined, now = new Date()): number | null {
  if (!since) return null
  const ms = now.getTime() - new Date(since).getTime()
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 86_400_000)) : null
}

/** "Waiting today" / "Waiting 4 days"; amber from 3 days, red from 7. */
export function waitingBadge(since: string | null | undefined, now = new Date()): { label: string; variant: 'outline' | 'warning' | 'destructive' } | null {
  const days = waitingDays(since, now)
  if (days === null) return null
  return {
    label: days === 0 ? translate('webReturns.waiting.today') : translate('webReturns.waiting.days', { count: days }),
    variant: days >= 7 ? 'destructive' : days >= 3 ? 'warning' : 'outline',
  }
}

// ── Quantities and amounts ───────────────────────────────────────────────────

const WHOLE = /^\d+$/

/** Error for a return quantity (whole units, 0…max), or null when valid. */
export function quantityError(value: string, max: string, allowZero = true): string | null {
  const v = value.trim()
  if (!WHOLE.test(v)) return translate('webReturns.error.whole')
  if (!allowZero && isZeroDecimal(v)) return translate('webReturns.error.atLeastOne')
  if (compareDecimal(v, max) > 0) return translate('webReturns.error.atMost', { max: trimQuantity(max) })
  return null
}

/** "2.000" → "2" (quantities come as NUMERIC strings). */
export function trimQuantity(value: string | null | undefined): string {
  return trimDecimal(value) || '0'
}

/** Error for the optional delivery refund (0…cap, 2 decimals), or null. */
export function shippingRefundError(value: string, cap: string | null | undefined): string | null {
  const v = value.trim()
  if (v === '') return null
  if (!MONEY_PATTERN.test(v)) return translate('webReturns.error.amount')
  if (cap && compareDecimal(v, cap) > 0) return translate('webReturns.error.overShipping', { cap })
  return null
}

/** Body for approve: `lines` only when a quantity was reduced; `shipping_refund` only when non-zero. */
export function approveBody(ret: Pick<WebReturn, 'lines'>, quantities: Record<string, string>, shippingRefund: string, note: string) {
  const changed = ret.lines.some((l) => compareDecimal(quantities[l.order_line_id] ?? approvableQuantity(l), approvableQuantity(l)) !== 0)
  const body: { lines?: { order_line_id: string; quantity: string }[]; shipping_refund?: string; note?: string } = {}
  if (changed) body.lines = ret.lines.map((l) => ({ order_line_id: l.order_line_id, quantity: (quantities[l.order_line_id] ?? approvableQuantity(l)).trim() }))
  if (shippingRefund.trim() && !isZeroDecimal(shippingRefund)) body.shipping_refund = shippingRefund.trim()
  if (note.trim()) body.note = note.trim()
  return body
}

// ── Errors ───────────────────────────────────────────────────────────────────

const NOT_ALLOWED_REASONS = ['window_closed', 'not_delivered', 'not_paid', 'returns_disabled'] as const
const ERRORS = ['INVALID_STATUS_TRANSITION', 'QUANTITY_EXCEEDS_RETURNABLE'] as const

/** Message for a refused step or create. */
export function returnErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'RETURN_NOT_ALLOWED') {
      const reason = typeof error.details.reason === 'string' ? error.details.reason : ''
      return (NOT_ALLOWED_REASONS as readonly string[]).includes(reason) ? translate(`webReturns.notAllowed.${reason as (typeof NOT_ALLOWED_REASONS)[number]}`) : errorMessage(error)
    }
    if ((ERRORS as readonly string[]).includes(error.code)) return translate(`webReturns.error.${error.code as (typeof ERRORS)[number]}`)
  }
  return errorMessage(error)
}

/** Whether the dialog's premise is gone (close it and show the fresh return). */
export function isStaleReturnError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'INVALID_STATUS_TRANSITION'
}

// ── Creating a return on a web order ─────────────────────────────────────────

export type ReturnableLine = WebOrderLine & { id: string; max: string }

/** Lines that can still be returned: they carry an id and a quantity left. */
export function returnableLines(order: Pick<WebOrder, 'lines'>): ReturnableLine[] {
  return order.lines
    .filter((l): l is WebOrderLine & { id: string } => !!l.id)
    .map((l) => ({ ...l, max: trimQuantity(l.returnable_quantity ?? l.quantity) }))
    .filter((l) => !isZeroDecimal(l.max))
}

/** Whether customers can no longer return the order (window closed or returns off): staff then need the override. */
export function returnsClosed(order: Pick<WebOrder, 'return_window_open' | 'return_deadline'>, now = new Date()): boolean {
  return order.return_window_open === false || windowClosed(order.return_deadline, now)
}

/** Whether the customer return window has closed (staff then need the override). */
export function windowClosed(deadline: string | null | undefined, now = new Date()): boolean {
  if (!deadline) return false
  const at = new Date(deadline)
  return !Number.isNaN(at.getTime()) && at.getTime() < now.getTime()
}

/** " · Nadia" after a time, when the person is known. */
export function by(person: { name: string | null } | null | undefined): string {
  return person?.name ? ` · ${person.name}` : ''
}

/** WR1: the ids among the selected rows each bulk step can take. */
export function bulkReturnIds(selected: string[], rows: Pick<WebReturnRow, 'id' | 'status'>[]): Record<BulkReturnStep, string[]> {
  const chosen = rows.filter((r) => selected.includes(r.id))
  return {
    approve: chosen.filter((r) => r.status === 'requested').map((r) => r.id),
    receive: chosen.filter((r) => r.status === 'approved').map((r) => r.id),
  }
}
