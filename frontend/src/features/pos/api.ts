import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Paginated, toPaginated } from '@/lib/api/client'
import type { Sale } from '@/features/sales/api'
import { useInvalidateMoney } from '@/features/payments/api'
import { salesKeys } from '@/features/sales/api'
import { useIdempotencyKey } from '@/features/returns/api'

export type DiscountInput = { type: 'percent' | 'amount'; value: string }

/** A sellable variant as shown on the POS product grid. */
export type PosItem = {
  variant_id: string
  product_id: string
  product_name: string
  variant_name: string | null
  sku: string
  unit_code: string | null
  allow_decimal: boolean
  price: string
  tax_rate: string
  max_discount_percent: string | null
  track_stock: boolean
  track_batches: boolean
  track_serials: boolean
  category_id: string | null
  image_url: string | null
  /** Quantity in the selected store (null for untracked items). */
  on_hand: string | null
  sellable: boolean
  /** POS1a: the price is typed at the till when the item is added (absent before POS1a). */
  open_price?: boolean
  /** ST2c: units the scanned barcode stands for ('1.000' for a unit barcode; lookup only). */
  scan_units?: string
  /** ST2c: the scanned pack's name, e.g. "Carton" (lookup only). */
  pack_name?: string | null
  /** ST2c: the variant's pack barcodes (units > 1). */
  packs?: { barcode: string; units: string; pack_name: string | null }[]
}

export type CartLineInput = {
  variant_id: string
  quantity: string
  discount: DiscountInput | null
  serials?: string[]
  /** POS1a: price typed at the till (open price) or changed by the cashier; omitted = catalog price. */
  unit_price?: string
  /** POS1a: manager approval for a changed price (bound to this line's variant). */
  price_approval_id?: string
}

export type CartInput = {
  store_id: string
  customer_id: string | null
  /** HR3c: the salesperson when not the cashier (sales commission); omitted / null = the cashier. */
  sold_by_user_id?: string | null
  lines: CartLineInput[]
  /** Omitted = the customer's group discount applies automatically; null = none. */
  invoice_discount?: DiscountInput | null
  notes?: string | null
  /** POS1a: manager approval for manual item / invoice discounts (cashiers without sales.discount). */
  discount_approval_id?: string
  /** POS1a: coupon typed at the till; problems never fail the preview (see `PricedCart.coupon`). */
  coupon_code?: string | null
}

export type PricedLine = {
  position: number
  variant_id: string
  product_name: string
  variant_name: string | null
  sku: string
  unit_code: string | null
  allow_decimal: boolean
  track_stock: boolean
  track_serials: boolean
  max_discount_percent: string | null
  quantity: string
  unit_price: string
  tax_rate: string
  discount: DiscountInput | null
  available: string | null
  line_subtotal: string
  discount_amount: string
  invoice_discount_share: string
  net_amount: string
  tax_amount: string
  line_total: string
  /** POS1a: catalog price (null for open price). */
  list_price?: string | null
  /** POS1a: where `unit_price` came from. */
  price_source?: PriceSource
  price_approved_by?: { id: string; name: string } | null
  open_price?: boolean
  /** POS1a: till promotion on the line (none when the line has a manual discount or a changed price). */
  promotion?: { name: string; amount: string } | null
}

/**
 * POS1a: `catalog` list price (or the branch price), `override` changed at the till, `open` typed at the till.
 * ST2c: `wholesale` a wholesale customer's price, `tier` a quantity break.
 */
export type PriceSource = 'catalog' | 'wholesale' | 'tier' | 'pack' | 'override' | 'open'

/** POS1a: the coupon's state in the preview. */
export type PricedCoupon = { code: string; status: 'applied' | 'invalid' | 'not_applicable'; reason?: string | null; message: string | null }

export type PricedCart = {
  store: { id: string; code: string; name: string; branch_id: string; branch_name: string }
  customer: {
    id: string
    code: string
    name: string
    phone: string | null
    group_discount_percent: string
    /** CT3: `held` = online orders on account not delivered yet; they take up the limit too. CT1: `overdue` debt (to be paid by `pay_by`, the earliest) stops new credit; `due_date` is the pay-by date a credit sale would get today. */
    credit: { outstanding: string; held?: string; credit_limit: string; available: string; overdue?: string; pay_by?: string | null; due_date?: string | null }
  } | null
  currency: string
  tax_mode: 'inclusive' | 'exclusive'
  lines: PricedLine[]
  /** POS1a: `promotion` = an order promotion or the coupon (an amount). */
  invoice_discount: (DiscountInput & { source: 'manual' | 'customer_group' | 'promotion' }) | null
  subtotal: string
  item_discount_total: string
  invoice_discount_total: string
  discount_total: string
  net_total: string
  tax_total: string
  total: string
  /** TM1: the increment the cash part of the total is rounded to at checkout (0.50 / 1.00); null or absent = none. */
  cash_rounding?: string | null
  /** POS1a: till promotions applied to the cart (line and order level). */
  promotions?: { name: string; kind: string; amount: string }[]
  coupon?: PricedCoupon | null
  /** POS1a: list price minus charged price plus every discount (positive only). */
  savings_total?: string
  /** POS1a: the manager who approved the manual discounts by PIN. */
  discount_approved_by?: { id: string; name: string } | null
}

export type PaymentMethod = 'cash' | 'card' | 'mobile_banking' | 'bank_transfer' | 'cheque' | 'loyalty_points' | 'store_credit' | 'gift_card'

