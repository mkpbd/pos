import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import { purchasingKeys } from '@/features/purchasing/api'
import { addDecimal, compareDecimal, isZeroDecimal, MONEY_PATTERN, subtractDecimal, sumDecimals } from '@/lib/money'
import { enumLabel } from '@/i18n/labels'
import { currentI18n, translate } from '@/i18n/use-i18n'

/**
 * SC4a: supplier bills paid bill by bill. Allocations only say which documents a payment, return
 * or advance settles; the supplier balance stays as the statement computes it.
 */

/** Documents that increase what we owe (the "bills"); a refund consumes our credit. */
export type DebitType = 'goods_receipt' | 'receipt_charge' | 'landed_cost_voucher' | 'opening_balance' | 'refund'
/** Documents that reduce what we owe. */
export type CreditType = 'payment' | 'purchase_return' | 'opening_balance'
export type BillStatus = 'open' | 'partly_paid' | 'paid'

export type SupplierBill = {
  type: DebitType
  /** Null only for the opening balance. */
  id: string | null
  number: string | null
  supplier: { id: string; name: string } | null
  date: string
  due_date: string | null
  days_overdue: number | null
  amount: string
  paid: string
  open: string
  status: BillStatus
}

export type SupplierAllocation = { id: string; debit_type: DebitType; debit_id: string | null; number: string | null; amount: string; allocated_on: string | null }

export type SupplierCredit = {
  credit_type: CreditType
  credit_id: string | null
  number: string | null
  date: string | null
  amount: string
  allocated: string
  unallocated: string
  allocations: SupplierAllocation[]
}

export type SupplierAllocations = { credits: SupplierCredit[]; unallocated_total: string }

/** What a payment, return or advance is applied to. */
export type AllocationInput = { debit_type: DebitType; debit_id: string | null; amount: string }

/** On a receipt (GET /purchasing/receipts/{id}): the payments and returns applied to it. */
export type ReceiptAllocation = { credit_type: CreditType; credit_id: string | null; number: string | null; date: string | null; amount: string }

export const DEBIT_LABELS: Record<DebitType, string> = {
  goods_receipt: 'Purchase',
  receipt_charge: 'Charge',
  landed_cost_voucher: 'Landed cost',
  opening_balance: 'Opening balance',
  refund: 'Refund received',
}

export const CREDIT_LABELS: Record<CreditType, string> = {
  payment: 'Payment',
  purchase_return: 'Return',
  opening_balance: 'Opening advance',
}

export const BILL_STATUS: Record<BillStatus, { label: string; variant: 'destructive' | 'warning' | 'success' }> = {
  open: { label: 'Unpaid', variant: 'destructive' },
  partly_paid: { label: 'Partly paid', variant: 'warning' },
  paid: { label: 'Paid', variant: 'success' },
}

/** Where a bill opens, when it has a page of its own. */
export function billPath(bill: { type: DebitType; id: string | null }): string | null {
  if (!bill.id) return null
  if (bill.type === 'goods_receipt') return `/purchasing/receipts/${bill.id}`
  if (bill.type === 'landed_cost_voucher') return `/purchasing/landed-costs/${bill.id}`
  return null
}

/** BN2b: the document kinds and bill statuses in the current language (unknown values as the English label or as sent). */
export const debitLabel = (type: string): string => enumLabel(currentI18n().t, 'purchasing.debit', type, DEBIT_LABELS[type as DebitType] ?? type)
export const creditTypeLabel = (type: string): string => enumLabel(currentI18n().t, 'purchasing.credit', type, CREDIT_LABELS[type as CreditType] ?? type)
export const billStatusLabel = (status: string): string => enumLabel(currentI18n().t, 'purchasing.billStatus', status, BILL_STATUS[status as BillStatus]?.label ?? status)

export const creditKey = (c: Pick<SupplierCredit, 'credit_type' | 'credit_id'>) => `${c.credit_type}:${c.credit_id ?? ''}`
export const creditLabel = (c: Pick<SupplierCredit, 'credit_type' | 'number'>) =>
  c.number ? translate('purchasing.credit.label', { type: creditTypeLabel(c.credit_type), number: c.number }) : creditTypeLabel(c.credit_type)

