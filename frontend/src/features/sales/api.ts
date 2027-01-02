import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useInvalidateMoney } from '@/features/payments/api'
import { api, type Paginated, toPaginated } from '@/lib/api/client'
import type { MobileWallet } from '@/lib/payment-methods'

export type SaleStatus = 'completed' | 'cancelled'

export type SaleHeader = {
  id: string
  number: string
  status: SaleStatus
  sold_at: string
  store: { id: string; code: string; name: string } | null
  branch: { id: string; name: string } | null
  /** `email` (POS1d) fills the "Send receipt" recipient when the document carries it. */
  customer: { id: string; code: string; name: string; phone: string | null; email?: string | null } | null
  cashier: { id: string; name: string | null } | null
  /** HR3c: the salesperson named at the till when not the cashier; absent from older servers. */
  sold_by?: { id: string; name: string | null } | null
  tax_mode: 'inclusive' | 'exclusive'
  currency: string
  subtotal: string
  item_discount_total: string
  invoice_discount_total: string
  tax_total: string
  total: string
  /** TM1: the cash rounding (payable = total + rounding_total); absent from older servers. */
  rounding_total?: string
  paid_total: string
  change_total: string
  due_total: string
  /** CT1: the pay-by date (Y-m-d) of a sale on due; null when paid in full or sold before CT1. */
  due_date?: string | null
  /** CT2: what the customer owed just before this sale (null: walk-in, or sold before CT2). */
  balance_before?: string | null
  cancelled_at: string | null
  cancelled_by: string | null
  cancellation_reason: string | null
  /** POS1c: the sale was made in an exchange at the till (paid partly by returned items). */
  is_exchange?: boolean
}

/**
 * POS1c: the exchange that paid (part of) this sale — the return of items from an earlier invoice.
 * `value` (V) is what the returned items were worth after any credit against the old invoice's due;
 * `applied` (A = min(V, total)) is the part that paid this sale (the `exchange` payment row).
 */
export type SaleExchange = {
  return_id: string
  return_number: string
  original_sale_id: string
  original_sale_number: string
  value: string
  applied: string
  /** The returned items; `line_total` is the positive value of each returned line. */
  lines: { product_name: string; variant_name: string | null; quantity: string; line_total: string }[]
}

export type SaleLine = {
  id: string
  variant_id: string
  product_name: string
  variant_name: string | null
  sku: string
  unit_code: string | null
  quantity: string
  unit_price: string
  discount: { type: 'percent' | 'amount'; value: string } | null
  line_subtotal: string
  discount_amount: string
  invoice_discount_share: string
  net_amount: string
  tax_rate: string
  tax_amount: string
  line_total: string
  /** Only with products.view_cost. */
  unit_cost: string | null
  batches: { batch_number: string | null; expires_on: string | null; quantity: string }[]
  serials: string[]
  /** Serials already back from completed returns. */
  returned_serials: string[]
  /** Quantity returned by completed returns. */
  returned_quantity: string
  /** Quantity reserved by returns awaiting approval. */
  pending_return_quantity: string
  /** POS1a: catalog price at the time of sale; null for open-price items (absent before POS1a). */
  list_price?: string | null
  /** POS1a: where the charged `unit_price` came from. */
  price_source?: SalePriceSource
  /** POS1a: the manager who approved a price change by PIN; null when the cashier could change it. */
  price_approved_by?: SalePerson | null
  /** POS1a: the till promotion on this line. */
  promotion?: { name: string; amount: string } | null
  /** POS1a: the line's promotion discount (NUMERIC string). */
  promotion_discount?: string
}

/** POS1a: `catalog` list price, `override` changed at the till, `open` typed at the till. */
export type SalePriceSource = 'catalog' | 'override' | 'open'

/** POS1a: a user named on the sale (approver). */
export type SalePerson = { id: string; name: string | null }

/** POS1a: an offer the sale got at the till. */
export type SalePromotion = { name: string; kind: string; amount: string }

export type SaleReturnStatus = 'pending' | 'completed' | 'rejected'

/** A return against this invoice, as listed on the sale document. */
export type SaleReturnSummary = {
  id: string
  number: string
  status: SaleReturnStatus
  total: string
  credited_total: string
  refunded_total: string
  requested_at: string
}

