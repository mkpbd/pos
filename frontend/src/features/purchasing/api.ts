import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import type { BatchRef, StoreRef } from '@/features/inventory/api'
import { inventoryKeys } from '@/features/inventory/api'
import type { ChargeInput, ReceiptCharge } from '@/features/landed-cost/api'
import { useInvalidateMoney as useInvalidateLedger } from '@/features/payments/api'
import type { AllocationInput, BillStatus, ReceiptAllocation } from '@/features/purchasing/bills'
import type { BillDiscountType } from '@/features/purchasing/receipt-pricing'
import type { ReceiptStatus } from '@/features/purchasing/quality'
import { enumLabel } from '@/i18n/labels'
import { currentI18n } from '@/i18n/use-i18n'

export type PurchaseOrderStatus = 'draft' | 'pending_approval' | 'ordered' | 'partially_received' | 'received' | 'cancelled' | 'closed'
export type PaymentMethod = 'cash' | 'bank_transfer' | 'mobile_banking' | 'cheque' | 'card' | 'other'

export type SupplierRef = { id: string; code: string; name: string }

export type PurchaseLine = {
  id: string
  variant: { id: string; product_name: string; variant_name: string | null; sku: string; unit_code: string | null; allow_decimal: boolean; track_batches: boolean; track_serials?: boolean } | null
  /** ST2d receipt lines: the serial numbers received. */
  serials?: string[]
  batch?: BatchRef | null
  quantity: string
  received_quantity?: string
  returned_quantity?: string
  purchase_order_line_id?: string | null
  goods_receipt_line_id?: string
  unit_cost: string
  tax_rate: string
  /** ST2a: line discount % and free units (order and receipt lines). */
  discount_percent?: string
  bonus_quantity?: string
  /** ST2a receipts: line subtotal ÷ (quantity + free quantity) — what each unit in stock cost. */
  effective_unit_cost?: string | null
  line_subtotal: string
  line_tax: string
  line_total: string
  /** SC3 receipts: charges allocated to the line, and the unit cost the stock entered at. */
  landed_cost?: string | null
  landed_unit_cost?: string | null
  /** Σ posted landed cost vouchers allocated to the line later. */
  voucher_landed_cost?: string | null
  /** SC4b receipt lines: the line's share of the bill discount; the PO net unit cost and the variance % (null without a PO line). */
  bill_discount_amount?: string | null
  ordered_unit_cost?: string | null
  price_variance_percent?: string | null
  /** SC5 receipt lines: units rejected at the quality check (quantity stays the delivered one), why, and the accepted rest. */
  rejected_quantity?: string | null
  rejection_reason?: string | null
  rejection_note?: string | null
  accepted_quantity?: string | null
  /** SC8: the line was entered in a pack (null = pieces): which, how many, its units (snapshot) and the price per pack when given. */
  pack_barcode_id?: string | null
  pack_quantity?: string | null
  units_per_pack?: string | null
  pack_name?: string | null
  pack_unit_cost?: string | null
}

type DocumentBase = {
  id: string
  number: string
  supplier: SupplierRef | null
  store: StoreRef | null
  currency: string
  subtotal: string
  tax_total: string
  total: string
  notes: string | null
  created_at: string
  lines?: PurchaseLine[]
}

type PersonRef = { id: string; name: string }

/** SC2 approval fields (present when the API sends them). */
export type PurchaseOrderApproval = {
  approval_level?: 'none' | 'manager' | 'high' | null
  /** Created from an approved requisition / RFQ award within the approved amount. */
  pre_approved?: boolean
  /** The approved requisition amount the order is pre-approved for, and the ceiling (+5 %). */
  pre_approved_amount?: string | null
  pre_approval_limit?: string | null
  /** Drafts: whether submitting needs an approval, and at which level. */
  submit_requires_approval?: boolean
  submit_approval_level?: 'none' | 'manager' | 'high' | null
  history?: { from_status?: string | null; to_status?: string; status?: string; at: string; user?: PersonRef | null; note?: string | null }[]
  requisition?: { id: string; number: string } | null
  rfq?: { id: string; number: string } | null
  created_by?: PersonRef | null
  submitted_by?: PersonRef | null
  submitted_at?: string | null
  approved_by?: PersonRef | null
  approved_at?: string | null
  rejected_by?: PersonRef | null
  rejected_at?: string | null
  rejection_reason?: string | null
  can_approve?: boolean
}

