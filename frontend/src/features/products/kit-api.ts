import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { productKeys } from '@/features/products/api'
import { api } from '@/lib/api/client'

/** SC9: one component of a kit's bill of materials. Costs are absent without products.view_cost. */
export type KitComponent = {
  component_variant_id: string
  product_name: string
  variant_name: string | null
  sku: string
  quantity: string
  unit: string | null
  average_cost?: string | null
}

export type KitComponents = { components: KitComponent[]; kit_cost_estimate: string | null }

export type KitComponentsInput = { components: { variant_id: string; quantity: string }[] }

const kitKey = (variantId: string) => ['products', 'kit-components', variantId] as const

/** Accepts `{components, kit_cost_estimate}` or the bare rows with `meta.kit_cost_estimate`. */
function toKitComponents(res: { data: unknown; meta: Record<string, unknown> }): KitComponents {
  if (Array.isArray(res.data)) return { components: res.data as KitComponent[], kit_cost_estimate: (res.meta.kit_cost_estimate as string | null | undefined) ?? null }
  const data = res.data as Partial<KitComponents>
  return { components: data.components ?? [], kit_cost_estimate: data.kit_cost_estimate ?? null }
}

export function useKitComponentsQuery(variantId: string) {
  return useQuery({
    queryKey: kitKey(variantId),
    queryFn: ({ signal }) => api.get<unknown>(`/products/variants/${variantId}/components`, { signal }).then(toKitComponents),
  })
}

/** Replaces the whole set; an empty list removes the bill of materials. */
export function useSaveKitComponentsMutation(variantId: string, productId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: KitComponentsInput) => api.put<unknown>(`/products/variants/${variantId}/components`, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: kitKey(variantId) })
      // is_kit / used_in_kits_count live on the product resource.
      void queryClient.invalidateQueries({ queryKey: productKeys.detail(productId) })
      void queryClient.invalidateQueries({ queryKey: ['products', 'list'] })
      void queryClient.invalidateQueries({ queryKey: ['variant-picker'] })
    },
  })
}
