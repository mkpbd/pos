import { BULK_MAX, WEB_ORDER_ACTIONS, type QuickStep, WEB_ORDER_SORTS, type WebOrderSort, type BulkResult, type OnAccount, type PrintKind, type Shipment, type ShipmentEvent, type ShipmentEventInput, type ShipmentStatus, type StatusCounts, type WebOrder, type WebOrderAction, type WebOrderActorKind, type WebOrderPromotionKind, type WebOrderHistoryEntry, type WebOrderPayment, type WebOrdersListParams, type WebOrderSource, type WebOrderStatus, type OrderOrigin, type WebPaymentMethod, type WebPaymentStatus, type WebOrderRow } from '@/features/web-orders/api'
import { errorMessage, hasErrorMessage } from '@/i18n/api-errors'
import { en } from '@/i18n/en'
import { methodLabel } from '@/i18n/labels'
import type { AdminMessageKey, AdminTranslate } from '@/i18n/types'
import { createTranslator } from '@/lib/i18n/translate'
import { currentI18n, translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { compareDecimal, subtractDecimal } from '@/lib/money'
import { shiftDate, todayIn } from '@/features/promotions/report'

/*
 * BN2a: labels and messages are dictionary keys (`webOrders.*`), read in the language on screen
 * when the helper is called; the English texts are unchanged.
 */

/** Button label on the order page for each action. */
/** BD3: a pickup order is "collected", not "delivered". */
export function actionLabel(action: WebOrderAction, fulfilment?: string | null): string {
  if (action === 'deliver' && fulfilment === 'pickup') return translate('webOrders.action.collected')
  return translate(`webOrders.action.${action}`)
}

type BadgeVariant = 'warning' | 'success' | 'destructive' | 'info' | 'soft' | 'outline'

const ORDER_STATUS_VARIANT: Record<WebOrderStatus, BadgeVariant> = {
  pending_confirmation: 'warning',
  pending_payment: 'warning',
  confirmed: 'info',
  processing: 'soft',
  shipped: 'info',
  delivered: 'success',
  cancelled: 'destructive',
  failed: 'destructive',
}

/** Statuses offered in the list filter (`failed` is not used yet). */
export const FILTER_STATUSES: WebOrderStatus[] = ['pending_confirmation', 'pending_payment', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled']

const PAYMENT_STATUS_VARIANT: Record<WebPaymentStatus, BadgeVariant> = {
  unpaid: 'outline',
  partially_paid: 'info',
  paid: 'success',
  partially_refunded: 'warning',
  refunded: 'soft',
}

export const WEB_PAYMENT_METHODS: readonly WebPaymentMethod[] = ['cod', 'bank_transfer', 'on_account', 'bkash_manual', 'nagad_manual', 'rocket_manual']

const isPaymentMethod = (method: string): method is WebPaymentMethod => (WEB_PAYMENT_METHODS as readonly string[]).includes(method)

/** "bKash (Send Money)"; unknown codes from a newer server read as words. */
export function paymentMethodLabel(method: string, t: AdminTranslate = translate): string {
  return isPaymentMethod(method) ? t(`webOrders.method.${method}`) : method.replaceAll('_', ' ')
}

/** A recorded payment or refund's method: the server's label in English, the dictionary's in Bangla (cash, mobile banking… too). */
export function recordedMethodLabel(method: string, label: string | null | undefined): string {
  const i18n = currentI18n()
  if (i18n.locale === 'en') return label ?? method.replaceAll('_', ' ')
  return isPaymentMethod(method) ? paymentMethodLabel(method) : methodLabel(i18n.t, method)
}

/** The server's English label in English; the dictionary's in Bangla (the server labels are enum names). */
export function serverLabel(label: string | null | undefined, ours: string): string {
  return label && currentI18n().locale === 'en' ? label : ours
}

/** Unknown values from a newer server still render, just unstyled. BD3: a pickup order's `shipped` / `delivered` read "Ready for pickup" / "Collected". */
export function statusBadge(status: string, fulfilment?: string | null): { label: string; variant: BadgeVariant } {
  const variant = ORDER_STATUS_VARIANT[status as WebOrderStatus]
  if (!variant) return { label: status, variant: 'outline' }
  if (fulfilment === 'pickup' && status === 'shipped') return { label: translate('webOrders.status.ready_for_pickup'), variant }
  if (fulfilment === 'pickup' && status === 'delivered') return { label: translate('webOrders.status.collected'), variant }
  return { label: translate(`webOrders.status.${status as WebOrderStatus}`), variant }
}

const PROGRESS = ['placed', 'confirmed', 'processing', 'shipped', 'delivered'] as const
const PROGRESS_INDEX: Partial<Record<WebOrderStatus, number>> = { pending_confirmation: 0, pending_payment: 0, confirmed: 1, processing: 2, shipped: 3, delivered: 4 }

export type OrderProgressStep = { key: (typeof PROGRESS)[number]; label: string; state: 'done' | 'current' | 'todo'; at: string | null }

/** The steps of an order with the time each was reached (last time, when it went back and forth); null once cancelled or failed. */
export function orderProgress(order: Pick<WebOrder, 'status' | 'fulfilment' | 'placed_at' | 'history'>): OrderProgressStep[] | null {
  const current = PROGRESS_INDEX[order.status]
  if (current === undefined) return null
  return PROGRESS.map((key, i) => ({
    key,
    label: key === 'placed' ? translate('webOrders.progress.placed') : statusBadge(key, order.fulfilment).label,
    state: i < current ? 'done' : i === current ? 'current' : 'todo',
    at: i > current ? null : key === 'placed' ? order.placed_at : (order.history.findLast((h) => h.status === key)?.at ?? null),
  }))
}

export function paymentBadge(status: string, t: AdminTranslate = translate): { label: string; variant: BadgeVariant } {
  const variant = PAYMENT_STATUS_VARIANT[status as WebPaymentStatus]
  return variant ? { label: t(`webOrders.payment.${status as WebPaymentStatus}`), variant } : { label: status, variant: 'outline' }
}

/** The payment badge of an order. CT3: an unpaid order on account reads "Pays later" (nobody collects its money on delivery), unless it was cancelled. */
export function orderPaymentBadge(order: Pick<WebOrder, 'payment_status' | 'payment_method'> & { status?: WebOrder['status'] }, t: AdminTranslate = translate): { label: string; variant: BadgeVariant } {
  const paysLater = order.payment_method === 'on_account' && order.payment_status === 'unpaid' && order.status !== 'cancelled' && order.status !== 'failed'
  return paysLater ? { label: t('webOrders.payment.on_account'), variant: 'info' } : paymentBadge(order.payment_status, t)
}

/** CT3: "Pay by 5 Feb 2027", "Pay within 30 days of delivery"; `date` formats the day as the caller shows it. */
export function onAccountTerms(terms: OnAccount, date: (day: string) => string, t: AdminTranslate = translate): string {
  if (terms.due_date) return t('webOrders.onAccount.payBy', { date: date(terms.due_date) })
  return terms.credit_days > 0 ? t('webOrders.onAccount.payWithin', { count: terms.credit_days }) : t('webOrders.onAccount.payAtDelivery')
}

/**
 * Board tabs: every order, one per status, delivered COD orders whose cash the courier still owes,
 * and (BD1c) orders whose Send Money transaction ID waits to be checked.
 */
export type BoardTab = 'all' | WebOrderStatus | 'cod_unremitted' | 'payment_check'

export const BOARD_TABS: BoardTab[] = ['all', 'pending_confirmation', 'pending_payment', 'payment_check', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'cod_unremitted']

/** Tabs that are not a status but a cross-status filter; "All" does not add them up. */
const FILTER_TABS: readonly string[] = ['cod_unremitted', 'payment_check']

/**
 * BD1b: "Awaiting confirmation" only shows while orders wait for a call (or it is the open tab); stores that hold no orders never see it.
 * BD1c: "Payment to check" likewise only while transaction IDs wait.
 */
export function visibleBoardTabs(current: BoardTab, counts: StatusCounts | null): BoardTab[] {
  return BOARD_TABS.filter((t) => (t !== 'pending_confirmation' && t !== 'payment_check') || current === t || (counts?.[t] ?? 0) > 0)
}

export function boardTabLabel(tab: BoardTab): string {
  if (tab === 'all' || tab === 'cod_unremitted' || tab === 'payment_check' || tab === 'pending_payment') return translate(`webOrders.tab.${tab}`)
  return translate(`webOrders.status.${tab}`)
}

/** Count shown on a tab: "All" adds up the statuses; null when the server sends no counts for it. */
export function boardTabCount(tab: BoardTab, counts: StatusCounts | null): number | null {
  if (!counts) return null
  if (tab === 'all') {
    if (typeof counts.all === 'number') return counts.all
    const values = Object.entries(counts).filter(([k]) => !FILTER_TABS.includes(k)).map(([, v]) => v ?? 0)
    return values.length > 0 ? values.reduce((a, b) => a + b, 0) : null
  }
  if (tab === 'cod_unremitted' || tab === 'payment_check') return counts[tab] ?? null
  return counts[tab] ?? 0
}

export const PAGE_SIZE = 25

export type WebOrderFilters = {
  page: number
  tab: BoardTab
  courierId: string | null
  paymentMethod: WebPaymentMethod | null
  districtId: number | null
  search: string
  from: string
  to: string
  /** P2a: where the order was placed; absent = everywhere. */
  source?: WebOrderSource | null
  /** WO3: the list's order; absent = newest first. */
  sort?: WebOrderSort
  /** WO3: orders per page; absent = 25. */
  perPage?: PageSize
}

/** WO3: the page sizes offered. */
export const PAGE_SIZES = [25, 50, 100] as const
export type PageSize = (typeof PAGE_SIZES)[number]
const isPageSize = (n: number): n is PageSize => (PAGE_SIZES as readonly number[]).includes(n)
const isSort = (sort: string): sort is WebOrderSort => (WEB_ORDER_SORTS as readonly string[]).includes(sort)

export const ORDER_SOURCES: readonly WebOrderSource[] = ['storefront', 'landing_page', 'staff']

const isOrderSource = (source: string): source is WebOrderSource => (ORDER_SOURCES as readonly string[]).includes(source)

/** "Campaign page" / "Online store"; null for older orders without a source. */
export function orderSourceLabel(source: string | null | undefined): string | null {
  if (!source) return null
  return isOrderSource(source) ? translate(`webOrders.source.${source}`) : source.replaceAll('_', ' ')
}

/** "facebook / paid" from the order's tags; null without any. */
export function attributionSourceLabel(origin: OrderOrigin): string | null {
  const a = origin.attribution
  if (!a) return null
  const parts = [a.utm_source, a.utm_medium].map((v) => v?.trim()).filter(Boolean)
  return parts.length > 0 ? parts.join(' / ') : null
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** The board's tab and filters live in the URL so a filtered list survives reloads and back navigation. */
export function filtersFromSearchParams(params: URLSearchParams): WebOrderFilters {
  const status = params.get('status')
  const method = params.get('payment_method')
  const page = Number(params.get('page'))
  const district = Number(params.get('district_id'))
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const source = params.get('source')
  const sort = params.get('sort') ?? ''
  const perPage = Number(params.get('per_page'))
  const tab: BoardTab =
    params.get('cod_unremitted') === '1'
      ? 'cod_unremitted'
      : params.get('payment_check') === '1'
        ? 'payment_check'
        : status && (FILTER_STATUSES as string[]).includes(status)
          ? (status as WebOrderStatus)
          : 'all'
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    tab,
    courierId: params.get('courier_id') || null,
    paymentMethod: method && isPaymentMethod(method) ? method : null,
    districtId: Number.isInteger(district) && district > 0 ? district : null,
    search: params.get('search') ?? '',
    from: DATE.test(from) ? from : '',
    to: DATE.test(to) ? to : '',
    ...(source && isOrderSource(source) ? { source } : {}),
    ...(isSort(sort) && sort !== '-placed_at' ? { sort } : {}),
    ...(isPageSize(perPage) && perPage !== PAGE_SIZE ? { perPage } : {}),
  }
}

export function filtersToSearchParams(filters: WebOrderFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.tab === 'cod_unremitted') params.set('cod_unremitted', '1')
  else if (filters.tab === 'payment_check') params.set('payment_check', '1')
  else if (filters.tab !== 'all') params.set('status', filters.tab)
  if (filters.courierId) params.set('courier_id', filters.courierId)
  if (filters.paymentMethod) params.set('payment_method', filters.paymentMethod)
  if (filters.districtId) params.set('district_id', String(filters.districtId))
  if (filters.search) params.set('search', filters.search)
  if (filters.from) params.set('from', filters.from)
  if (filters.to) params.set('to', filters.to)
  if (filters.source) params.set('source', filters.source)
  if (filters.sort && filters.sort !== '-placed_at') params.set('sort', filters.sort)
  if (filters.perPage && filters.perPage !== PAGE_SIZE) params.set('per_page', String(filters.perPage))
  if (filters.page > 1) params.set('page', String(filters.page))
  return params
}

/** Whether anything besides the tab narrows the list (the tab counts follow these). */
export function hasFilters(filters: WebOrderFilters, search: string): boolean {
  return !!(filters.courierId || filters.paymentMethod || filters.districtId || filters.from || filters.to || filters.source || search)
}

/** GET /web-orders query for the filters; `search` is the debounced, trimmed term. */
export function toListParams(filters: WebOrderFilters, search: string): WebOrdersListParams {
  const params: WebOrdersListParams = { page: filters.page, per_page: filters.perPage ?? PAGE_SIZE }
  if (filters.tab === 'cod_unremitted') params.cod_unremitted = 1
  else if (filters.tab === 'payment_check') params.payment_check = 1
  else if (filters.tab !== 'all') params.status = filters.tab
  if (filters.courierId) params.courier_id = filters.courierId
  if (filters.paymentMethod) params.payment_method = filters.paymentMethod
  if (filters.districtId) params.district_id = filters.districtId
  if (search) params.search = search
  if (filters.from) params.date_from = filters.from
  if (filters.to) params.date_to = filters.to
  if (filters.source) params.source = filters.source
  if (filters.sort && filters.sort !== '-placed_at') params.sort = filters.sort
  return params
}

// ── WO3: date shortcuts ──────────────────────────────────────────────────────

export const DATE_PRESETS = ['today', 'yesterday', 'last7', 'thisMonth'] as const
export type DatePreset = (typeof DATE_PRESETS)[number]

/** The from / to dates (Y-m-d, the organization's calendar) of a shortcut. */
export function datePresetRange(preset: DatePreset, timeZone: string | undefined, now = new Date()): { from: string; to: string } {
  const today = todayIn(timeZone, now)
  if (preset === 'yesterday') {
    const day = shiftDate(today, -1)
    return { from: day, to: day }
  }
  if (preset === 'last7') return { from: shiftDate(today, -6), to: today }
  if (preset === 'thisMonth') return { from: `${today.slice(0, 8)}01`, to: today }
  return { from: today, to: today }
}

/** The shortcut the dates match, or null (none set, or other dates). */
export function matchingDatePreset(from: string, to: string, timeZone: string | undefined, now = new Date()): DatePreset | null {
  if (!from && !to) return null
  return DATE_PRESETS.find((p) => {
    const range = datePresetRange(p, timeZone, now)
    return range.from === from && range.to === to
  }) ?? null
}

// ── Bulk actions ─────────────────────────────────────────────────────────────

export function bulkErrorLabel(code: string | null | undefined, message?: string | null): string {
  if (code === 'INVALID_STATUS_TRANSITION') return translate('webOrders.bulk.notConfirmed')
  if (code === 'NOT_FOUND' || code === 'ORDER_NOT_FOUND') return translate('webOrders.bulk.notFound')
  return message || code || translate('webOrders.bulk.refused')
}

/** SHIP1: the selected orders a pickup request can take — processing orders delivered to an address. */
export function pickupRequestIds(selected: string[], rows: Pick<WebOrderRow, 'id' | 'status' | 'fulfilment'>[]): string[] {
  const ready = new Set(rows.filter((r) => r.status === 'processing' && r.fulfilment !== 'pickup').map((r) => r.id))
  return selected.filter((id) => ready.has(id))
}

/**
 * SHIP1: why an order of a pickup request was not sent. The courier's refusal (COURIER_API_ERROR)
 * and BOOKED_NOT_SHIPPED (with its consignment id) keep the server's words; in Bangla, other codes
 * come from the dictionary (BN4).
 */
export function courierBookingErrorLabel(code: string | null | undefined, message?: string | null): string {
  if (code === 'INVALID_STATUS_TRANSITION') return translate('webOrders.pickup.notProcessing')
  if (code === 'NOT_FOUND') return translate('webOrders.bulk.notFound')
  const i18n = currentI18n()
  if (code && code !== 'COURIER_API_ERROR' && code !== 'BOOKED_NOT_SHIPPED' && i18n.locale !== 'en' && hasErrorMessage(code)) return i18n.t(`errors.${code}` as AdminMessageKey)
  return message || code || translate('webOrders.bulk.refused')
}

/** WO1: what a row's menu offers, from its status and payment (the server checks again). */
export type RowChange = 'process' | 'back_to_pending' | 'cancel' | 'delete'

const CANCELLABLE: WebOrderStatus[] = ['pending_payment', 'pending_confirmation', 'confirmed', 'processing']

export function rowChanges(row: Pick<WebOrderRow, 'status' | 'payment_status'>): RowChange[] {
  const out: RowChange[] = []
  if (row.status === 'confirmed') out.push('process')
  if (row.status === 'confirmed' || row.status === 'processing') out.push('back_to_pending')
  // A paid order is cancelled with its refund on its page.
  if (row.payment_status === 'unpaid' && CANCELLABLE.includes(row.status)) out.push('cancel')
  if (row.status === 'cancelled') out.push('delete')
  return out
}

/** WO1: the selected orders a bulk step can take. */
export function changeableIds(selected: string[], rows: Pick<WebOrderRow, 'id' | 'status' | 'payment_status'>[], change: RowChange): string[] {
  const fit = new Set(rows.filter((r) => rowChanges(r).includes(change)).map((r) => r.id))
  return selected.filter((id) => fit.has(id))
}

// ── WO2: a row's menu of steps ───────────────────────────────────────────────

/** A step in a row's menu: the order page's actions, plus `edit` (web_orders.edit). */
export type MenuStep = WebOrderAction | 'edit'
export type MenuEntry = { step: MenuStep; blocked: string | null }

/** Where each status stands on the way to delivery (-1 = off the way). */
const STAGE: Record<WebOrderStatus, number> = { pending_payment: 0, pending_confirmation: 0, confirmed: 1, processing: 2, shipped: 3, delivered: 4, cancelled: -1, failed: -1 }
/** The status each main step starts from. */
const STEP_STAGE: Partial<Record<WebOrderAction, number>> = { process: 1, ship: 2, ready: 2, deliver: 3, deliver_direct: 2 }

type MenuOrder = Pick<WebOrder, 'status' | 'fulfilment' | 'allowed_actions' | 'payment_status'>

function notYet(order: MenuOrder): string {
  if (order.status === 'pending_payment') return translate('webOrders.why.awaitingPayment')
  if (order.status === 'pending_confirmation') return translate('webOrders.why.confirmFirst')
  if (order.status === 'confirmed') return translate('webOrders.why.processFirst')
  return translate(order.fulfilment === 'pickup' ? 'webOrders.why.readyFirst' : 'webOrders.why.shipFirst')
}

function cancelBlocked(order: MenuOrder, canRefund: boolean): string {
  if (order.status === 'shipped') return translate('webOrders.why.shipped')
  if (order.payment_status !== 'unpaid' && !canRefund) return translate('webOrders.why.refundPermission')
  return translate('webOrders.why.notNow')
}

/**
 * WO2: the steps a row's menu offers for an order (its full view): the ones the server allows, and
 * while the order is still on its way, the main steps it has not reached (greyed, with the reason).
 */
export function orderMenuSteps(order: MenuOrder, can: { manage: boolean; edit: boolean; refund: boolean }): MenuEntry[] {
  const out: MenuEntry[] = []
  const stage = STAGE[order.status]
  const open = stage >= 0 && stage < 4
  if (can.manage) {
    for (const step of WEB_ORDER_ACTIONS) {
      if (step === (order.fulfilment === 'pickup' ? 'ship' : 'ready')) continue
      // WO4: a pickup order is collected at its pickup point, never handed over by the store's rider.
      if (step === 'deliver_direct' && order.fulfilment === 'pickup') continue
      if (order.allowed_actions.includes(step)) out.push({ step, blocked: null })
      else if (!open) continue
      else if (STEP_STAGE[step] !== undefined && stage < STEP_STAGE[step]!) out.push({ step, blocked: notYet(order) })
      else if (step === 'deliver' && order.status === 'shipped') out.push({ step, blocked: translate('webOrders.why.parcelBack') })
      else if (step === 'cancel') out.push({ step, blocked: cancelBlocked(order, can.refund) })
    }
  }
  if (can.edit) {
    if (order.allowed_actions.includes('edit')) out.push({ step: 'edit', blocked: null })
    else if (open) out.push({ step: 'edit', blocked: translate('webOrders.why.edit') })
  }
  return out
}

/** WO2: the selected orders each bulk step can take, from the rows on the page. */
export function bulkStepIds(selected: string[], rows: Pick<WebOrderRow, 'id' | 'status' | 'payment_status' | 'fulfilment'>[]) {
  return {
    confirm: selected.filter((id) => rows.some((r) => r.id === id && r.status === 'pending_confirmation')),
    process: changeableIds(selected, rows, 'process'),
    pickup: pickupRequestIds(selected, rows),
    back_to_pending: changeableIds(selected, rows, 'back_to_pending'),
    cancel: changeableIds(selected, rows, 'cancel'),
    // WO4: shipped / delivered / delivered without a courier / delete for good.
    ship: selected.filter((id) => rows.some((r) => r.id === id && r.status === 'processing' && r.fulfilment !== 'pickup')),
    deliver: selected.filter((id) => rows.some((r) => r.id === id && r.status === 'shipped')),
    deliver_direct: selected.filter((id) => rows.some((r) => r.id === id && r.status === 'processing' && r.fulfilment !== 'pickup')),
    delete: changeableIds(selected, rows, 'delete'),
  }
}

/**
 * WO4: the one-click buttons on a list row: the order's next main step(s) — confirm, start
 * processing, ship or deliver without a courier (delivery orders), mark delivered / collected, and
 * delete for good (cancelled). The server checks each again.
 */
export function rowQuickSteps(row: Pick<WebOrderRow, 'status' | 'fulfilment'>): QuickStep[] {
  switch (row.status) {
    case 'pending_confirmation':
      return ['confirm']
    case 'confirmed':
      return ['process']
    case 'processing':
      return row.fulfilment === 'pickup' ? [] : ['ship', 'deliver_direct']
    case 'shipped':
      return ['deliver']
    case 'cancelled':
      return ['delete']
    default:
      return []
  }
}

/** WO1: why an order of a bulk cancel / back to pending was not changed. */
export function bulkChangeErrorLabel(code: string | null | undefined, message?: string | null): string {
  if (code === 'INVALID_STATUS_TRANSITION') return translate('webOrders.bulk.wrongStatus')
  if (code === 'ORDER_PAID') return translate('webOrders.bulk.paid')
  if (code === 'PICKUP_ORDER') return translate('webOrders.bulk.pickupOrder')
  if (code === 'ORDER_HAS_HISTORY') return translate('webOrders.bulk.hasHistory')
  if (code === 'NOT_FOUND' || code === 'ORDER_NOT_FOUND') return translate('webOrders.bulk.notFound')
  return message || code || translate('webOrders.bulk.refused')
}

export function bulkSummary(results: BulkResult[]): string {
  const done = results.filter((r) => r.ok).length
  const refused = results.length - done
  return refused === 0 ? translate('webOrders.bulk.processed', { count: done }) : translate('webOrders.bulk.processedSome', { count: done, refused })
}

// ── Shipments ────────────────────────────────────────────────────────────────

const SHIPMENT_STATUS_VARIANT: Record<ShipmentStatus, BadgeVariant> = {
  handed_over: 'info',
  in_transit: 'soft',
  delivered: 'success',
  returned: 'destructive',
}

export function shipmentBadge(status: string): { label: string; variant: BadgeVariant } {
  const variant = SHIPMENT_STATUS_VARIANT[status as ShipmentStatus]
  return variant ? { label: translate(`webOrders.shipment.${status as ShipmentStatus}`), variant } : { label: status, variant: 'outline' }
}

/** Updates staff can record next; none once the parcel is delivered or back with the sender. */
export function nextShipmentEvents(shipment: Pick<Shipment, 'status'>): ShipmentEventInput['status'][] {
  return shipment.status === 'handed_over' || shipment.status === 'in_transit' ? ['in_transit', 'delivered', 'returned'] : []
}

export function eventActor(event: ShipmentEvent): string | null {
  const by = event.recorded_by ?? event.created_by
  if (!by) return null
  return typeof by === 'string' ? by : by.name
}

/** Only http(s) links are rendered; anything else is shown as text. */
export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

// ── Printing ─────────────────────────────────────────────────────────────────

/** The printed sheets keep English until BN4 (receipts and slips have their own language logic). */
export const PRINT_KIND_LABELS: Record<PrintKind, string> = { packing_slip: 'Packing slip', invoice: 'Invoice' }

/** The printed sheets' words: English until BN4 gives printed documents their own language. */
export const printedText: AdminTranslate = createTranslator(en, en, { locale: 'en', banglaDigits: false })

/** Print view address for orders; ids are comma-separated in the admin URL. */
export function printPath(ids: string[], kind: PrintKind): string {
  return `/web-orders/print?${new URLSearchParams({ ids: ids.join(','), kind }).toString()}`
}

export function printParams(params: URLSearchParams): { ids: string[]; kind: PrintKind } {
  const ids = [...new Set((params.get('ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean))].slice(0, BULK_MAX)
  return { ids, kind: params.get('kind') === 'invoice' ? 'invoice' : 'packing_slip' }
}

/** Dates are shown in the organization's timezone, not the browser's; Bangla keeps Latin digits (BN2a). */
export function formatDateTime(iso: string | null | undefined, timeZone: string | undefined, printed = false): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const dateTime = printed ? (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleString(undefined, o) : currentI18n().dateTime
  try {
    return dateTime(date, { timeZone, dateStyle: 'medium', timeStyle: 'short' })
  } catch {
    return dateTime(date, { dateStyle: 'medium', timeStyle: 'short' })
  }
}

const ACTOR_KINDS: readonly string[] = ['staff', 'customer', 'system'] satisfies WebOrderActorKind[]

/** The kind of actor, or null when an older server does not say (system or customer). */
export function historyActorKind(entry: WebOrderHistoryEntry): WebOrderActorKind | null {
  if (typeof entry.actor === 'string' && ACTOR_KINDS.includes(entry.actor)) return entry.actor
  if (entry.actor_type && ACTOR_KINDS.includes(entry.actor_type)) return entry.actor_type
  return entry.actor && typeof entry.actor === 'object' ? 'staff' : null
}

export function historyActor(entry: WebOrderHistoryEntry): string {
  const staffName = entry.actor_name ?? (entry.actor && typeof entry.actor === 'object' ? entry.actor.name : null)
  switch (historyActorKind(entry)) {
    case 'customer':
      return translate('webOrders.actor.customer')
    case 'system':
      return translate('webOrders.actor.system')
    case 'staff':
      return staffName ?? translate('webOrders.actor.staff')
    default:
      return staffName ?? translate('webOrders.actor.unknown')
  }
}

/** Whether the customer cancelled the order themselves from their account (E9). */
export function isCustomerCancellation(entry: WebOrderHistoryEntry): boolean {
  return entry.status === 'cancelled' && historyActorKind(entry) === 'customer'
}

/** Heading of a history entry; a self-service cancellation says so. */
export function historyLabel(entry: WebOrderHistoryEntry): string {
  if (isCustomerCancellation(entry)) return translate('webOrders.history.cancelledByCustomer')
  return serverLabel(entry.label, statusBadge(entry.status).label)
}

/** The cancellation entry made by the customer, if the order was cancelled from their account. */
export function customerCancellation(order: Pick<WebOrder, 'status' | 'history'>): WebOrderHistoryEntry | null {
  if (order.status !== 'cancelled') return null
  return order.history.findLast(isCustomerCancellation) ?? null
}

export function paymentRecorder(payment: WebOrderPayment): string {
  const by = payment.recorded_by
  if (!by) return '—'
  return typeof by === 'string' ? by : (by.name ?? '—')
}

export function etaLabel(min: number | null, max: number | null): string | null {
  if (min === null || max === null) return null
  if (min === max) return translate('webOrders.eta.days', { count: min })
  return translate('webOrders.eta.range', { min, max })
}

const ACTION_ERRORS = ['INVALID_STATUS_TRANSITION', 'ORDER_PAID', 'ORDER_ALREADY_PAID', 'SHIPMENT_NOT_FOUND'] as const
type ActionErrorCode = (typeof ACTION_ERRORS)[number]
const isActionError = (code: string): code is ActionErrorCode => (ACTION_ERRORS as readonly string[]).includes(code)

/** Message for a refused action; stale-order codes get a plain explanation. */
export function actionErrorMessage(error: unknown): string {
  if (error instanceof ApiError && isActionError(error.code)) return translate(`webOrders.actionError.${error.code}`)
  return errorMessage(error)
}

/** Whether a refused action means the dialog's premise is gone (close it and show the fresh order). */
export function isStaleOrderError(error: unknown): boolean {
  return error instanceof ApiError && isActionError(error.code)
}

const PROMOTION_KINDS: readonly string[] = ['product', 'order', 'shipping'] satisfies WebOrderPromotionKind[]

export function promotionKindLabel(kind: string, t: AdminTranslate = translate): string {
  return PROMOTION_KINDS.includes(kind) ? t(`webOrders.promotion.${kind as WebOrderPromotionKind}`) : kind
}

/**
 * What cancelling a paid order refunds (E11): everything paid that has not been refunded yet,
 * as a 2-decimal string; null for unpaid orders or when nothing is left to refund.
 */
export function cancelRefundDue(order: Pick<WebOrder, 'payment_status' | 'total' | 'paid_total' | 'refunded_total' | 'cancel_refund_amount'>): string | null {
  const positive = (amount: string) => (amount.startsWith('-') || compareDecimal(amount, '0') === 0 ? null : amount)
  // The server's figure wins; older payloads fall back to paid − refunded.
  if (order.cancel_refund_amount !== undefined) return order.cancel_refund_amount === null ? null : positive(order.cancel_refund_amount)
  if (order.payment_status !== 'paid' && order.payment_status !== 'partially_refunded' && order.payment_status !== 'partially_paid') return null
  return positive(subtractDecimal(order.paid_total ?? order.total, order.refunded_total ?? '0', 2))
}

const REFUND_BLOCKERS = ['REFUND_REQUIRED', 'CASH_SESSION_REQUIRED', 'INSUFFICIENT_CASH'] as const
type RefundBlockerCode = (typeof REFUND_BLOCKERS)[number]

/** A refused paid-order cancel the user can fix inside the dialog (choose a method, open a session…). */
export function refundBlocker(error: unknown): { code: string; message: string } | null {
  if (!(error instanceof ApiError) || !(REFUND_BLOCKERS as readonly string[]).includes(error.code)) return null
  return { code: error.code, message: translate(`webOrders.refundBlocker.${error.code as RefundBlockerCode}`) }
}