export type PurchaseOrder = DocumentBase & PurchaseOrderApproval & {
  status: PurchaseOrderStatus
  order_date: string
  expected_date: string | null
  ordered_at: string | null
  /** ST2a: closed short — the rest is no longer expected. */
  closed_at?: string | null
  close_reason?: string | null
  /** ST2b: last e-mailed to the supplier. */
  emailed_at?: string | null
  emailed_to?: string | null
  /** SC5: the first promised date (kept when the expected date changes), its changes and the follow-ups. */
  original_expected_date?: string | null
  expected_date_history?: unknown[]
  follow_ups?: unknown[]
  /** SC5 detail: the same, nested (as GET /purchasing/orders/{id} sends it). */
  delivery_tracking?: { original_expected_date?: string | null; expected_date_history?: unknown[]; follow_ups?: unknown[]; reminder_count?: number } | null
}
export type GoodsReceipt = DocumentBase & {
  purchase_order_id: string | null
  supplier_invoice_number: string | null
  invoice_date: string
  due_date: string | null
  /** SC3 landed cost: charges on the receipt and the totals they make. */
  charges?: ReceiptCharge[]
  goods_total?: string | null
  charges_total?: string | null
  charges_tax_total?: string | null
  landed_total?: string | null
  /** What the main supplier invoiced: total + charges (with tax) not billed by another supplier. */
  payable_total?: string | null
  /** Landed cost vouchers posted against this receipt later. */
  landed_cost_vouchers?: { id: string; number: string; voucher_date?: string; amount?: string | null }[]
  /** SC4a: how much of the bill is paid, and by which payments / returns. */
  paid?: string
  open?: string
  payment_status?: BillStatus
  allocations?: ReceiptAllocation[]
  /** SC4b: the whole-bill discount as entered and the amount spread over the lines. */
  bill_discount_type?: BillDiscountType | null
  bill_discount_value?: string | null
  bill_discount_total?: string | null
  /** SC4b: who approved prices above the order's tolerance, and when. */
  variance_approved_by?: PersonRef | null
  variance_approved_at?: string | null
  /** SC4b, on the POST response: non-blocking notes (e.g. above the supplier's catalog price). */
  warnings?: ReceiptWarning[]
  /** SC5: awaiting_inspection = nothing in stock or owed yet (missing = posted). */
  status?: ReceiptStatus
}
export type ReceiptWarning = string | { message?: string; line?: number; [key: string]: unknown }
/** ST2a: `goods_receipt_id` is null for a return without a receipt. SC4b: last e-mailed (debit note). */
export type PurchaseReturn = DocumentBase & { goods_receipt_id: string | null; reason: string; emailed_at?: string | null; emailed_to?: string | null }

export type SupplierPayment = {
  id: string
  number: string
  supplier: SupplierRef | null
  currency: string
  amount: string
  method: PaymentMethod
  reference: string | null
  paid_on: string
  notes: string | null
} & VoidState

/** ST1: voiding books the opposite ledger entry (cash back into / out of the drawer); the row stays, marked void. */
export type VoidState = {
  voided_at?: string | null
  voided_by?: { id: string; name: string | null } | null
  void_reason?: string | null
}

/** ST1: money a supplier gives back (overpayment, credit for returned goods); cash goes into the drawer. */
export type SupplierRefund = {
  id: string
  number: string
  supplier: SupplierRef | null
  branch_id?: string | null
  branch?: { id: string; name: string } | null
  currency: string
  amount: string
  method: PaymentMethod
  method_label?: string
  reference: string | null
  received_on: string
  notes: string | null
  created_at?: string
} & VoidState

