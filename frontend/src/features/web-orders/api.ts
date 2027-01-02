import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import type { Mushak } from '@/features/sales/api'
import type { OrderReturnSummary } from '@/features/web-returns/api'
import type { OrderRisk, PhoneReport } from '@/features/web-orders/risk'
import type { OrderEdit } from '@/features/web-orders/order-entry-api'
import type { PaymentClaim, PaymentDue } from '@/features/web-orders/payment-claims-api'

/** BD1b: `pending_confirmation` = a cash-on-delivery order held until staff call the customer. */
export type WebOrderStatus = 'pending_confirmation' | 'pending_payment' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'failed'
/** BD1c: `partially_paid` = an advance (e.g. the delivery charge) is paid, the rest is due on delivery. */
export type WebPaymentStatus = 'unpaid' | 'partially_paid' | 'paid' | 'partially_refunded' | 'refunded'
/** BD1c: `*_manual` = bKash / Nagad / Rocket "Send Money" checked by staff from the shopper's transaction ID. */
export type WebPaymentMethod = 'cod' | 'bank_transfer' | 'on_account' | 'bkash_manual' | 'nagad_manual' | 'rocket_manual'

/** Staff actions, in the order they are offered; the server decides which apply (`allowed_actions`). BD1b: `confirm` after a call; BD3: `ready` (ready for pickup) instead of `ship` for a pickup order. WO1: `back_to_pending` (confirmed / processing → awaiting confirmation). WO4: `deliver_direct` (processing → delivered without a courier: own rider or at the shop). */
export const WEB_ORDER_ACTIONS = ['confirm', 'confirm_payment', 'process', 'ship', 'ready', 'deliver', 'deliver_direct', 'record_cod_payment', 'back_to_pending', 'cancel'] as const

/** BD3: delivered to an address, or collected at a pickup point (click & collect). */
export type WebOrderFulfilment = 'delivery' | 'pickup'
export type WebOrderAction = (typeof WEB_ORDER_ACTIONS)[number]

/** Where the order was placed (P2a): the shop's cart checkout or a campaign page's order form; BD1b: `staff` = entered by staff. */
export type WebOrderSource = 'storefront' | 'landing_page' | 'staff'

/** Campaign tags the shopper arrived with (P2a §3); keys are omitted when unknown. */
export type OrderAttribution = {
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  utm_content?: string | null
  utm_term?: string | null
  short_link?: string | null
  landing_path?: string | null
  referrer_host?: string | null
  first_seen_at?: string | null
  /** B15: the store builder page (and section) the shopper came through. */
  builder?: { document_id: string; node_id?: string | null; device?: 'desktop' | 'tablet' | 'mobile' | null } | null
}

/** Source, tags and campaign of an order (P2a); absent on servers before P2a. */
export type OrderOrigin = {
  source?: WebOrderSource | null
  attribution?: OrderAttribution | null
  campaign?: { id: string; name: string } | null
}

export type WebOrderRow = OrderOrigin & {
  id: string
  number: string
  placed_at: string
  status: WebOrderStatus
  payment_status: WebPaymentStatus
  payment_method: WebPaymentMethod
  contact_name: string
  contact_phone: string | null
  total: string
  currency: string
  item_count: number
  /** Courier of the order's shipment (E10a), when shipped. */
  courier_name?: string | null
  tracking_number?: string | null
  district?: string | null
  /** BD3: `pickup` with the pickup point's name; absent (older servers) = delivery. */
  fulfilment?: WebOrderFulfilment
  pickup_point_name?: string | null
  shipment_status?: ShipmentStatus | null
  /** BD1b: the contact number's delivery record and block. */
  risk?: OrderRisk | null
  /** BD1b: where a staff-entered order was taken (phone, facebook…); null for shop orders. */
  channel?: string | null
  /** BD1c: `submitted` while a Send Money transaction ID waits for staff to check it. */
  payment_claim_status?: 'submitted' | null
}

export type WebOrderLine = {
  /** Order line id (E10b; needed to return the line). */
  id?: string
  /** BD1b: the variant ordered (the edit form starts from it). */
  variant_id?: string | null
  product_name: string
  variant_name: string | null
  sku: string | null
  image_url: string | null
  quantity: string
  unit_price: string
  line_total: string
  product_url?: string | null
  /** Product offer plus this line's share of the order discount (E8b). */
  discount_amount?: string
  /** What can still be returned (E10b): quantity minus open and completed returns. */
  returnable_quantity?: string
}