export const billLabel = (bill: { type: DebitType; number: string | null }) => bill.number ?? debitLabel(bill.type)

export type BillsView = 'overdue' | 'this_week' | 'open' | 'paid'

export const BILLS_VIEWS: { value: BillsView; label: string }[] = [
  { value: 'overdue', label: 'Overdue' },
  { value: 'this_week', label: 'Due this week' },
  { value: 'open', label: 'All open' },
  { value: 'paid', label: 'Paid' },
]

/** The list request for a view: open bills by due date, or the paid ones. */
export function billsQuery(view: BillsView, supplierId: string, branchId: string) {
  const status = view === 'paid' ? 'paid' : 'open'
  const due = view === 'overdue' || view === 'this_week' ? view : 'all'
  return { status, due, supplier_id: supplierId || undefined, branch_id: branchId || undefined }
}

// ---- Allocation maths (exact decimal strings; the server is the authority) ----

export type AllocationValues = Record<string, string>

export const billKey = (bill: { type: DebitType; id: string | null }): string => `${bill.type}:${bill.id ?? ''}`

function fromKey(key: string): { debit_type: DebitType; debit_id: string | null } {
  const at = key.indexOf(':')
  const id = key.slice(at + 1)
  return { debit_type: key.slice(0, at) as DebitType, debit_id: id === '' ? null : id }
}

const isAmount = (v: string | undefined): v is string => !!v && MONEY_PATTERN.test(v.trim())
const filled = (v: string | undefined) => !!v && v.trim() !== ''
const min = (a: string, b: string) => (compareDecimal(a, b) <= 0 ? a : b)

/** Oldest due date first (bills without one by their date), like the server's automatic allocation. */
export function oldestDueFirst<T extends Pick<SupplierBill, 'due_date' | 'date'>>(bills: T[]): T[] {
  return [...bills].sort((a, b) => (a.due_date ?? a.date).localeCompare(b.due_date ?? b.date) || a.date.localeCompare(b.date))
}

/** Spreads `total` over the open bills, oldest due date first; untouched bills are left out. */
export function fillOldestFirst(total: string, bills: Pick<SupplierBill, 'type' | 'id' | 'open' | 'due_date' | 'date'>[]): AllocationValues {
  const values: AllocationValues = {}
  let left = isAmount(total) ? sumDecimals([total]) : '0.00'
  for (const bill of oldestDueFirst(bills)) {
    if (compareDecimal(left, '0') <= 0) break
    if (compareDecimal(bill.open, '0') <= 0) continue
    const take = sumDecimals([min(left, bill.open)])
    values[billKey(bill)] = take
    left = subtractDecimal(left, take, 2)
  }
  return values
}

/** Σ of the amounts typed (blank or invalid boxes count as zero). */
export const allocatedTotal = (values: AllocationValues): string => sumDecimals(Object.values(values))

/** What is not applied to a bill: an advance for a payment, credit left over when applying credit. */
export const unappliedAmount = (total: string, values: AllocationValues): string =>
  subtractDecimal(isAmount(total) ? total : '0', allocatedTotal(values), 2)

export type AllocationProblems = { bills: Record<string, string>; total: string | null }

/** Client-side checks: each amount a valid sum ≤ the bill's open amount, and Σ ≤ the money available. */
export function allocationProblems(total: string, bills: Pick<SupplierBill, 'type' | 'id' | 'open'>[], values: AllocationValues): AllocationProblems {
  const problems: AllocationProblems = { bills: {}, total: null }
  const open = new Map(bills.map((b) => [billKey(b), b.open]))
  for (const [key, value] of Object.entries(values)) {
    if (!filled(value)) continue
    if (!isAmount(value)) problems.bills[key] = translate('purchasing.validation.amount')
    else {
      const max = open.get(key)
      if (max !== undefined && compareDecimal(value.trim(), max) > 0) problems.bills[key] = translate('purchasing.validation.billOver')
    }
  }
  if (isAmount(total) && compareDecimal(allocatedTotal(values), total.trim()) > 0) problems.total = translate('purchasing.validation.billsOver')
  return problems
}

