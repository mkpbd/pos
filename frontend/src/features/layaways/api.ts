import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Paginated, toPaginated } from '@/lib/api/client'
import type { CartInput } from '@/features/pos/api'
import type { Sale } from '@/features/sales/api'
import { salesKeys } from '@/features/sales/api'
import type { MobileWallet, MoneyMethod } from '@/lib/payment-methods'

/**
 * LAY1: layaways — the customer pays a deposit, the shop sets the goods aside, and the
 * customer pays the rest by the due date and collects. Deposits are real money in the
 * drawer; the pickup is a normal sale paid by the deposits at the prices agreed.
 */

export type LayawayStatus = 'open' | 'completed' | 'cancelled'
/** The list filter: `overdue` = open and past its due date. */
export type LayawayFilter = LayawayStatus | 'overdue'

export type LayawaySettings = {
  is_enabled: boolean
  /** Least deposit as a share of the total (0 = any deposit). */
  min_deposit_percent: number
  /** Longest a layaway can run, in days. */
  max_days: number
  /** Share of the deposits kept when a layaway is cancelled (0 = refund all). */
  forfeit_percent: number
  /** Remind the customer this many days before the due date (0 = only on the day). */
  reminder_days: number
}

export type LayawaySummary = {
  id: string
  number: string
  status: LayawayStatus
  overdue: boolean
  customer: { id: string; code: string; name: string; phone: string | null } | null
  store: { id: string; code: string; name: string } | null
  branch: { id: string; name: string | null }
  currency: string
  total: string
  deposit_total: string
  balance: string
  due_date: string
  lines_count: number
  completed_sale: { id: string; number: string | null } | null
  completed_at: string | null
  cancelled_at: string | null
  created_at: string
}

export type LayawayLine = {
  id: string
  variant_id: string
  product_name: string
  variant_name: string | null
  sku: string | null
  unit_code: string | null
  quantity: string
  unit_price: string
  price_source: string
  discount_amount: string
  tax_rate: string
  tax_amount: string
  line_total: string
}

export type LayawayPaymentKind = 'deposit' | 'refund' | 'forfeit'

export type LayawayPayment = {
  id: string
  kind: LayawayPaymentKind
  method: string | null
  method_label: string | null
  wallet: string | null
  wallet_label: string | null
  amount: string
  reference: string | null
  created_by: string | null
  created_at: string
}

export type Layaway = LayawaySummary & {
  subtotal: string
  item_discount_total: string
  invoice_discount_total: string
  tax_total: string
  tax_mode: string
  notes: string | null
  created_by: { id: string; name: string | null } | null
  lines: LayawayLine[]
  payments: LayawayPayment[]
  cancellation: { at: string; by: string | null; reason: string | null; forfeit_total: string; refund_total: string } | null
}

/** Money paid in (a deposit) or out (a refund): drawer methods only. */
export type LayawayTender = { method: MoneyMethod; amount: string; reference?: string | null; wallet?: MobileWallet | null }

export type CreateLayawayInput = CartInput & { customer_id: string; due_date: string; payments: LayawayTender[] }

export type LayawaysListParams = { page?: number; status?: LayawayFilter; store_id?: string; customer_id?: string; q?: string }

export const layawayKeys = {
  all: ['layaways'] as const,
  settings: ['layaways', 'settings'] as const,
  list: (params: LayawaysListParams) => ['layaways', 'list', params] as const,
  detail: (id: string) => ['layaways', 'detail', id] as const,
}

export function useLayawaySettingsQuery(enabled = true) {
  return useQuery({
    queryKey: layawayKeys.settings,
    queryFn: ({ signal }) => api.get<LayawaySettings>('/layaways/settings', { signal }).then((r) => r.data),
    enabled,
    staleTime: 5 * 60 * 1000,
  })
}

export function useSaveLayawaySettingsMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: LayawaySettings) => api.put<LayawaySettings>('/layaways/settings', input).then((r) => r.data),
    onSuccess: (data) => queryClient.setQueryData(layawayKeys.settings, data),
  })
}

export function useLayawaysQuery(params: LayawaysListParams) {
  return useQuery<Paginated<LayawaySummary>>({
    queryKey: layawayKeys.list(params),
    queryFn: ({ signal }) => api.get<LayawaySummary[]>('/layaways', { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

export function useLayawayQuery(id: string | null) {
  return useQuery({
    queryKey: layawayKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<Layaway>(`/layaways/${id}`, { signal }).then((r) => r.data),
    enabled: id !== null,
  })
}

function useInvalidateLayaways() {
  const queryClient = useQueryClient()
  return (id?: string) => {
    void queryClient.invalidateQueries({ queryKey: layawayKeys.all })
    void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    void queryClient.invalidateQueries({ queryKey: ['registers'] })
    if (id) void queryClient.invalidateQueries({ queryKey: layawayKeys.detail(id) })
  }
}

/** The till opens a layaway from its cart; the key makes a retry safe. */
export function useCreateLayawayMutation() {
  const invalidate = useInvalidateLayaways()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CreateLayawayInput; idempotencyKey: string }) =>
      api.post<Layaway>('/layaways', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: () => invalidate(),
  })
}

export function useLayawayDepositMutation(id: string) {
  const invalidate = useInvalidateLayaways()
  return useMutation({
    mutationFn: ({ payments, idempotencyKey }: { payments: LayawayTender[]; idempotencyKey: string }) =>
      api.post<Layaway>(`/layaways/${id}/deposits`, { payments }, { idempotencyKey }).then((r) => r.data),
    onSuccess: () => invalidate(id),
  })
}

export type CompleteLayawayResult = { layaway: Layaway; sale: Sale }

/** Pays what is left (may be nothing) and completes the pickup sale. */
export function useCompleteLayawayMutation(id: string) {
  const invalidate = useInvalidateLayaways()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ payments, idempotencyKey }: { payments: LayawayTender[]; idempotencyKey: string }) =>
      api.post<CompleteLayawayResult>(`/layaways/${id}/complete`, { payments }, { idempotencyKey }).then((r) => r.data),
    onSuccess: () => {
      invalidate(id)
      void queryClient.invalidateQueries({ queryKey: salesKeys.all })
    },
  })
}

export type CancelLayawayInput = { reason: string; forfeit_amount?: string | null; refunds: LayawayTender[] }

export function useCancelLayawayMutation(id: string) {
  const invalidate = useInvalidateLayaways()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CancelLayawayInput; idempotencyKey: string }) =>
      api.post<Layaway>(`/layaways/${id}/cancel`, input, { idempotencyKey }).then((r) => r.data),
    onSuccess: () => invalidate(id),
  })
}