export type WebOrderPromotionKind = 'product' | 'order' | 'shipping'
/** A promotion snapshot on the order (E8b). */
export type WebOrderPromotion = { promotion_id?: string | null; name: string; kind: WebOrderPromotionKind; amount: string }

export type WebOrderAddress = {
  recipient_name: string
  phone: string | null
  division: string | null
  district: string | null
  area: string | null
  address_line: string
  postcode: string | null
  /** BD1b: geography ids (the edit form starts from them). */
  division_id?: number | null
  district_id?: number | null
  /** BD2a: the delivery area chosen from the district's areas (its name is in `area`). */
  area_id?: string | null
}

/** Who made a status change (E9): staff, the signed-in customer (self-service cancel) or the system. */
export type WebOrderActorKind = 'staff' | 'customer' | 'system'

/**
 * One status change. `actor` is the staff user, or — from E9 — may be the kind of actor;
 * `actor_type` carries the kind next to a staff object. Neither = the system or the customer (E8a).
 */
export type WebOrderHistoryEntry = {
  status: WebOrderStatus
  label: string
  at: string
  from?: WebOrderStatus | null
  note?: string | null
  actor?: { id: string; name: string | null } | WebOrderActorKind | null
  actor_type?: WebOrderActorKind | null
  actor_name?: string | null
}

export type WebOrderPayment = {
  /** `out` for a refund booked on a return (E10b). */
  direction?: 'in' | 'out'
  method: string
  method_label?: string
  amount: string
  reference: string | null
  recorded_at: string
  recorded_by: string | { id: string; name: string | null } | null
}

export type WebOrder = OrderOrigin & {
  id: string
  number: string
  status: WebOrderStatus
  status_label: string
  payment_status: WebPaymentStatus
  payment_method: WebPaymentMethod
  payment_method_label: string
  payment_instructions: string | null
  placed_at: string
  expires_at: string | null
  contact: { name: string; email: string | null; phone: string | null }
  /** null for a pickup order (BD3). */
  shipping_address: WebOrderAddress | null
  /** BD3: `pickup` = collected at `pickup_point` (`ready_at` once marked ready); absent (older servers) = delivery. */
  fulfilment?: WebOrderFulfilment
  pickup_point?: { id: string | null; name: string | null; instructions: string | null; branch: { name: string | null; address: string | null; phone: string | null } } | null
  ready_at?: string | null
  shipping_method_name: string | null
  eta_min_days: number | null
  eta_max_days: number | null
  lines: WebOrderLine[]
  subtotal: string
  /** Product and order discounts (E8b); free shipping is in `shipping_discount`. */
  discount_total?: string
  /** Delivery fee waived by a free-shipping promotion (E8b). */
  shipping_discount?: string
  promotions?: WebOrderPromotion[]
  coupon_code?: string | null
  tax_total: string
  shipping_total: string
  cod_fee: string
  total: string
  currency: string
  prices_include_tax: boolean
  courier_name: string | null
  tracking_number: string | null
  history: WebOrderHistoryEntry[]
  customer: { id: string; name: string; code: string | null } | null
  ip: string | null
  user_agent: string | null
  notes: string | null
  /** WO3: internal staff notes, newest first (absent on older servers). */
  staff_notes?: StaffNote[]
  /** CF1: the shopper's answers to the store's own checkout fields (absent on older servers). */
  custom_fields?: { label: string; value: string }[]
  cancel_reason: string | null
  payments: WebOrderPayment[]
  /** Status actions plus `create_return` (E10b) when a return can be created; BD1b `edit` when it can still be changed; BD1c `confirm_payment_claim` while a transaction ID waits. */
  /** WO1 / WD1: `delete` = the order can be deleted for good (the dialog asks the server what goes and what stays). */
  allowed_actions: (WebOrderAction | 'create_return' | 'edit' | 'confirm_payment_claim' | 'add_shipment_event' | 'sync_courier_status' | 'delete')[]
  /** BD1c: Send Money transaction IDs the customer sent (newest first). */
  payment_claims?: PaymentClaim[]
  /** BD1c: the advance delivery charge asked on a cash-on-delivery order ("0.00" when none). */
  advance_amount?: string
  /** BD1c: what the customer still has to send by Send Money; null when nothing is due. */
  payment_due?: PaymentDue | null
  /** BD1b: staff-entered orders and order changes. */
  customer_id?: string | null
  channel?: string | null
  created_by?: { id: string; name: string | null } | null
  revision?: number
  edits?: OrderEdit[]
  shipping_method_id?: string | null
  /** Returns on this order (E10b). */
  returns?: OrderReturnSummary[]
  /** End of the customer return window (E10b); staff may still create a return after it with an override. */
  return_deadline?: string | null
  /** Whether a customer could request a return now (E10b); staff override when false. */
  return_window_open?: boolean
  paid_total?: string
  refunded_total?: string
  /** CT3: an order on account — what it adds to the customer's dues and when that must be paid (`due_date` once delivered); null = paid another way. `credited_total`: what returns took off it. */
  on_account?: OnAccount | null
  credited_total?: string
  /** What cancelling would refund (E11): set for paid orders that can still be cancelled, else null. */
  cancel_refund_amount?: string | null
  delivered_at?: string | null
  /** The order's shipment (E10a); null before shipping and for orders shipped before couriers existed (legacy text fields). */
  shipment?: Shipment | null
  /** The courier remittance that paid this COD order (E10a), if any. */
  cod_remittance?: { id: string; number: string; received_at: string } | null
  /** BD1b: delivery history of the contact number. */
  phone_report?: PhoneReport | null
}

