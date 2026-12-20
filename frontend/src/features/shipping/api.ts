import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { TranslationsInput, TranslationsMap } from '@/features/translations/translations'
import { api } from '@/lib/api/client'

export type Division = { id: number; name: string; name_bn?: string }
export type District = { id: number; division_id: number; name: string; name_bn?: string }

export type ShippingMethod = {
  id: string
  zone_id?: string
  name: string
  description: string | null
  fee: string
  /** Free when the cart total reaches this amount; null = never free. */
  free_over: string | null
  cod_allowed: boolean
  cod_fee: string
  eta_min_days: number
  eta_max_days: number
  is_active: boolean
  sort_order: number
  /** BD2a weight pricing: the kg the fee covers (null = no weight pricing) and the fee per extra kg, rounded up. */
  weight_included_kg?: string | null
  fee_per_extra_kg?: string
  /** Bangla texts (E12b): name, description. */
  translations?: TranslationsMap
}

export type ShippingZone = {
  id: string
  name: string
  is_active: boolean
  sort_order: number
  districts: { id: number; name: string }[]
  methods: ShippingMethod[]
}

export type ZoneInput = { name: string; is_active: boolean; sort_order: number; district_ids: number[] }

export type MethodInput = Omit<ShippingMethod, 'id' | 'zone_id' | 'translations'> & { translations?: TranslationsInput }

export const shippingKeys = {
  all: ['shipping'] as const,
  zones: ['shipping', 'zones'] as const,
  areas: (districtId: number | null) => ['shipping', 'areas', districtId] as const,
  divisions: ['geography', 'divisions'] as const,
  districts: ['geography', 'districts'] as const,
}

export function useShippingZonesQuery() {
  return useQuery({
    queryKey: shippingKeys.zones,
    queryFn: ({ signal }) => api.get<ShippingZone[]>('/shipping/zones', { signal }).then((r) => r.data),
  })
}

/** Bangladesh reference data: the same for everyone and rarely changing. */
export function useDivisionsQuery() {
  return useQuery({
    queryKey: shippingKeys.divisions,
    queryFn: ({ signal }) => api.get<Division[]>('/geography/divisions', { signal }).then((r) => r.data),
    staleTime: Infinity,
  })
}

export function useDistrictsQuery() {
  return useQuery({
    queryKey: shippingKeys.districts,
    queryFn: ({ signal }) => api.get<District[]>('/geography/districts', { signal }).then((r) => r.data),
    staleTime: Infinity,
  })
}

function useInvalidateZones() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: shippingKeys.all })
}

export function useSaveZoneMutation() {
  const invalidate = useInvalidateZones()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ZoneInput }) =>
      (id ? api.patch<ShippingZone>(`/shipping/zones/${id}`, input) : api.post<ShippingZone>('/shipping/zones', input)).then((r) => r.data),
    onSuccess: invalidate,
    // DISTRICT_IN_OTHER_ZONE: another zone took a district meanwhile, so refresh the map.
    onError: invalidate,
  })
}

export function useDeleteZoneMutation() {
  const invalidate = useInvalidateZones()
  return useMutation({ mutationFn: (id: string) => api.delete(`/shipping/zones/${id}`), onSuccess: invalidate })
}

export function useSaveMethodMutation() {
  const invalidate = useInvalidateZones()
  return useMutation({
    mutationFn: ({ zoneId, id, input }: { zoneId: string; id?: string; input: MethodInput }) =>
      (id ? api.patch<ShippingMethod>(`/shipping/methods/${id}`, input) : api.post<ShippingMethod>(`/shipping/zones/${zoneId}/methods`, input)).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useDeleteMethodMutation() {
  const invalidate = useInvalidateZones()
  return useMutation({ mutationFn: (id: string) => api.delete(`/shipping/methods/${id}`), onSuccess: invalidate })
}

// ── Delivery areas (BD2a) ────────────────────────────────────────────────────

/** A merchant-defined area / thana of a district; its fee adjustment (may be negative) is added to every method's fee. */
export type ShippingArea = {
  id: string
  district_id: number
  name: string
  fee_adjustment: string
  is_active: boolean
  sort_order: number
}

export type AreaInput = Omit<ShippingArea, 'id'>

/** The areas of a district, active or not (staff with shipping.manage or web_orders.view). */
export function useShippingAreasQuery(districtId: number | null) {
  return useQuery({
    queryKey: shippingKeys.areas(districtId),
    queryFn: ({ signal }) => api.get<ShippingArea[]>('/shipping/areas', { signal, query: { district_id: districtId } }).then((r) => r.data),
    enabled: districtId !== null,
  })
}

export function useSaveAreaMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: AreaInput }) =>
      (id ? api.patch<ShippingArea>(`/shipping/areas/${id}`, input) : api.post<ShippingArea>('/shipping/areas', input)).then((r) => r.data),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['shipping', 'areas'] }),
  })
}

