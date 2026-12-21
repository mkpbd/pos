import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { inventoryKeys, type BatchRef, type StoreRef, type UserRef, type VariantRef } from '@/features/inventory/api'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import { useIdempotencyKey } from '@/features/returns/api'

/** SC9: posting an assembly (both kinds) needs this; viewing needs inventory.view. */
export const ASSEMBLE_PERMISSION = 'inventory.assemble'

export type AssemblyKind = 'assemble' | 'disassemble'

export const ASSEMBLY_KIND: Record<AssemblyKind, { label: string; action: string; variant: 'info' | 'warning' }> = {
  assemble: { label: 'Assemble', action: 'Assemble kits', variant: 'info' },
  disassemble: { label: 'Break down', action: 'Break down kits', variant: 'warning' },
}

/** Batch consumed (or returned) by one line; costs are null without products.view_cost. */
export type AssemblyAllocation = { batch_id: string | null; batch_number?: string | null; expires_on?: string | null; quantity: string; unit_cost?: string | null }

export type AssemblyLine = {
  id: string
  component_variant: VariantRef | null
  /** BOM quantity × kit quantity, snapshot at posting. */
  quantity: string
  unit_cost: string | null
  total_cost: string | null
  allocations: AssemblyAllocation[] | null
}

export type Assembly = {
  id: string
  number: string
  kind: AssemblyKind
  store: StoreRef | null
  kit_variant: VariantRef | null
  quantity: string
  kit_batch: BatchRef | null
  /** Null without products.view_cost. */
  kit_unit_cost: string | null
  total_cost: string | null
  notes: string | null
  created_by?: UserRef
  posted_at: string | null
  created_at: string
  lines_count?: number
  lines?: AssemblyLine[]
  /** Detail only: the kit batches taken out (break-down) or put in (assembly). */
  kit_allocations?: AssemblyAllocation[]
}

export type AssemblyPreviewRow = {
  component_variant_id: string
  product_name: string
  variant_name: string | null
  sku: string
  unit: string | null
  needed: string
  on_hand: string
  short: string
  /** Null / absent without products.view_cost. */
  estimated_cost?: string | null
}

export type AssemblyPreview = {
  components: AssemblyPreviewRow[]
  max_buildable: string
  estimated_kit_unit_cost?: string | null
}

export type AssemblyInput = { store_id: string; kind: AssemblyKind; kit_variant_id: string; quantity: string; notes: string | null }

/** 422 INSUFFICIENT_STOCK `details.short`. */
export type ShortComponent = { variant_id: string; needed: string; available: string }

type Query = Record<string, string | number | boolean | undefined>

export function useAssembliesQuery(params: Query) {
  return useQuery<Paginated<Assembly>>({
    queryKey: [...inventoryKeys.all, 'assemblies', params],
    queryFn: ({ signal }) => api.get<Assembly[]>('/inventory/assemblies', { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

export function useAssemblyQuery(id: string | undefined) {
  return useQuery({
    queryKey: [...inventoryKeys.all, 'assembly', id],
    queryFn: ({ signal }) => api.get<Assembly>(`/inventory/assemblies/${id}`, { signal }).then((r) => r.data),
    enabled: !!id,
  })
}

export function useAssemblyPreviewQuery(params: { store_id: string; kit_variant_id: string; quantity: string; kind: AssemblyKind } | null) {
  return useQuery({
    queryKey: [...inventoryKeys.all, 'assembly-preview', params],
    queryFn: ({ signal }) => api.get<AssemblyPreview>('/inventory/assemblies/preview', { signal, query: params ?? {} }).then((r) => r.data),
    enabled: !!params,
    placeholderData: (previous) => previous,
  })
}

export function usePostAssemblyMutation() {
  const queryClient = useQueryClient()
  // IN-03: a retried assembly replays instead of consuming the components again.
  const key = useIdempotencyKey()
  return useMutation({
    mutationFn: (input: AssemblyInput) => api.post<Assembly>('/inventory/assemblies', input, { idempotencyKey: key.keyFor(input) }).then((r) => r.data),
    onError: (error) => key.settle(error),
    onSuccess: () => {
      key.settle()
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.all })
      // Product pages show stock per variant.
      void queryClient.invalidateQueries({ queryKey: ['products'] })
    },
  })
}

/** The `short` list of a 422 INSUFFICIENT_STOCK, or null. */
export function shortComponents(details: Record<string, unknown>): ShortComponent[] | null {
  const short = details.short
  return Array.isArray(short) && short.length ? (short as ShortComponent[]) : null
}