export type SalePayment = {
  id: string
  kind: 'payment' | 'reversal'
  /**
   * POS1b: store_credit and gift_card (reference "Gift card ••••1234", never the full code).
   * POS1c: exchange — the returned items' value (reference = the return number); never money.
   */
  method: 'cash' | 'card' | 'mobile_banking' | 'loyalty_points' | 'store_credit' | 'gift_card' | 'exchange' | 'layaway'
  method_label: string
  /** WAL1: the mobile wallet of a mobile banking row (absent from older servers). */
  wallet?: MobileWallet | null
  wallet_label?: string | null
  amount: string
  tendered: string | null
  reference: string | null
  created_at: string
  created_by: string | null
}

export type Sale = SaleHeader & {
  notes: string | null
  invoice_discount: { type: 'percent' | 'amount'; value: string; source: 'manual' | 'customer_group' | null } | null
  cost_total: string | null
  lines: SaleLine[]
  payments: SalePayment[]
  returns: SaleReturnSummary[]
  /** POS1a: till promotions the sale got (absent before POS1a). */
  promotions?: SalePromotion[]
  /** POS1a: the coupon applied at the till. */
  coupon_code?: string | null
  /** POS1a: list price minus charged price plus all discounts (NUMERIC string). */
  savings_total?: string
  /** POS1a: the manager who approved the manual discount by PIN. */
  discount_approved_by?: SalePerson | null
  /** CT1: who let the due pass the customer's credit terms; null when it was within them. */
  credit_approved_by?: SalePerson | null
  /** POS1c: set when the sale was made in an exchange (absent before POS1c). */
  exchange?: SaleExchange | null
  /** POS1d: receipts sent by SMS / e-mail, newest first (absent before POS1d). */
  receipt_deliveries?: SaleReceiptDelivery[]
  /** VAT1: the Mushak-6.3 tax invoice data; null (or absent) when the shop has no BIN. */
  mushak?: Mushak | null
  receipt: {
    organization_name: string | null
    /** Seller BIN (organization tax number); printed under the shop name when set (Q1 §3). */
    tax_number?: string | null
    /** True only when a BIN is set: the document may then be titled "Tax invoice". */
    is_tax_invoice?: boolean
    header: string | null
    footer: string | null
    /** BN4: the store's receipt language (organization setting; absent on older servers = English). */
    language?: 'en' | 'bn'
    branch: { id: string; code: string; name: string; address: string | null; phone: string | null; email: string | null } | null
    timezone: string | null
    /** POS1b: the customer's store credit after the sale (null / absent for walk-in sales). */
    customer_store_credit_balance?: string | null
    /** BR1: receipt prints so far; the next print is a "COPY" when > 0 (absent on older servers). */
    prints?: number
    /** LOY2: points earned / redeemed on this sale, the balance now, tier and expiring points (null: walk-in or program off). */
    loyalty?: ReceiptLoyalty | null
  }
}

export type ReceiptLoyalty = {
  earned: number
  redeemed: number
  balance: number
  point_value: string
  tier: string | null
  expiring: { points: number; by: string } | null
}

/**
 * VAT1: one line of a Mushak-6.3 invoice, from the stored line snapshot (nothing recomputed).
 * `unit_price` / `value` exclude VAT (value is after discounts); SD is always 0 for now.
 */
export type MushakLine = {
  description: string
  unit: string | null
  quantity: string
  unit_price: string
  value: string
  sd_rate: string
  sd_amount: string
  vat_rate: string
  vat_amount: string
  total: string
}

/** VAT1: the Mushak-6.3 tax invoice block of a sale or web order document. */
export type Mushak = {
  form: string
  seller: { name: string; bin: string; address: string | null }
  buyer: { name: string; bin: string | null; address: string | null }
  invoice_number: string
  /** ISO, organization timezone. */
  issued_at: string
  lines: MushakLine[]
  totals: { value: string; sd: string; vat: string; total: string }
  prices_include_tax: boolean
  /** Web orders: the order was cancelled (the invoice prints with a "Cancelled" stamp). */
  cancelled?: boolean
}