export type OnAccount = { amount: string; credit_days: number; due_date: string | null }

export type ShipmentStatus = 'handed_over' | 'in_transit' | 'delivered' | 'returned'

export type ShipmentEvent = {
  id?: string
  status: ShipmentStatus
  status_label?: string
  note: string | null
  occurred_at: string
  recorded_at?: string
  /** Staff who recorded it (`recorded_by`; `created_by` accepted too). */
  recorded_by?: { id: string; name: string | null } | string | null
  created_by?: { id: string; name: string | null } | string | null
}

export type Shipment = {
  id: string
  courier_id: string | null
  courier_name: string
  tracking_number: string | null
  /** The courier's tracking page for this parcel; null without a template or tracking number. */
  tracking_url: string | null
  /** SHIP1: booked through the courier's API — its consignment id and own last status (raw + label). */
  consignment_id?: string | null
  courier_status?: string | null
  courier_status_label?: string | null
  courier_synced_at?: string | null
  status: ShipmentStatus
  status_label?: string
  /** What the courier collects on delivery (order total for unpaid COD, else 0). */
  cod_amount: string
  shipped_at: string
  delivered_at: string | null
  returned_at: string | null
  events: ShipmentEvent[]
}

export type WebOrdersListParams = {
  page: number
  per_page?: number
  status?: WebOrderStatus
  payment_status?: WebPaymentStatus
  payment_method?: WebPaymentMethod
  courier_id?: string
  district_id?: number
  /** Delivered COD orders whose cash the courier still owes (E10a). */
  cod_unremitted?: 1
  /** P2a: only orders from the cart checkout or from campaign-page order forms. */
  source?: WebOrderSource
  /** BD1c: orders with a Send Money transaction ID waiting to be checked. */
  payment_check?: 1
  search?: string
  date_from?: string
  date_to?: string
  /** WO3: `placed_at`, `total` (or `-` for newest / largest first); the server's default is `-placed_at`. */
  sort?: WebOrderSort
}

/** WO3: the list's sort orders (the server also accepts `number`). */
export const WEB_ORDER_SORTS = ['-placed_at', 'placed_at', '-total', 'total'] as const
export type WebOrderSort = (typeof WEB_ORDER_SORTS)[number]

/** WO3: an internal note on an order; the shopper never sees it. */
export type StaffNote = { id: string; body: string; at: string; author: { id: string; name: string | null } | null }

/** Orders per status for the list's other filters (E10a `meta.status_counts`). */
export type StatusCounts = Partial<Record<WebOrderStatus | 'all' | 'cod_unremitted' | 'payment_check', number>>

export type WebOrdersPage = Paginated<WebOrderRow> & { statusCounts: StatusCounts | null }

export const webOrderKeys = {
  all: ['web-orders'] as const,
  list: (params: WebOrdersListParams) => ['web-orders', 'list', params] as const,
  detail: (id: string) => ['web-orders', 'detail', id] as const,
}

export function useWebOrdersQuery(params: WebOrdersListParams, options: { enabled?: boolean } = {}) {
  return useQuery<WebOrdersPage>({
    enabled: options.enabled ?? true,
    queryKey: webOrderKeys.list(params),
    queryFn: ({ signal }) =>
      api.get<WebOrderRow[]>('/web-orders', { signal, query: params }).then((r) => {
        const counts = (r.meta as { status_counts?: unknown }).status_counts
        return { ...toPaginated(r), statusCounts: counts && typeof counts === 'object' ? (counts as StatusCounts) : null }
      }),
    placeholderData: (previous) => previous,
  })
}

