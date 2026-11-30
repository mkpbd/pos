import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { LineValue } from '@/components/common/line-values'
import { api } from '@/lib/api/client'
import { procurementKeys } from '@/features/procurement/api'
import { inventoryKeys, variantLabel, type Adjustment, type BatchRef, type MovementType, type StoreRef, type VariantRef } from '@/features/inventory/api'

/**
 * SC6: batch trace and recall (GET /inventory/batches/{id}/trace, POST …/recall and …/lift-recall,
 * GET /inventory/recalls), the near-expiry worklist (GET /inventory/near-expiry) and write-off
 * approval (POST /inventory/adjustments/{id}/approve | reject).
 */

export const RECALL_PERMISSION = 'inventory.recall'
export const APPROVE_WRITE_OFF_PERMISSION = 'inventory.approve_write_off'

type Party = { id: string; name: string | null } | null

/** A capped list: newest first, at most 500 rows, and the full count. */
export type TraceList<T> = { rows: T[]; count: number }

type TraceRow = { date: string | null; store: StoreRef | null; quantity: string }
export type TraceReceipt = TraceRow & { id: string; number: string | null; supplier: Party }
/** Transfers, opening stock, adjustments / stocktakes and purchase returns; signed quantity (positive = into the store). */
export type TraceMove = TraceRow & { type: MovementType; reference_type: string | null; reference_id: string | null; number: string | null; reason: string | null; supplier: Party }
/** `customer` only with customers.view: the name ("Walk-in" / "Guest" without one) and the masked phone. */
export type TraceSale = TraceRow & { id: string; number: string | null; customer?: { id: string | null; name: string | null; phone_masked: string | null } }
export type TraceReturn = TraceRow & { kind: 'sale_return' | 'web_return'; id: string; number: string | null }

export type BatchRecall = {
  state: 'active' | 'lifted'
  reason: string | null
  blocks_sales: boolean
  recalled_at: string | null
  recalled_by: Party
  lifted_at: string | null
  lifted_by: Party
  lift_note: string | null
  /** Customers texted for this recall. */
  notified: number
}

export type BatchTrace = {
  batch: BatchRef & { manufactured_on: string | null; variant: VariantRef | null; recall: BatchRecall | null }
  totals: { received: string; sold: string; returned_by_customers: string; returned_to_supplier: string; written_off: string; on_hand: string }
  on_hand: { store: StoreRef | null; quantity: string }[]
  receipts: TraceList<TraceReceipt>
  moves: TraceList<TraceMove>
  sales: TraceList<TraceSale>
  web_orders: TraceList<TraceSale>
  returns: TraceList<TraceReturn>
  /** With inventory.recall: what a recall would text (the template filled in) and to how many phones. */
  recall_preview: { sms_ready: boolean; template_enabled: boolean; recipients: number; message: string } | null
}

export function useBatchTraceQuery(id: string | undefined) {
  return useQuery({
    queryKey: [...inventoryKeys.all, 'batch-trace', id],
    queryFn: ({ signal }) => api.get<BatchTrace>(`/inventory/batches/${id}/trace`, { signal }).then((r) => r.data),
    enabled: !!id,
  })
}

export type RecallInput = { reason: string; block_sales: boolean; notify_customers: boolean; message?: string }
/** `notices` is null when customers are not texted. */
export type RecallResult = { batch: BatchTrace['batch']; notices: { recipients: number; queued: number; skipped: number; failed: number; already_notified: number } | null }

function useInvalidateInventory() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: inventoryKeys.all })
}