export const PAYMENT_METHODS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  card: 'Card',
  mobile_banking: 'Mobile banking',
  /** TM1: paid into the bank / by cheque; `reference` (transfer id, cheque number) is required. */
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  /** Only for a customer with enough points while the loyalty program is on. */
  loyalty_points: 'Loyalty points',
  /** POS1b: the sale's customer's store credit (advances, refunds to credit). */
  store_credit: 'Store credit',
  /** POS1b: a gift card, voucher or credit note; `reference` carries the full code. */
  gift_card: 'Gift card',
}

/** CT1: what lets a due pass outside the customer's credit terms: a manager's PIN approval, or the seller's own say (sales.credit_override). */
export type CreditPass = { credit_approval_id?: string; credit_override?: true }

export type CheckoutInput = CartInput & CreditPass & {
  payments: { method: PaymentMethod; amount: string; reference?: string | null }[]
  held_sale_id?: string | null
}

export type HeldSale = {
  id: string
  label: string | null
  store_id: string
  customer: { id: string; code: string; name: string; phone: string | null } | null
  lines_count: number
  created_by: string | null
  created_at: string
  cart?: Omit<CartInput, 'store_id'> & { lines: CartLineInput[] }
}

/** BR1: what another store of the organization holds of one item. */
export type OtherStoreStock = { store_id: string; store_code: string; store_name: string; branch_id: string; branch_name: string; on_hand: string }

export const posKeys = {
  all: ['pos'] as const,
  catalog: (params: Record<string, unknown>) => ['pos', 'catalog', params] as const,
  stock: (storeId: string, variantId: string) => ['pos', 'stock', storeId, variantId] as const,
  price: (cart: CartInput) => ['pos', 'price', cart] as const,
  held: ['pos', 'held'] as const,
  salespeople: (storeId: string) => ['pos', 'salespeople', storeId] as const,
}

/** HR3c: who the till may name as the salesperson in the store's branch. */
export function useSalespeopleQuery(storeId: string | null, enabled = true) {
  return useQuery({
    queryKey: posKeys.salespeople(storeId ?? ''),
    queryFn: ({ signal }) => api.get<{ id: string; name: string }[]>('/pos/salespeople', { signal, query: { store_id: storeId } }).then((r) => r.data),
    enabled: enabled && !!storeId,
    staleTime: 5 * 60_000,
  })
}

export function usePosCatalogQuery(params: { store_id: string | null; category_id?: string; search?: string; page: number }) {
  return useQuery<Paginated<PosItem>>({
    queryKey: posKeys.catalog(params),
    queryFn: ({ signal }) => api.get<PosItem[]>('/pos/catalog', { signal, query: { ...params, per_page: 48 } }).then(toPaginated),
    enabled: !!params.store_id,
    placeholderData: (previous) => previous,
  })
}

/** BR1: the other active stores' stock of one item (the selling store left out; empty for untracked items). */
export function useOtherStoresStockQuery(storeId: string | null, variantId: string | null) {
  return useQuery<OtherStoreStock[]>({
    queryKey: posKeys.stock(storeId ?? '', variantId ?? ''),
    queryFn: ({ signal }) => api.get<OtherStoreStock[]>('/pos/stock', { signal, query: { store_id: storeId, variant_id: variantId } }).then((r) => r.data),
    enabled: !!storeId && !!variantId,
    staleTime: 15_000,
  })
}

/** Resolves a scanned/typed barcode or SKU to an item (404 → ApiError NOT_FOUND). */
export function lookupCode(storeId: string, code: string): Promise<PosItem> {
  return api.get<PosItem>('/pos/lookup', { query: { store_id: storeId, code } }).then((r) => r.data)
}

/** Server pricing of the current cart; the terminal never computes totals itself. */
export function usePriceQuery(cart: CartInput | null) {
  return useQuery<PricedCart>({
    queryKey: posKeys.price(cart as CartInput),
    queryFn: ({ signal }) => api.post<PricedCart>('/pos/price', cart, { signal }).then((r) => r.data),
    enabled: !!cart && cart.lines.length > 0,
    placeholderData: (previous) => previous,
    retry: false,
    staleTime: 15_000,
  })
}

export function useCheckoutMutation() {
  const queryClient = useQueryClient()
  const invalidateMoney = useInvalidateMoney()

  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CheckoutInput; idempotencyKey: string }) =>
      api.post<Sale>('/pos/checkout', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: posKeys.all })
      void queryClient.invalidateQueries({ queryKey: salesKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
      // The drawer's expected cash and the customer's points moved too.
      invalidateMoney()
    },
  })
}

export function useHeldSalesQuery(storeId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: [...posKeys.held, storeId],
    queryFn: ({ signal }) => api.get<HeldSale[]>('/pos/held', { signal, query: { store_id: storeId ?? undefined } }).then((r) => r.data),
    enabled,
  })
}

export function fetchHeldSale(id: string): Promise<HeldSale> {
  return api.get<HeldSale>(`/pos/held/${id}`).then((r) => r.data)
}

/** PS-01: a retried hold (lost response, second click) replays instead of holding the cart twice. */
export function useHoldMutation() {
  const queryClient = useQueryClient()
  const key = useIdempotencyKey()

  return useMutation({
    mutationFn: (input: CartInput & { label: string | null }) =>
      api.post<HeldSale>('/pos/held', input, { idempotencyKey: key.keyFor(input) }).then((r) => r.data),
    onSuccess: () => {
      key.settle()
      return queryClient.invalidateQueries({ queryKey: posKeys.held })
    },
    onError: (error) => key.settle(error),
  })
}

export function useDiscardHeldMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/pos/held/${id}`).then(() => undefined),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: posKeys.held }),
  })
}

export function itemLabel(item: { product_name: string; variant_name: string | null }): string {
  return item.variant_name ? `${item.product_name} — ${item.variant_name}` : item.product_name
}