export function useDeleteAreaMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/shipping/areas/${id}`),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['shipping', 'areas'] }),
  })
}

// ── Couriers (E10a) ──────────────────────────────────────────────────────────

export type Courier = {
  id: string
  name: string
  phone: string | null
  /** Link to the courier's tracking page; contains `{tracking}`. */
  tracking_url_template: string | null
  /** SHIP1: the courier's merchant API the store books parcels with; null = shipped by hand. */
  provider?: CourierProvider | null
  /** SHIP1: linked and both keys saved — pickup requests can be sent. */
  api_connected?: boolean
  is_active: boolean
  sort_order: number
  /** SHIP2 (shipping.manage only, Pathao): the merchant's pickup store and the sandbox switch. */
  store_id?: number | null
  sandbox?: boolean
  /** SHIP1 (shipping.manage only): where the courier sends status updates and the token it must send; null when not linked. */
  webhook?: { url: string; token: string } | null
}

export const COURIER_PROVIDERS = ['steadfast', 'pathao'] as const
export type CourierProvider = (typeof COURIER_PROVIDERS)[number]

export type CourierInput = Pick<Courier, 'name' | 'phone' | 'tracking_url_template' | 'is_active' | 'sort_order'> & {
  provider?: CourierProvider | null
  /** Write-only; left out = kept. */
  api_key?: string
  secret_key?: string
  /** SHIP2: Pathao only. */
  store_id?: number | null
  sandbox?: boolean
}

export type CourierTestResult = { ok: true; balance: string | null; store_name: string | null }

export const courierKeys = {
  all: ['shipping', 'couriers'] as const,
}

/** Every courier of the organization, active or not (staff with shipping.manage or web_orders.view). */
export function useCouriersQuery(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: courierKeys.all,
    queryFn: ({ signal }) => api.get<Courier[]>('/shipping/couriers', { signal }).then((r) => r.data),
    enabled: options.enabled ?? true,
  })
}

export function useSaveCourierMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: Partial<CourierInput> }) =>
      (id ? api.patch<Courier>(`/shipping/couriers/${id}`, input) : api.post<Courier>('/shipping/couriers', input)).then((r) => r.data),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: courierKeys.all }),
  })
}

/** SHIP1: checks the saved API keys with the courier (Steadfast: the merchant balance; SHIP2 Pathao: the saved store's name). */
export function useTestCourierMutation() {
  return useMutation({
    mutationFn: (id: string) => api.post<CourierTestResult>(`/shipping/couriers/${id}/test-connection`).then((r) => r.data),
  })
}

export function useDeleteCourierMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/shipping/couriers/${id}`),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: courierKeys.all }),
  })
}

// ── Pickup points (BD3 click & collect) ──────────────────────────────────────

/** A store shoppers may collect an online order from; one per store. */
export type PickupPoint = {
  id: string
  store_id: string
  store_name: string | null
  branch_name: string | null
  name: string
  instructions: string | null
  is_active: boolean
  sort_order: number
}

/** An active store a pickup point may be added for. */
export type PickupStore = { id: string; code: string; name: string; branch_name: string }

export type PickupPointInput = { store_id: string; name: string; instructions: string | null; is_active: boolean; sort_order: number }

export const pickupPointKeys = {
  all: ['shipping', 'pickup-points'] as const,
}

/** Every pickup point (active or not) and the stores one may be added for (staff with shipping.manage or web_orders.view). */
export function usePickupPointsQuery() {
  return useQuery({
    queryKey: pickupPointKeys.all,
    queryFn: ({ signal }) => api.get<{ pickup_points: PickupPoint[]; stores: PickupStore[] }>('/shipping/pickup-points', { signal }).then((r) => r.data),
  })
}

export function useSavePickupPointMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: Partial<PickupPointInput> }) =>
      (id ? api.patch<PickupPoint>(`/shipping/pickup-points/${id}`, input) : api.post<PickupPoint>('/shipping/pickup-points', input)).then((r) => r.data),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: pickupPointKeys.all }),
  })
}

export function useDeletePickupPointMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/shipping/pickup-points/${id}`),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: pickupPointKeys.all }),
  })
}