/** Idempotent (Idempotency-Key required): pass the same key when retrying. */
export function useRecallBatchMutation() {
  const invalidate = useInvalidateInventory()
  return useMutation({
    mutationFn: ({ id, input, idempotencyKey }: { id: string; input: RecallInput; idempotencyKey: string }) =>
      api.post<RecallResult>(`/inventory/batches/${id}/recall`, input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useLiftRecallMutation() {
  const invalidate = useInvalidateInventory()
  return useMutation({
    mutationFn: ({ id, note, idempotencyKey }: { id: string; note: string; idempotencyKey: string }) =>
      api.post<unknown>(`/inventory/batches/${id}/lift-recall`, { note }, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export type RecallRow = {
  batch: BatchRef
  variant: VariantRef | null
  reason: string | null
  recalled_at: string
  recalled_by: Party
  blocks_sales: boolean
  state: 'active' | 'lifted'
  lifted_at: string | null
  on_hand: string
  /** Customers texted for the current recall. */
  notified: number
}

/** Newest recall first, at most 500 (not paged). */
export function useRecallsQuery() {
  return useQuery({
    queryKey: [...inventoryKeys.all, 'recalls'],
    queryFn: ({ signal }) => api.get<RecallRow[]>('/inventory/recalls', { signal }).then((r) => r.data),
  })
}

export type NearExpiryRow = {
  batch: BatchRef
  variant: VariantRef | null
  store: StoreRef | null
  /** Negative = already expired (organization's local days). */
  days_left: number
  is_expired: boolean
  quantity: string
  /** Null without products.view_cost. */
  value: string | null
  /** The last supplier (latest goods receipt of the batch). */
  supplier: { id: string; name: string } | null
}

export type NearExpiryQuery = { days?: number; store_id?: string; supplier_id?: string }
/** At most 500 rows (soonest expiry first); `count` and `total_value` cover every match. */
export type NearExpiryList = { rows: NearExpiryRow[]; days: number | null; count: number; total_value: string | null }

export function useNearExpiryQuery(params: NearExpiryQuery) {
  return useQuery<NearExpiryList>({
    queryKey: [...inventoryKeys.all, 'near-expiry', params],
    queryFn: ({ signal }) => api.get<NearExpiryRow[]>('/inventory/near-expiry', { signal, query: params }).then((r) => {
      const meta = r.meta as { days?: number; count?: number; total_value?: string | null }
      return { rows: r.data, days: meta.days ?? null, count: meta.count ?? r.data.length, total_value: meta.total_value ?? null }
    }),
    placeholderData: (previous) => previous,
  })
}

/** Approve or reject a write-off; refreshes stock and the approvals inbox. */
export function useAdjustmentDecisionMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, action, reason, idempotencyKey }: { id: string; action: 'approve' | 'reject'; reason?: string; idempotencyKey: string }) =>
      api.post<Adjustment>(`/inventory/adjustments/${id}/${action}`, action === 'reject' ? { reason } : undefined, { idempotencyKey }).then((r) => r.data),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: inventoryKeys.all }), queryClient.invalidateQueries({ queryKey: procurementKeys.approvals })]),
  })
}

/** A near-expiry row handed to the write-off or the direct return form (router state). */
export type StockLinePrefill = { store_id: string; supplier_id: string | null; variant: VariantRef; batch: BatchRef; quantity: string }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function prefillOf(state: unknown): StockLinePrefill | null {
  const p = isObj(state) ? state.prefill : null
  return isObj(p) && typeof p.store_id === 'string' && isObj(p.variant) && isObj(p.batch) ? (p as StockLinePrefill) : null
}

/** The prefilled line: the batch, and the quantity as given (signed by the caller). */
export function prefillLine(p: StockLinePrefill, quantity: string): LineValue {
  return {
    variant: {
      id: p.variant.id,
      label: variantLabel(p.variant),
      sku: p.variant.sku,
      unit_code: p.variant.unit_code,
      allow_decimal: p.variant.allow_decimal,
      track_stock: true,
      track_batches: p.variant.track_batches,
      track_serials: p.variant.track_serials ?? false,
      tax_rate: null,
    },
    quantity,
    unit_cost: '',
    tax_rate: '',
    batch_number: '',
    expires_on: '',
    batch_id: p.batch.id,
    discount_percent: '',
    bonus_quantity: '',
  }
}