export function useWebOrderQuery(id: string | undefined) {
  return useQuery({
    queryKey: webOrderKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<WebOrder>(`/web-orders/${id}`, { signal }).then((r) => r.data),
    enabled: !!id,
  })
}

/**
 * WO3: the newest order and how many there are, polled every minute for the list's
 * "new orders" bar (only while the tab is visible).
 */
export function useNewestOrderQuery(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ['web-orders', 'newest'] as const,
    queryFn: ({ signal }) =>
      api.get<WebOrderRow[]>('/web-orders', { signal, query: { page: 1, per_page: 1 } }).then((r) => {
        const page = toPaginated(r)
        return { id: page.items[0]?.id ?? null, total: page.pagination.total }
      }),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  })
}

/** WO3: adds a staff note; answers with the full order. */
export function useAddOrderNoteMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, body, idempotencyKey }: { id: string; body: string; idempotencyKey: string }) =>
      api.post<WebOrder>(`/web-orders/${id}/notes`, { body }, { idempotencyKey }).then((r) => r.data),
    onSuccess: (order) => queryClient.setQueryData(webOrderKeys.detail(order.id), order),
  })
}

/** URL segment of each action endpoint. */
export const ACTION_PATHS: Record<WebOrderAction, string> = {
  confirm: 'confirm',
  confirm_payment: 'confirm-payment',
  process: 'process',
  ship: 'ship',
  ready: 'ready',
  deliver: 'deliver',
  deliver_direct: 'deliver-direct',
  record_cod_payment: 'record-cod-payment',
  back_to_pending: 'back-to-pending',
  cancel: 'cancel',
}

export type WebOrderActionInput = {
  id: string
  action: WebOrderAction
  /** Cancel of a paid order (E11) nests `refund: {method, reference?}`. */
  body?: Record<string, unknown>
  idempotencyKey: string
  /** SHIP1: `courier-booking` sends `ship` to an API-linked courier as a pickup request. */
  path?: string
}

/**
 * Every staff action returns the full order. Stock (cancel restocks) and the payments ledger
 * (confirm / record COD) move with it, so those lists are refreshed too.
 */
export function useWebOrderActionMutation() {
  const queryClient = useQueryClient()
  const refreshRelated = () => {
    void queryClient.invalidateQueries({ queryKey: webOrderKeys.all })
    void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    void queryClient.invalidateQueries({ queryKey: ['payments'] })
  }

  return useMutation({
    mutationFn: ({ id, action, body, idempotencyKey, path }: WebOrderActionInput) =>
      api.post<WebOrder>(`/web-orders/${id}/${path ?? ACTION_PATHS[action]}`, body, { idempotencyKey }).then((r) => r.data),
    onSuccess: (order) => {
      queryClient.setQueryData(webOrderKeys.detail(order.id), order)
      refreshRelated()
    },
    // A refused action (e.g. INVALID_STATUS_TRANSITION) means our copy is stale.
    onError: refreshRelated,
  })
}

function useRefreshOrders() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: webOrderKeys.all })
    void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    void queryClient.invalidateQueries({ queryKey: ['payments'] })
  }
}

export type ShipmentEventInput = { status: Exclude<ShipmentStatus, 'handed_over'>; note: string | null }

/** Records a courier update; `delivered` also delivers the order. Answers with the full order. */
export function useShipmentEventMutation() {
  const queryClient = useQueryClient()
  const refresh = useRefreshOrders()
  return useMutation({
    mutationFn: ({ id, input, idempotencyKey }: { id: string; input: ShipmentEventInput; idempotencyKey: string }) =>
      api.post<WebOrder | null>(`/web-orders/${id}/shipment/events`, input, { idempotencyKey }).then((r) => r.data),
    onSuccess: (order) => {
      if (order && typeof order === 'object' && 'allowed_actions' in order) queryClient.setQueryData(webOrderKeys.detail(order.id), order)
      refresh()
    },
    onError: refresh,
  })
}