/** Statement entries; refunds increase what is owed (they reverse a payment), voids reverse their entry. */
export type StatementEntry = { date: string; type: 'goods_receipt' | 'receipt_charge' | 'landed_cost_voucher' | 'purchase_return' | 'payment' | 'refund' | 'payment_void' | 'refund_void'; id: string; number: string; reference: string | null; amount: string; balance: string }
export type SupplierStatement = { supplier: SupplierRef; opening_balance: string; entries: StatementEntry[]; closing_balance: string }

/** SC8: `pack_barcode_id` + `pack_quantity` (+ `pack_unit_cost`) instead of `quantity` (+ `unit_cost`) for a line in packs. */
type LineInput = { variant_id: string; quantity?: string; pack_barcode_id?: string | null; pack_quantity?: string; pack_unit_cost?: string; unit_cost?: string | null; tax_rate?: string | null; discount_percent?: string; bonus_quantity?: string; batch_number?: string; expires_on?: string | null; purchase_order_line_id?: string; serials?: string[]; rejected_quantity?: string; rejection_reason?: string; rejection_note?: string | null }

export type PurchaseOrderInput = { supplier_id: string; store_id: string; order_date: string; expected_date: string | null; notes: string | null; lines: LineInput[] }
export type GoodsReceiptInput = {
  supplier_id: string
  store_id: string
  purchase_order_id: string | null
  supplier_invoice_number: string | null
  invoice_date: string
  due_date: string | null
  notes: string | null
  lines: LineInput[]
  charges?: ChargeInput[]
  /** SC4b: whole-bill discount, and the approval of prices above the order's tolerance. */
  bill_discount?: { type: BillDiscountType; value: string }
  approve_variance?: boolean
}

export const purchasingKeys = { all: ['purchasing'] as const }

type Query = Record<string, string | number | boolean | undefined>

function usePaged<T>(path: string, params: Query) {
  return useQuery<Paginated<T>>({
    queryKey: [...purchasingKeys.all, path, params],
    queryFn: ({ signal }) => api.get<T[]>(path, { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

function useDocument<T>(path: string | null) {
  return useQuery({
    queryKey: [...purchasingKeys.all, 'document', path],
    queryFn: ({ signal }) => api.get<T>(path as string, { signal }).then((r) => r.data),
    enabled: !!path,
  })
}

export const usePurchaseOrdersQuery = (params: Query) => usePaged<PurchaseOrder>('/purchasing/orders', params)
export const useReceiptsQuery = (params: Query) => usePaged<GoodsReceipt>('/purchasing/receipts', params)
export const useReturnsQuery = (params: Query) => usePaged<PurchaseReturn>('/purchasing/returns', params)
export const usePaymentsQuery = (params: Query) => usePaged<SupplierPayment>('/purchasing/payments', params)
export const useSupplierRefundsQuery = (params: Query) => usePaged<SupplierRefund>('/purchasing/supplier-refunds', params)
export const usePurchaseOrderQuery = (id?: string) => useDocument<PurchaseOrder>(id ? `/purchasing/orders/${id}` : null)
export const useReceiptQuery = (id?: string) => useDocument<GoodsReceipt>(id ? `/purchasing/receipts/${id}` : null)
export const usePurchaseReturnQuery = (id?: string) => useDocument<PurchaseReturn>(id ? `/purchasing/returns/${id}` : null)

/** ST2b: printable documents. */
export const purchaseOrderPdfPath = (id: string): string => `/purchasing/orders/${id}/pdf`
export const receiptPdfPath = (id: string): string => `/purchasing/receipts/${id}/pdf`
/** SC4b: the debit note of a purchase return. */
export const debitNotePdfPath = (id: string): string => `/purchasing/returns/${id}/document`
/** SC5: the rejection note of a receipt with rejected lines. */
export const rejectionNotePdfPath = (id: string): string => `/purchasing/receipts/${id}/rejection-note`

export function useSupplierStatementQuery(supplierId: string | null, params: { from?: string; to?: string }) {
  return useQuery({
    queryKey: [...purchasingKeys.all, 'statement', supplierId, params],
    queryFn: ({ signal }) => api.get<SupplierStatement>(`/purchasing/suppliers/${supplierId}/statement`, { signal, query: params }).then((r) => r.data),
    enabled: !!supplierId,
  })
}

export function useSupplierBalancesQuery(supplierIds: string[], enabled: boolean) {
  return useQuery({
    queryKey: [...purchasingKeys.all, 'balances', supplierIds],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams()
      supplierIds.forEach((id) => query.append('supplier_ids[]', id))
      return api.get<Record<string, string>>(`/purchasing/supplier-balances?${query.toString()}`, { signal }).then((r) => r.data)
    },
    enabled: enabled && supplierIds.length > 0,
  })
}

function useInvalidate() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: purchasingKeys.all })
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.all })
  }
}