/** POS1d: how a receipt is sent to the customer. */
export type ReceiptChannel = 'sms' | 'email'

/** POS1d: `queued` handed to the SMS / mail queue; `skipped` not sent (e.g. the SMS template is off); `failed`. */
export type ReceiptDeliveryStatus = 'queued' | 'skipped' | 'failed'

/** POS1d: one send of the receipt; the recipient is masked ("017••••123", "ra•••@gmail.com"). */
export type SaleReceiptDelivery = {
  channel: ReceiptChannel
  recipient_masked: string
  status: ReceiptDeliveryStatus
  created_by_name: string | null
  created_at: string
}

export type SalesSummary = {
  date: string
  timezone: string
  branch_id: string | null
  currency: string
  sales_count: number
  gross_sales: string
  discounts: string
  net_sales: string
  tax: string
  total: string
  average_sale: string
  /** Null without products.view_cost. */
  cost: string | null
  gross_profit: string | null
  paid: string
  due: string
  cancelled_count: number
  cancelled_total: string
  payments: { method: string; label: string; amount: string }[]
  /** WAL1: mobile banking per wallet (absent from older servers). */
  wallets?: { wallet: MobileWallet; label: string; amount: string }[]
}

export const salesKeys = {
  all: ['sales'] as const,
  list: (params: Record<string, unknown>) => ['sales', 'list', params] as const,
  detail: (id: string) => ['sales', 'detail', id] as const,
  summary: (params: Record<string, unknown>) => ['sales', 'summary', params] as const,
}

export type SalesListParams = { page: number; search?: string; status?: SaleStatus; from?: string; to?: string; customer_id?: string; per_page?: number }

/** Query string of GET /sales — shared by the list and its export. */
export function salesListQuery(params: Omit<SalesListParams, 'page'> & { page?: number }) {
  return { ...params, sort: '-sold_at' }
}

export function useSalesQuery(params: SalesListParams, enabled = true) {
  return useQuery<Paginated<SaleHeader>>({
    queryKey: salesKeys.list(params),
    queryFn: ({ signal }) => api.get<SaleHeader[]>('/sales', { signal, query: salesListQuery(params) }).then(toPaginated),
    placeholderData: (previous) => previous,
    enabled,
  })
}

export function useSaleQuery(id: string | undefined) {
  return useQuery({
    queryKey: salesKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<Sale>(`/sales/${id}`, { signal }).then((r) => r.data),
    enabled: !!id,
  })
}

export function useSalesSummaryQuery(params: { date: string; branch_id?: string }) {
  return useQuery({
    queryKey: salesKeys.summary(params),
    queryFn: ({ signal }) => api.get<SalesSummary>('/sales/summary', { signal, query: params }).then((r) => r.data),
  })
}

/** BR1: counts one more print of the sale's receipt (the next print is a copy). Failures are ignored. */
export function recordReceiptPrint(saleId: string): Promise<number | null> {
  return api.post<{ receipt_prints: number }>(`/sales/${saleId}/receipt-prints`).then((r) => r.data.receipt_prints).catch(() => null)
}

export function useCancelSaleMutation() {
  const queryClient = useQueryClient()
  const invalidateMoney = useInvalidateMoney()

  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.post<Sale>(`/sales/${id}/cancel`, { reason }).then((r) => r.data),
    onSuccess: (sale) => {
      queryClient.setQueryData(salesKeys.detail(sale.id), sale)
      void queryClient.invalidateQueries({ queryKey: salesKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      invalidateMoney()
    },
  })
}

export function useCustomerBalancesQuery(customerIds: string[], enabled: boolean) {
  return useQuery({
    queryKey: [...salesKeys.all, 'customer-balances', customerIds],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams()
      customerIds.forEach((id) => query.append('customer_ids[]', id))
      return api.get<Record<string, string>>(`/sales/customer-balances?${query.toString()}`, { signal }).then((r) => r.data)
    },
    enabled: enabled && customerIds.length > 0,
  })
}

export function lineLabel(line: { product_name: string; variant_name: string | null }): string {
  return line.variant_name ? `${line.product_name} — ${line.variant_name}` : line.product_name
}