/** SHIP1: asks the courier's API for the parcel's status now; answers with the full order. */
export function useSyncCourierStatusMutation() {
  const queryClient = useQueryClient()
  const refresh = useRefreshOrders()
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: string; idempotencyKey: string }) =>
      api.post<WebOrder>(`/web-orders/${id}/shipment/sync`, undefined, { idempotencyKey }).then((r) => r.data),
    onSuccess: (order) => {
      queryClient.setQueryData(webOrderKeys.detail(order.id), order)
      refresh()
    },
  })
}

/** One order's outcome in a bulk action; a refused order carries the server's error code. */
export type BulkResult = { id: string; number: string | null; ok: boolean; error_code?: string | null; message?: string | null }

/** SHIP1: a pickup request result also carries the courier's tracking code and consignment id. */
export type CourierBookingResult = BulkResult & { tracking_number?: string | null; consignment_id?: string | null }

/** SHIP1: orders per pickup-request call (the server's limit); larger selections go in batches. */
export const COURIER_BOOKING_BATCH = 20

/** SHIP1: one batch of a pickup request (≤ 20 processing orders) to an API-linked courier; never all-or-nothing. */
export function useBulkCourierBookingMutation() {
  const refresh = useRefreshOrders()
  return useMutation({
    mutationFn: ({ orderIds, courierId, idempotencyKey }: { orderIds: string[]; courierId: string; idempotencyKey: string }) =>
      api
        .post<{ results: CourierBookingResult[] }>('/web-orders/bulk/courier-booking', { order_ids: orderIds, courier_id: courierId }, { idempotencyKey })
        .then((r) => r.data?.results ?? []),
    onSettled: refresh,
  })
}

export const BULK_MAX = 100

/** Confirmed → processing for up to 100 orders; never all-or-nothing, so each order reports back. */
export function useBulkProcessMutation() {
  const refresh = useRefreshOrders()
  return useMutation({
    mutationFn: ({ orderIds, idempotencyKey }: { orderIds: string[]; idempotencyKey: string }) =>
      api
        .post<BulkResult[] | { results: BulkResult[] }>('/web-orders/bulk/process', { order_ids: orderIds }, { idempotencyKey })
        .then((r) => (Array.isArray(r.data) ? r.data : (r.data?.results ?? []))),
    onSettled: refresh,
  })
}

/** WO1: bulk steps that need a reason: `cancel` (unpaid orders; a paid one is refused) and `back-to-pending`. */
export type BulkReasonAction = 'cancel' | 'back-to-pending'

/** WO1: cancels or sends back up to 100 orders, each on its own (never all-or-nothing). */
export function useBulkReasonMutation() {
  const refresh = useRefreshOrders()
  return useMutation({
    mutationFn: ({ action, orderIds, reason, idempotencyKey }: { action: BulkReasonAction; orderIds: string[]; reason: string; idempotencyKey: string }) =>
      api
        .post<{ results: BulkResult[] }>(`/web-orders/bulk/${action}`, { order_ids: orderIds, reason }, { idempotencyKey })
        .then((r) => r.data?.results ?? []),
    onSettled: refresh,
  })
}

/**
 * WO4: one-click steps for the selected orders or one list row: confirm (after a call), start
 * processing, ship (one courier for all, no tracking number), mark delivered, delivered without a
 * courier, and delete for good (clean cancelled orders). Each order on its own (never all-or-nothing).
 */
export type QuickStep = 'confirm' | 'process' | 'ship' | 'deliver' | 'deliver_direct' | 'delete'
const QUICK_STEP_PATHS: Record<QuickStep, string> = {
  confirm: 'confirm',
  process: 'process',
  ship: 'ship',
  deliver: 'deliver',
  deliver_direct: 'deliver-direct',
  delete: 'delete',
}

export function useQuickStepMutation() {
  const refresh = useRefreshOrders()
  return useMutation({
    mutationFn: ({ step, orderIds, courierId, idempotencyKey }: { step: QuickStep; orderIds: string[]; courierId?: string; idempotencyKey: string }) =>
      api
        .post<BulkResult[] | { results: BulkResult[] }>(`/web-orders/bulk/${QUICK_STEP_PATHS[step]}`, step === 'ship' ? { order_ids: orderIds, courier_id: courierId } : { order_ids: orderIds }, { idempotencyKey })
        .then((r) => (Array.isArray(r.data) ? r.data : (r.data?.results ?? []))),
    onSettled: refresh,
  })
}

