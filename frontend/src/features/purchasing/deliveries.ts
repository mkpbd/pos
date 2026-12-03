import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import { purchasingKeys, type PurchaseOrder, type SupplierRef } from '@/features/purchasing/api'
import { translate } from '@/i18n/use-i18n'

/**
 * SC5 §2: late-delivery tracking — open purchase orders (ordered / partially received) by their
 * expected date, with follow-ups, expected-date changes and reminder e-mails to the supplier.
 * Rows are normalised tolerantly (flat or nested PO / follow-up fields).
 */

export type DeliveriesView = 'overdue' | 'today' | 'this_week' | 'all_open'

export const DELIVERIES_VIEWS: { value: DeliveriesView; label: string }[] = [
  { value: 'overdue', label: 'Overdue' },
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This week' },
  { value: 'all_open', label: 'All open' },
]

type PersonRef = { id: string; name: string }

export type FollowUp = { id: string; note: string; next_follow_up_on: string | null; by: PersonRef | null; at: string }
export type ExpectedDateChange = { id: string; from: string | null; to: string | null; reason: string; by: PersonRef | null; at: string }

export type ExpectedDelivery = {
  id: string
  number: string
  supplier: SupplierRef | null
  branch: { id: string; name: string } | null
  expected_date: string | null
  original_expected_date: string | null
  days_late: number
  open_lines: number
  open_quantity: string
  open_value: string
  currency?: string
  last_follow_up: FollowUp | null
  reminder_count: number
}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw | null => (v && typeof v === 'object' ? (v as Raw) : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : null)
const person = (v: unknown): PersonRef | null => {
  const p = obj(v)
  return p && typeof p.name === 'string' ? { id: String(p.id ?? ''), name: p.name } : null
}

export function toFollowUp(raw: unknown, i = 0): FollowUp {
  const r = obj(raw) ?? {}
  return {
    id: String(r.id ?? i),
    note: str(r.note) ?? '',
    next_follow_up_on: str(r.next_follow_up_on),
    by: person(r.created_by ?? r.by ?? r.user),
    at: str(r.created_at ?? r.at ?? r.date) ?? '',
  }
}

export function toDateChange(raw: unknown, i = 0): ExpectedDateChange {
  const r = obj(raw) ?? {}
  return {
    id: String(r.id ?? i),
    from: str(r.from ?? r.old_expected_date ?? r.previous_expected_date ?? r.from_date),
    to: str(r.to ?? r.new_expected_date ?? r.expected_date ?? r.to_date),
    reason: str(r.reason) ?? '',
    by: person(r.changed_by ?? r.created_by ?? r.by ?? r.user),
    at: str(r.created_at ?? r.changed_at ?? r.at) ?? '',
  }
}

export function toExpectedDelivery(raw: unknown): ExpectedDelivery {
  const r = obj(raw) ?? {}
  const po = obj(r.purchase_order) ?? r
  const last = r.last_follow_up ?? null
  return {
    id: String(r.purchase_order_id ?? po.id ?? ''),
    number: str(po.number) ?? '',
    supplier: (obj(r.supplier) ?? obj(po.supplier)) as SupplierRef | null,
    branch: (obj(r.branch) ?? obj(po.branch)) as { id: string; name: string } | null,
    expected_date: str(r.expected_date ?? po.expected_date),
    original_expected_date: str(r.original_expected_date ?? po.original_expected_date),
    days_late: Number(r.days_late ?? 0) || 0,
    open_lines: Number(r.open_lines_count ?? r.open_lines ?? 0) || 0,
    open_quantity: str(r.open_quantity) ?? '0',
    open_value: str(r.open_value) ?? '0.00',
    currency: str(r.currency ?? po.currency) ?? undefined,
    last_follow_up: last ? toFollowUp(last) : null,
    reminder_count: Number(r.reminder_count ?? r.reminders_count ?? 0) || 0,
  }
}

/** The list request for a view (also what the export repeats). */
export function deliveriesQuery(view: DeliveriesView, supplierId: string, branchId: string) {
  return { view, supplier_id: supplierId || undefined, branch_id: branchId || undefined }
}

/** "3 days late" / "1 day late" / "Due today" / "Due in 2 days". */
export function daysLateLabel(days: number): string {
  if (days > 0) return translate('purchasing.deliveries.daysLate', { count: days })
  if (days === 0) return translate('purchasing.deliveries.dueToday')
  return translate('purchasing.deliveries.dueIn', { count: -days })
}

/** The PO detail's first promised date, date history and follow-ups (top level or under `delivery_tracking`), in the order sent. */
export function orderTracking(order: PurchaseOrder): { original: string | null; changes: ExpectedDateChange[]; followUps: FollowUp[] } {
  const tracking = order.delivery_tracking ?? {}
  return {
    original: order.original_expected_date ?? tracking.original_expected_date ?? null,
    changes: (order.expected_date_history ?? tracking.expected_date_history ?? []).map(toDateChange),
    followUps: (order.follow_ups ?? tracking.follow_ups ?? []).map(toFollowUp),
  }
}

export function useExpectedDeliveriesQuery(params: ReturnType<typeof deliveriesQuery> & { page?: number }) {
  return useQuery<Paginated<ExpectedDelivery>>({
    queryKey: [...purchasingKeys.all, 'expected-deliveries', params],
    queryFn: ({ signal }) =>
      api.get<unknown[]>('/purchasing/expected-deliveries', { signal, query: params }).then((r) => {
        const page = toPaginated(r)
        return { ...page, items: page.items.map(toExpectedDelivery) }
      }),
    placeholderData: keepPreviousData,
  })
}

function useInvalidatePurchasing() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: purchasingKeys.all })
}

export function useChangeExpectedDateMutation() {
  const invalidate = useInvalidatePurchasing()
  return useMutation({
    mutationFn: ({ id, expected_date, reason }: { id: string; expected_date: string; reason: string }) =>
      api.patch<PurchaseOrder>(`/purchasing/orders/${id}/expected-date`, { expected_date, reason }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useAddFollowUpMutation() {
  const invalidate = useInvalidatePurchasing()
  return useMutation({
    mutationFn: ({ id, note, next_follow_up_on }: { id: string; note: string; next_follow_up_on?: string }) =>
      api.post<unknown>(`/purchasing/orders/${id}/follow-ups`, { note, ...(next_follow_up_on ? { next_follow_up_on } : {}) }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** E-mails the supplier a reminder with the PO PDF; at most one per order per day (429 otherwise). */
export function useRemindSupplierMutation() {
  const invalidate = useInvalidatePurchasing()
  return useMutation({
    mutationFn: ({ id, to, message }: { id: string; to?: string; message?: string }) =>
      api.post<{ emailed_to?: string } | null>(`/purchasing/orders/${id}/remind`, { ...(to ? { to } : {}), ...(message ? { message } : {}) }).then((r) => r.data),
    onSuccess: invalidate,
  })
}
