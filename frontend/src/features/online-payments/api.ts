import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { TranslationsInput, TranslationsMap } from '@/features/translations/translations'
import { api } from '@/lib/api/client'

export type OfflineGatewayCode = 'cod' | 'bank_transfer' | 'on_account' | 'bkash_manual' | 'nagad_manual' | 'rocket_manual'

/**
 * An online-store payment method. `settings`: `hold_hours` (bank transfer, Send Money), `max_order_total` (COD);
 * BD1c Send Money methods also `account_number` (the shop's receiving number) and `account_type` (personal / agent / merchant).
 */
export type PaymentGateway = {
  code: OfflineGatewayCode | string
  display_name: string
  is_enabled: boolean
  instructions: string | null
  settings: Record<string, unknown>
  sort_order: number
  /** Bangla texts (E12b): display_name, instructions. */
  translations?: TranslationsMap
}

export type PaymentGatewayInput = Pick<PaymentGateway, 'display_name' | 'is_enabled' | 'instructions' | 'settings' | 'sort_order'> & { translations?: TranslationsInput }

export const gatewayKeys = { all: ['payment-gateways'] as const }

export function usePaymentGatewaysQuery() {
  return useQuery({
    queryKey: gatewayKeys.all,
    queryFn: ({ signal }) => api.get<PaymentGateway[]>('/payment-gateways', { signal }).then((r) => r.data),
  })
}

export function useSavePaymentGatewayMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ code, input }: { code: string; input: PaymentGatewayInput }) => api.put<PaymentGateway>(`/payment-gateways/${code}`, input).then((r) => r.data),
    onSuccess: (saved) => {
      queryClient.setQueryData<PaymentGateway[]>(gatewayKeys.all, (list) => list?.map((g) => (g.code === saved.code ? saved : g)))
      void queryClient.invalidateQueries({ queryKey: gatewayKeys.all })
    },
  })
}
