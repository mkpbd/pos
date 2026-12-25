import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import { webOrderKeys } from '@/features/web-orders/api'

export type RemittanceMethod = 'bank_transfer' | 'cash' | 'mobile_banking'

export type CodRemittanceRow = {
  id: string
  /** REM-000001 */
  number: string
  courier_id: string | null
  courier_name?: string | null
  courier?: { id: string; name: string } | null
  reference: string | null
  /** Calendar day the money arrived (Y-m-d) or a timestamp. */
  received_at: string
  method: RemittanceMethod
  method_label?: string
  gross_amount: string
  fee_amount: string
  net_amount: string
  order_count?: number
  currency?: string
  created_at?: string | null
  created_by?: { id: string; name: string | null } | string | null
}

export type CodRemittanceLine = {
  /** WD1: null once the order was deleted for good; `number` and `amount` stay. */
  order_id: string | null
  number?: string
  order_number?: string
  placed_at?: string
  delivered_at?: string | null
  contact_name?: string
  /** CR1: the order's phone and parcel tracking number. */
  contact_phone?: string | null
  tracking_number?: string | null
  amount: string
}

export type CodRemittance = CodRemittanceRow & {
  note: string | null
  /** The courier fee booked as an expense; null when the fee was zero. */
  expense?: { id: string; number: string | null } | null
  lines: CodRemittanceLine[]
}

export type CodRemittanceInput = {
  courier_id: string
  reference: string | null
  received_at: string
  method: RemittanceMethod
  fee_amount: string
  order_ids: string[]
  note: string | null
}

export const REMITTANCE_SORTS = ['-number', 'number', '-received_at', 'received_at', '-gross_amount', 'gross_amount'] as const
export type RemittanceSort = (typeof REMITTANCE_SORTS)[number]

export type CodRemittanceListParams = { page: number; per_page?: number; courier_id?: string; date_from?: string; date_to?: string; search?: string; sort?: RemittanceSort }

/** CR1: the sums of every remittance the filters match (all pages). */
export type CodRemittanceTotals = { count: number; gross_amount: string; fee_amount: string; net_amount: string }
export type CodRemittancesPage = Paginated<CodRemittanceRow> & { totals: CodRemittanceTotals | null }

/** CR1: what one courier still owes — delivered COD orders not yet paid. */
export type CourierOutstanding = { courier: { id: string; name: string | null }; order_count: number; amount: string; oldest_delivered_at: string | null }

/** CR1: a delivered COD order of the courier still to be paid; `amount` is what is due (total − paid). */
export type CodCandidate = {
  id: string
  number: string
  placed_at: string
  delivered_at: string | null
  contact_name: string
  contact_phone: string | null
  tracking_number: string | null
  total: string
  paid_total: string
  amount: string
  currency: string
}
export type CodCandidates = { orders: CodCandidate[]; total: number; truncated: boolean }

/** CR1: one value of a courier's statement, and whether its order can be in the remittance. */
export type LookupReason = 'ok' | 'not_found' | 'not_cod' | 'already_paid' | 'not_delivered' | 'other_courier'
export type LookupResult = { value: string; order_id: string | null; number: string | null; amount: string | null; reason: LookupReason | string }

export const codRemittanceKeys = {
  all: ['cod-remittances'] as const,
  list: (params: CodRemittanceListParams) => ['cod-remittances', 'list', params] as const,
  detail: (id: string) => ['cod-remittances', 'detail', id] as const,
  outstanding: ['cod-remittances', 'outstanding'] as const,
  candidates: (courierId: string) => ['cod-remittances', 'candidates', courierId] as const,
}

export function useCodRemittancesQuery(params: CodRemittanceListParams) {
  return useQuery<CodRemittancesPage>({
    queryKey: codRemittanceKeys.list(params),
    queryFn: ({ signal }) =>
      api.get<CodRemittanceRow[]>('/cod-remittances', { signal, query: params }).then((r) => {
        const totals = (r.meta as { totals?: unknown }).totals
        return { ...toPaginated(r), totals: totals && typeof totals === 'object' ? (totals as CodRemittanceTotals) : null }
      }),
    placeholderData: (previous) => previous,
  })
}

/** CR1: per courier, the money still to come in. */
export function useCodOutstandingQuery() {
  return useQuery({
    queryKey: codRemittanceKeys.outstanding,
    queryFn: ({ signal }) => api.get<CourierOutstanding[]>('/cod-remittances/outstanding', { signal }).then((r) => r.data),
  })
}

/** CR1: every unpaid delivered COD order of one courier (up to 1000), oldest delivery first. */
export function useCodCandidatesQuery(courierId: string | null) {
  return useQuery<CodCandidates>({
    queryKey: codRemittanceKeys.candidates(courierId ?? ''),
    enabled: !!courierId,
    queryFn: ({ signal }) =>
      api.get<CodCandidate[]>('/cod-remittances/candidates', { signal, query: { courier_id: courierId ?? '' } }).then((r) => {
        const meta = r.meta as { total?: number; truncated?: boolean }
        return { orders: r.data, total: meta.total ?? r.data.length, truncated: meta.truncated === true }
      }),
  })
}

/** CR1: checks a courier statement's order / tracking numbers; changes nothing. */
export function useCodLookupMutation() {
  return useMutation({
    mutationFn: ({ courierId, values }: { courierId: string; values: string[] }) =>
      api.post<LookupResult[]>('/cod-remittances/lookup', { courier_id: courierId, values }).then((r) => r.data),
  })
}

export function useCodRemittanceQuery(id: string | undefined) {
  return useQuery({
    queryKey: codRemittanceKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<CodRemittance>(`/cod-remittances/${id}`, { signal }).then((r) => r.data),
    enabled: !!id,
  })
}

/** Records the courier's payment: every order becomes paid and the fee an expense, in one go. */
export function useCreateCodRemittanceMutation() {
  const queryClient = useQueryClient()
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: codRemittanceKeys.all })
    void queryClient.invalidateQueries({ queryKey: webOrderKeys.all })
    void queryClient.invalidateQueries({ queryKey: ['payments'] })
    void queryClient.invalidateQueries({ queryKey: ['expenses'] })
  }
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CodRemittanceInput; idempotencyKey: string }) =>
      api.post<CodRemittance>('/cod-remittances', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: (remittance) => {
      queryClient.setQueryData(codRemittanceKeys.detail(remittance.id), remittance)
      refresh()
    },
    // REMITTANCE_INVALID: some orders changed meanwhile, so the candidate list is stale.
    onError: refresh,
  })
}