export function useSavePurchaseOrderMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: PurchaseOrderInput }) =>
      (id ? api.put<PurchaseOrder>(`/purchasing/orders/${id}`, input) : api.post<PurchaseOrder>('/purchasing/orders', input)).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function usePurchaseOrderStatusMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, action, reason, idempotencyKey }: { id: string; action: 'place' | 'cancel' | 'close'; reason?: string; idempotencyKey?: string }) =>
      api.post<PurchaseOrder>(`/purchasing/orders/${id}/${action}`, reason === undefined ? undefined : { reason }, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** ST2b: e-mail the order PDF to the supplier (`to` defaults to the supplier's address on the server). */
export function useEmailPurchaseOrderMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, to }: { id: string; to?: string }) =>
      api.post<{ emailed_at: string; emailed_to: string }>(`/purchasing/orders/${id}/email`, to ? { to } : {}).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** SC4b: e-mail the debit note PDF to the supplier (`to` defaults to the supplier's address on the server). */
export function useEmailPurchaseReturnMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, to, message }: { id: string; to?: string; message?: string }) =>
      api.post<{ emailed_at: string; emailed_to: string }>(`/purchasing/returns/${id}/email`, { ...(to ? { to } : {}), ...(message ? { message } : {}) }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function usePostReceiptMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    // SC4b: warnings may come on the receipt or next to it in meta.
    // PU-01: the same key on a retry replays the first answer instead of posting the receipt twice.
    mutationFn: ({ input, idempotencyKey }: { input: GoodsReceiptInput; idempotencyKey: string }) =>
      api.post<GoodsReceipt>('/purchasing/receipts', input, { idempotencyKey }).then((r) => {
        const warnings = r.data.warnings ?? (r.meta as { warnings?: ReceiptWarning[] }).warnings
        return warnings ? { ...r.data, warnings } : r.data
      }),
    onSuccess: invalidate,
  })
}

export type InspectionLine = { line_id: string; rejected_quantity: string; rejection_reason?: string; rejection_note?: string | null }