/** WO1: why some other record still keeps an order from being deleted (WD1: only `other` and FK leftovers). */
export type OrderPurgeBlocker = 'not_cancelled' | 'money' | 'shipment' | 'remittance' | 'returns' | 'promotions' | 'loyalty' | 'reviews' | 'on_account' | 'other'
/** WD1: what is behind an order besides its own rows. */
export type OrderPurgeHistory = 'money' | 'shipment' | 'remittance' | 'returns' | 'promotions' | 'loyalty' | 'reviews'
/**
 * WD1: what a delete would do. `clean` = a cancelled order with nothing behind it (one plain
 * confirmation); otherwise the number has to be typed. `holds_stock` / `restock` (the default:
 * not for shipped or delivered orders), the money taken and refunded, and the COD remittance.
 */
export type OrderPurgeCheck = {
  deletable: boolean
  reason: OrderPurgeBlocker | null
  clean?: boolean
  status?: string
  history?: OrderPurgeHistory[]
  holds_stock?: boolean
  restock?: boolean
  paid_total?: string
  refunded_total?: string
  remittance?: string | null
}

/** WO1: asked when the delete dialog opens, so what goes and what stays is shown before anyone confirms. */
export function useOrderPurgeCheckQuery(id: string | null) {
  return useQuery({
    queryKey: ['web-orders', 'purge-check', id ?? ''],
    queryFn: ({ signal }) => api.get<OrderPurgeCheck>(`/web-orders/${id}/permanent`, { signal }).then((r) => r.data),
    enabled: !!id,
    staleTime: 0,
    gcTime: 0,
  })
}

/** WD1: deletes any order for good; one that is not clean needs `confirm_number` (422 otherwise). */
export function useDeleteOrderPermanentlyMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, restock, confirmNumber }: { id: string; restock?: boolean; confirmNumber?: string }) =>
      api.delete(`/web-orders/${id}/permanent`, restock === undefined && confirmNumber === undefined ? undefined : { body: { restock, confirm_number: confirmNumber } }),
    // The order's own page is left first (DeleteOrderDialog drops its cache after `onDeleted`).
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['web-orders', 'list'] }),
  })
}

// ── Printing ─────────────────────────────────────────────────────────────────

export type PrintKind = 'packing_slip' | 'invoice'

export type PrintOrganization = {
  name: string
  address: string | null
  phone: string | null
  email?: string | null
  tax_number: string | null
  logo_url: string | null
}

export type PrintLine = {
  product_name: string
  variant_name: string | null
  sku: string | null
  quantity: string
  /** Invoice only. */
  unit_price?: string
  discount_amount?: string
  tax_amount?: string
  line_total?: string
}

export type PrintOrder = {
  id: string
  number: string
  placed_at: string
  contact: { name: string; email: string | null; phone: string | null }
  shipping_address: WebOrderAddress | null
  shipping_method_name?: string | null
  payment_method: WebPaymentMethod
  payment_method_label?: string
  payment_status: WebPaymentStatus
  /** CT3: an order on account. */
  on_account?: OnAccount | null
  courier_name: string | null
  tracking_number: string | null
  lines: PrintLine[]
  notes: string | null
  /** CF1: answers to the store's own checkout fields. */
  custom_fields?: { label: string; value: string }[]
  /** Invoice only. */
  currency?: string
  /** Invoice only. */
  subtotal?: string
  discount_total?: string
  promotions?: WebOrderPromotion[]
  coupon_code?: string | null
  tax_total?: string
  prices_include_tax?: boolean
  shipping_total?: string
  shipping_discount?: string
  cod_fee?: string
  total?: string
  /** VAT1, invoice only: the Mushak-6.3 block when the shop has a BIN (`cancelled` for cancelled orders). */
  mushak?: Mushak | null
}

export type PrintDocument = { kind: PrintKind; organization: PrintOrganization | null; orders: PrintOrder[] }

/** GET /web-orders/print?ids[]=…&kind=… — read-only, records nothing. */
export function usePrintQuery(ids: string[], kind: PrintKind) {
  return useQuery({
    queryKey: ['web-orders', 'print', kind, ids] as const,
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams(ids.map((id) => ['ids[]', id]))
      qs.set('kind', kind)
      return api.get<PrintDocument | PrintOrder[]>(`/web-orders/print?${qs.toString()}`, { signal }).then((r): PrintDocument => {
        if (Array.isArray(r.data)) {
          const organization = (r.meta as { organization?: PrintOrganization }).organization ?? null
          return { kind, organization, orders: r.data }
        }
        return { kind, organization: r.data.organization ?? null, orders: r.data.orders ?? [] }
      })
    },
    enabled: ids.length > 0,
    staleTime: 0,
  })
}
