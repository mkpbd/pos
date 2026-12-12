import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated, type Paginated } from '@/lib/api/client'

/**
 * WH1: outbound webhooks (webhooks.manage). Endpoints (GET/POST /webhooks, PATCH/DELETE
 * /webhooks/{id}), a new signing secret (POST …/secret), a test ping sent right away
 * (POST …/test), an endpoint's deliveries (GET …/deliveries) and one delivery with its payload
 * (GET /webhooks/deliveries/{id}), and sending a failed delivery again (POST …/retry).
 * The signing secret comes back only from create and rotate.
 */

export const WEBHOOKS_PERMISSION = 'webhooks.manage'

export type WebhookEventInfo = { key: string; description: string }
export type DeliveryStatus = 'pending' | 'succeeded' | 'failed'
export const DELIVERY_STATUSES: DeliveryStatus[] = ['pending', 'succeeded', 'failed']
export const DELIVERY_VARIANT: Record<DeliveryStatus, 'success' | 'destructive' | 'secondary'> = { succeeded: 'success', failed: 'destructive', pending: 'secondary' }

export type WebhookEndpoint = {
  id: string
  url: string
  description: string | null
  events: string[]
  is_active: boolean
  secret_hint: string
  last_delivery: { status: DeliveryStatus; event: string; at: string } | null
  created_at: string
  updated_at: string
}

export type WebhookList = { endpoints: WebhookEndpoint[]; events: WebhookEventInfo[]; maxEndpoints: number }

export type WebhookDelivery = {
  id: string
  webhook_endpoint_id: string
  event: string
  event_id: string
  status: DeliveryStatus
  attempts: number
  response_status: number | null
  error: string | null
  duration_ms: number | null
  next_attempt_at: string | null
  delivered_at: string | null
  created_at: string
  payload?: unknown
  response_body?: string | null
}

export type WebhookInput = { url?: string; description?: string | null; events?: string[]; is_active?: boolean }

export const webhookKeys = {
  all: ['webhooks'] as const,
  list: ['webhooks', 'list'] as const,
  deliveries: (endpointId: string, status?: DeliveryStatus) => ['webhooks', 'deliveries', endpointId, status ?? 'all'] as const,
  allDeliveries: ['webhooks', 'deliveries'] as const,
  delivery: (id: string) => ['webhooks', 'delivery', id] as const,
}

type ListMeta = { events?: WebhookEventInfo[]; max_endpoints?: number }

export function useWebhooksQuery() {
  return useQuery({
    queryKey: webhookKeys.list,
    queryFn: ({ signal }) =>
      api.get<WebhookEndpoint[]>('/webhooks', { signal }).then((r): WebhookList => {
        const meta = r.meta as typeof r.meta & ListMeta
        return { endpoints: r.data, events: meta.events ?? [], maxEndpoints: meta.max_endpoints ?? 20 }
      }),
  })
}

function useInvalidate() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: webhookKeys.all })
}

export function useCreateWebhookMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (input: WebhookInput) => api.post<WebhookEndpoint & { secret: string }>('/webhooks', input).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useUpdateWebhookMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, ...input }: WebhookInput & { id: string }) => api.patch<WebhookEndpoint>(`/webhooks/${id}`, input).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDeleteWebhookMutation() {
  const invalidate = useInvalidate()
  return useMutation({ mutationFn: (id: string) => api.delete(`/webhooks/${id}`), onSuccess: invalidate })
}

export function useRotateWebhookSecretMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: string) => api.post<WebhookEndpoint & { secret: string }>(`/webhooks/${id}/secret`).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useTestWebhookMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: string) => api.post<WebhookDelivery>(`/webhooks/${id}/test`).then((r) => r.data),
    onSettled: invalidate,
  })
}

export function useRetryDeliveryMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: string) => api.post<WebhookDelivery>(`/webhooks/deliveries/${id}/retry`).then((r) => r.data),
    onSettled: invalidate,
  })
}

export function useWebhookDeliveriesQuery(endpointId: string, page: number, status?: DeliveryStatus) {
  return useQuery({
    queryKey: [...webhookKeys.deliveries(endpointId, status), page],
    queryFn: ({ signal }): Promise<Paginated<WebhookDelivery>> =>
      api.get<WebhookDelivery[]>(`/webhooks/${endpointId}/deliveries`, { signal, query: { page, status } }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

export function useWebhookDeliveryQuery(id: string | null) {
  return useQuery({
    queryKey: webhookKeys.delivery(id ?? ''),
    queryFn: ({ signal }) => api.get<WebhookDelivery>(`/webhooks/deliveries/${id}`, { signal }).then((r) => r.data),
    enabled: id !== null,
  })
}
