import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api/client'
import { inventoryKeys } from '@/features/inventory/api'

/**
 * SC7: shelf / bin locations of a store and the home (primary + overflow) locations of each
 * variant there. Stock stays per store; locations only order pick, put-away and count lists.
 */
export type StorageLocation = {
  id: string
  store_id?: string
  code: string
  name: string | null
  zone: string | null
  /** Walking order. */
  sort_order: number
  is_active: boolean
  /** How many variants live here ("products here"). */
  variants_count?: number | null
  products_count?: number | null
}

export type LocationInput = { code: string; name: string | null; zone: string | null; sort_order: number; is_active: boolean }

/** `POST …/locations/generate`: every aisle × shelf (× level) code, at most GENERATE_MAX. */
export type GenerateInput = { prefix: string; aisles: [number, number]; shelves: [number, number]; levels?: [number, number] }

export const GENERATE_MAX = 500

/** `GET /inventory/variant-locations` row: nested store / variant / location (flat ids accepted too). */
export type VariantLocation = {
  id?: string
  store?: { id: string; name?: string } | null
  variant?: { id: string } | null
  location: Pick<StorageLocation, 'id' | 'code' | 'name' | 'zone' | 'sort_order' | 'is_active'> | null
  is_primary: boolean
  sort?: number | null
  store_id?: string
  variant_id?: string
  location_id?: string
}

export const homeVariantId = (v: VariantLocation): string => v.variant?.id ?? v.variant_id ?? ''
export const homeLocationId = (v: VariantLocation): string => v.location?.id ?? v.location_id ?? ''

export const productsHere = (l: StorageLocation): number => l.variants_count ?? l.products_count ?? 0

export const locationCode = (v: VariantLocation): string => v.location?.code ?? '—'

const pad = (n: number) => String(n).padStart(2, '0')

function range([from, to]: [number, number]): number[] {
  const out: number[] = []
  for (let n = from; n <= to; n++) out.push(n)
  return out
}

/** How many codes a pattern makes (guarded before building them); a range runs from low to high. */
export function generateCount(input: GenerateInput): number {
  const size = ([from, to]: [number, number]) => Math.max(0, to - from + 1)
  return size(input.aisles) * size(input.shelves) * (input.levels ? size(input.levels) : 1)
}

/** Codes like `A-01-03` (prefix, aisle, shelf) or `A-01-03-02` with levels; the server makes the same. */
export function generateCodes(input: GenerateInput, limit = GENERATE_MAX): string[] {
  const out: string[] = []
  const prefix = input.prefix.trim()
  for (const aisle of range(input.aisles)) {
    for (const shelf of range(input.shelves)) {
      for (const level of input.levels ? range(input.levels) : [null]) {
        if (out.length >= limit) return out
        out.push([prefix || null, pad(aisle), pad(shelf), level === null ? null : pad(level)].filter((p) => p !== null).join('-'))
      }
    }
  }
  return out
}

const locationKeys = {
  store: (storeId: string | null | undefined) => [...inventoryKeys.all, 'locations', storeId] as const,
  variant: (storeId: string | null | undefined, variantId: string | null | undefined) => [...inventoryKeys.all, 'variant-locations', storeId, variantId] as const,
}

export function useLocationsQuery(storeId: string | null | undefined) {
  return useQuery({
    queryKey: locationKeys.store(storeId),
    queryFn: ({ signal }) => api.get<StorageLocation[]>(`/inventory/stores/${storeId}/locations`, { signal }).then((r) => r.data),
    enabled: !!storeId,
  })
}

/** Home locations of one variant in one store (or of every variant there without `variantId`). */
export function useVariantLocationsQuery(storeId: string | null | undefined, variantId?: string | null) {
  return useQuery({
    queryKey: locationKeys.variant(storeId, variantId),
    queryFn: ({ signal }) =>
      api.get<VariantLocation[]>('/inventory/variant-locations', { signal, query: { store_id: storeId ?? undefined, variant_id: variantId ?? undefined } }).then((r) => r.data),
    enabled: !!storeId && variantId !== null,
  })
}

/** Variants homed (primary or overflow) at one location, for its shelf labels. */
export async function fetchVariantsAt(storeId: string, locationId: string): Promise<string[]> {
  const res = await api.get<VariantLocation[]>('/inventory/variant-locations', { query: { store_id: storeId, location_id: locationId } })
  return [...new Set(res.data.filter((v) => homeLocationId(v) === locationId).map(homeVariantId).filter(Boolean))]
}

function useInvalidate() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: inventoryKeys.all })
}

export function useSaveLocationMutation(storeId: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: LocationInput }) =>
      (id ? api.patch<StorageLocation>(`/inventory/stores/${storeId}/locations/${id}`, input) : api.post<StorageLocation>(`/inventory/stores/${storeId}/locations`, input)).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** Deleted outright, or only deactivated while products still live there. */
export function useDeleteLocationMutation(storeId: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (id: string) =>
      api.delete<StorageLocation | { deleted: boolean } | null>(`/inventory/stores/${storeId}/locations/${id}`).then((r): 'deleted' | 'deactivated' => {
        const data = r.data as Partial<StorageLocation> & { deleted?: boolean } | null
        if (data && typeof data.deleted === 'boolean') return data.deleted ? 'deleted' : 'deactivated'
        return data && data.is_active === false ? 'deactivated' : 'deleted'
      }),
    onSuccess: invalidate,
  })
}

export function useGenerateLocationsMutation(storeId: string) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (input: GenerateInput) =>
      api.post<{ created: StorageLocation[]; skipped: string[] }>(`/inventory/stores/${storeId}/locations/generate`, input).then((r) => {
        const count = (v: unknown) => (Array.isArray(v) ? v.length : typeof v === 'number' ? v : 0)
        return { created: count(r.data.created), skipped: count(r.data.skipped) }
      }),
    onSuccess: invalidate,
  })
}

/** Replaces the variant's locations in one store; the first primary wins. */
export function useSetVariantLocationsMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: ({ variantId, storeId, locations }: { variantId: string; storeId: string; locations: { location_id: string; is_primary: boolean }[] }) =>
      api.put<VariantLocation[]>(`/inventory/variants/${variantId}/locations`, { store_id: storeId, locations }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** Homes the variants at one location: as primary where they have none, else as overflow. */
export function useBulkAssignLocationMutation() {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: (body: { store_id: string; location_id: string; variant_ids: string[] }) => api.post<unknown>('/inventory/variant-locations/bulk', body).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** Stock list location filter: '' = every location, 'none' = products without one, else a location id. */
export type LocationFilterValue = string

export const NO_LOCATION = 'none'

/** SC7: the stock list's query for the location filter. */
export const locationQuery = (value: LocationFilterValue) =>
  value === NO_LOCATION ? { unassigned: 1 } : value ? { location_id: value } : {}

// ── Put-away and pick lists (PDF) ─────────────────────────────────────────────

export const receiptPutAwayPath = (id: string): string => `/purchasing/receipts/${id}/put-away?format=pdf`
export const transferPutAwayPath = (id: string): string => `/inventory/transfers/${id}/put-away?format=pdf`
export const transferPickListPath = (id: string): string => `/inventory/transfers/${id}/pick-list?format=pdf`