/** SC5: complete a receipt awaiting inspection — it posts like a one-step receipt (idempotent). */
export function useInspectReceiptMutation(receiptId: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ lines, idempotencyKey }: { lines: InspectionLine[]; idempotencyKey: string }) =>
      api.post<GoodsReceipt>(`/purchasing/receipts/${receiptId}/inspect`, { lines }, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** SC5: drop a receipt still awaiting inspection (nothing was posted). */
export function useDiscardReceiptMutation(receiptId: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: () => api.post<unknown>(`/purchasing/receipts/${receiptId}/discard`).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function usePostReturnMutation(receiptId: string) {
  const invalidate = useInvalidate()
  return useMutation({
    // PU-02: idempotent like the direct return.
    mutationFn: ({ input, idempotencyKey }: { input: { reason: string; notes: string | null; lines: { goods_receipt_line_id: string; quantity: string; serials?: string[] }[] }; idempotencyKey: string }) =>
      api.post<PurchaseReturn>(`/purchasing/receipts/${receiptId}/returns`, input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** ST2a: a return without a goods receipt; an empty unit cost credits the current average cost. */
export type DirectReturnInput = {
  supplier_id: string
  store_id: string
  reason: string
  notes: string | null
  lines: { variant_id: string; quantity: string; batch_id?: string | null; unit_cost?: string; serials?: string[] }[]
}

/** Idempotent: pass the same key when retrying the same return. */
export function usePostDirectReturnMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: DirectReturnInput; idempotencyKey: string }) =>
      api.post<PurchaseReturn>('/purchasing/returns', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export type SupplierPaymentInput = {
  supplier_id: string
  branch_id: string | null
  amount: string
  method: PaymentMethod
  reference: string | null
  paid_on: string
  notes: string | null
  /** SC4a: the bills it pays (the rest stays an advance); neither given = oldest due first on the server. */
  allocations?: AllocationInput[]
  auto_allocate?: boolean
}
export type SupplierRefundInput = Omit<SupplierPaymentInput, 'paid_on' | 'allocations' | 'auto_allocate'> & { received_on: string }

/** Money moved (ST1): purchasing documents, and the payments ledger / cash drawer. */
function useInvalidateMoney() {
  const invalidate = useInvalidate()
  const invalidateLedger = useInvalidateLedger()
  return () => {
    invalidate()
    invalidateLedger()
  }
}

/** Idempotent: pass the same key when retrying the same payment. */
export function useRecordPaymentMutation() {
  const invalidate = useInvalidateMoney()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: SupplierPaymentInput; idempotencyKey: string }) =>
      api.post<SupplierPayment>('/purchasing/payments', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** Idempotent: pass the same key when retrying the same refund. */
export function useRecordRefundMutation() {
  const invalidate = useInvalidateMoney()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: SupplierRefundInput; idempotencyKey: string }) =>
      api.post<SupplierRefund>('/purchasing/supplier-refunds', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export type VoidKind = 'payment' | 'refund'

export function useVoidSupplierMoneyMutation() {
  const invalidate = useInvalidateMoney()
  return useMutation({
    mutationFn: ({ kind, id, reason }: { kind: VoidKind; id: string; reason: string }) =>
      api.post<SupplierPayment | SupplierRefund>(`/purchasing/${kind === 'payment' ? 'payments' : 'supplier-refunds'}/${id}/void`, { reason }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export const PO_STATUS: Record<PurchaseOrderStatus, { label: string; variant: 'outline' | 'soft' | 'warning' | 'success' | 'destructive' }> = {
  draft: { label: 'Draft', variant: 'outline' },
  pending_approval: { label: 'Pending approval', variant: 'warning' },
  ordered: { label: 'Ordered', variant: 'soft' },
  partially_received: { label: 'Partially received', variant: 'warning' },
  received: { label: 'Received', variant: 'success' },
  cancelled: { label: 'Cancelled', variant: 'destructive' },
  closed: { label: 'Closed short', variant: 'outline' },
}

export const PAYMENT_METHODS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  mobile_banking: 'Mobile banking',
  cheque: 'Cheque',
  card: 'Card',
  other: 'Other',
}

/** A purchase order status in the current language (BN2b). */
export const poStatusLabel = (status: string): string =>
  enumLabel(currentI18n().t, 'purchasing.poStatus', status, PO_STATUS[status as PurchaseOrderStatus]?.label ?? status)

/** A supplier payment / refund method in the current language ("Other" only on older entries). */
export const supplierMethodLabel = (method: string): string =>
  method === 'other' ? currentI18n().t('purchasing.method.other') : enumLabel(currentI18n().t, 'common.method', method, PAYMENT_METHODS[method as PaymentMethod] ?? method)

export const today = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