export const hasProblems = (p: AllocationProblems) => p.total !== null || Object.keys(p.bills).length > 0

/** The request list: one entry per bill with a non-zero amount. */
export function toAllocationInput(values: AllocationValues): AllocationInput[] {
  return Object.entries(values)
    .filter(([, v]) => isAmount(v) && !isZeroDecimal(v))
    .map(([key, v]) => ({ ...fromKey(key), amount: v.trim() }))
}

/** Prefill from chosen bills: each at its open amount, and the payment amount is their sum. */
export function prefillFromBills(bills: Pick<SupplierBill, 'type' | 'id' | 'open'>[]): { amount: string; values: AllocationValues } {
  const values = Object.fromEntries(bills.map((b) => [billKey(b), b.open]))
  return { amount: bills.reduce((sum, b) => addDecimal(sum, b.open, 2), '0.00'), values }
}

// ---- API ----

type Query = Record<string, string | number | boolean | undefined>

const keys = { bills: [...purchasingKeys.all, 'supplier-bills'] as const, allocations: [...purchasingKeys.all, 'supplier-allocations'] as const }

/** GET /purchasing/supplier-bills — supplier_id, status (open|paid|all), due (overdue|this_week|all), branch_id; sorted by due date. */
export function useSupplierBillsQuery(params: Query, enabled = true) {
  return useQuery<Paginated<SupplierBill>>({
    queryKey: [...keys.bills, params],
    queryFn: ({ signal }) => api.get<SupplierBill[]>('/purchasing/supplier-bills', { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
    enabled,
  })
}

/** A supplier's open bills for an allocation form (oldest due first). */
export const useOpenBillsQuery = (supplierId: string | null | undefined) =>
  useSupplierBillsQuery({ supplier_id: supplierId ?? undefined, status: 'open', due: 'all', per_page: 100 }, !!supplierId)

type RawCredit = Partial<SupplierCredit> & { type?: CreditType; id?: string | null }

/** GET /purchasing/suppliers/{id}/allocations — credits with what is applied, and the advance. */
export function useSupplierAllocationsQuery(supplierId: string | null | undefined) {
  return useQuery({
    queryKey: [...keys.allocations, supplierId],
    queryFn: ({ signal }) =>
      api.get<{ credits?: RawCredit[]; unallocated_total?: string; advance?: string }>(`/purchasing/suppliers/${supplierId}/allocations`, { signal }).then((r): SupplierAllocations => ({
        credits: (r.data.credits ?? []).map((c) => ({
          credit_type: (c.credit_type ?? c.type) as CreditType,
          credit_id: c.credit_id ?? c.id ?? null,
          number: c.number ?? null,
          date: c.date ?? null,
          amount: c.amount ?? '0.00',
          allocated: c.allocated ?? '0.00',
          unallocated: c.unallocated ?? '0.00',
          allocations: c.allocations ?? [],
        })),
        unallocated_total: r.data.unallocated_total ?? r.data.advance ?? '0.00',
      })),
    enabled: !!supplierId,
  })
}

function useInvalidatePurchasing() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: purchasingKeys.all })
}

/** POST /purchasing/suppliers/{id}/allocations — applies an advance or a return to open bills (idempotent). */
export function useApplyCreditMutation() {
  const invalidate = useInvalidatePurchasing()
  return useMutation({
    mutationFn: ({ supplierId, input, idempotencyKey }: { supplierId: string; input: { credit_type: CreditType; credit_id: string | null; allocations: AllocationInput[] }; idempotencyKey: string }) =>
      api.post<unknown>(`/purchasing/suppliers/${supplierId}/allocations`, input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** DELETE /purchasing/supplier-allocations/{id} — the bill re-opens and the credit is free again. */
export function useUnapplyMutation() {
  const invalidate = useInvalidatePurchasing()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/purchasing/supplier-allocations/${id}`),
    onSuccess: invalidate,
  })
}
