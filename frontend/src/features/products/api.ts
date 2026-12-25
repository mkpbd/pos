import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated } from '@/lib/api/client'
import { inventoryKeys, type AdjustmentReason } from '@/features/inventory/api'
import { onlineCatalogKeys } from '@/features/online-catalog/api'

export type ProductType = 'standard' | 'service'

export type ProductVariant = {
  id: string
  sku: string
  name: string | null
  option_values: Record<string, string>
  /** Absent for users without the products.view_cost permission. */
  purchase_price?: string
  selling_price: string
  wholesale_price: string | null
  reorder_level: string
  barcodes: string[]
  is_active: boolean
  /** BD2a: parcel weight in grams for delivery fees; null = not set. */
  weight_grams?: number | null
  /** Online compare-at ("was") price (P1a variant grid). */
  compare_at_price?: string | null
  /** Stock on hand (P1a); null for services and products without stock tracking. */
  stock?: VariantStock | null
  /** Shoppers waiting for a back-in-stock e-mail (P1a §3). */
  back_in_stock_open?: number
  /** ST2c: pack barcodes (units > 1); their codes are also in `barcodes`. */
  packs?: VariantPack[]
  /** ST2c: quantity breaks, lowest first. */
  price_tiers?: PriceTier[]
  /** ST2c: selling price per branch. */
  branch_prices?: BranchPrice[]
  /** SC9: has kit components (a bill of materials). */
  is_kit?: boolean
  /** SC9: how many kits use this variant as a component. */
  used_in_kits_count?: number
}

/** `id` (reads only) is the product_barcodes row a purchase line's `pack_barcode_id` names (SC8). */
/** SC10: `price` = selling price of the whole pack (null = units at the unit price). */
export type VariantPack = { id?: string; barcode: string; units: string; pack_name: string | null; price?: string | null }
export type PriceTier = { min_quantity: string; price: string }
export type BranchPrice = { branch_id: string; price: string }

export type VariantStock = { total: string; by_store: { store_id: string; branch_id: string; quantity: string }[] }

/** How a product option is shown to shoppers (P1a §1). */
export type OptionStyle = 'color' | 'image' | 'button'

export type ProductOption = { name: string; values: string[] }

export type Product = {
  id: string
  name: string
  description: string | null
  type: ProductType
  category: { id: string; name: string } | null
  /** MC1: the categories besides the main one (absent before MC1). */
  extra_categories?: { id: string; name: string }[]
  brand: { id: string; name: string } | null
  unit: { id: string; name: string; code: string; allow_decimal: boolean } | null
  tax_rate: { id: string; name: string; rate: string } | null
  track_stock: boolean
  track_batches: boolean
  track_serials: boolean
  max_discount_percent: string | null
  /** POS1a: sold at a price typed at the till (absent before POS1a). */
  open_price?: boolean
  options: ProductOption[] | null
  is_active: boolean
  archived_at: string | null
  variants: ProductVariant[]
  images: { id: string; url: string; original_name: string }[]
  /** The option whose values own photos ("Colour"), or null (P1a §1). */
  photo_option?: string | null
  /** Swatch style per option name; missing = from the attribute's display. */
  option_styles?: Record<string, OptionStyle>
  /** Photo ids per value of the photo option, in order. */
  option_images?: Record<string, string[]>
}

export type ProductInput = {
  name: string
  description: string | null
  type: ProductType
  category_id: string | null
  /** MC1: left out = kept, [] = none. */
  extra_category_ids?: string[]
  brand_id: string | null
  unit_id: string
  tax_rate_id: string | null
  track_stock: boolean
  track_batches: boolean
  track_serials: boolean
  max_discount_percent: string | null
  /** POS1a: the price is typed at the till. */
  open_price?: boolean
  is_active: boolean
  /** PC-01: left out on update (with `variants`) = kept as stored; the grid edits them. */
  options?: ProductOption[] | null
  /** Required to create; left out on update = the stored variants are kept. */
  variants?: {
    id?: string
    sku: string | null
    name: string | null
    option_values: Record<string, string>
    purchase_price: string
    selling_price: string
    wholesale_price: string | null
    /** RP1, new products: the online store's regular price (compare-at); saved with online_catalog.manage. */
    compare_at_price?: string | null
    reorder_level: string
    /** ST2c: a pack barcode is sent as `{barcode, units, pack_name}`. */
    barcodes: (string | VariantPack)[]
    is_active: boolean
    /** BD2a: grams; null = not set. */
    weight_grams?: number | null
    price_tiers?: PriceTier[]
    branch_prices?: BranchPrice[]
  }[]
}

/** PUT /products/{id}/variants (P1a §2): the whole grid, matched by id; idempotent. */
export type VariantGridInput = {
  options: ProductOption[] | null
  variants: {
    id?: string
    option_values: Record<string, string>
    sku: string | null
    /** ST2c: a pack barcode is sent as `{barcode, units, pack_name}`. */
    barcodes: (string | VariantPack)[]
    /** ST2c: replace the variant's quantity breaks and branch prices. */
    price_tiers: PriceTier[]
    branch_prices: BranchPrice[]
    purchase_price: string
    selling_price: string
    wholesale_price: string | null
    compare_at_price: string | null
    reorder_level: string
    is_active: boolean
    /** BD2a: grams; null = not set. */
    weight_grams: number | null
    /** New variants only: put in stock through Inventory's opening stock (note "Variant grid"). */
    opening_stock?: string
  }[]
  /** Store receiving the opening stock; required when any variant has some. */
  stock_store_id?: string
}

export type OptionImagesInput = {
  photo_option: string | null
  /** null removes an explicit style (back to the attribute's display). */
  styles: Record<string, OptionStyle | null>
  values: { value: string; image_ids: string[] }[]
}

export type BackInStockRequest = {
  id: string
  variant_id: string
  variant_label: string
  email: string
  locale: string
  created_at: string
  notified_at: string | null
}

export type ProductListParams = {
  page: number
  search?: string
  category_id?: string
  type?: ProductType
  is_active?: boolean
  archived?: boolean
  brand_id?: string
  /** UX2: needs inventory.view; stock-tracked products only. */
  stock?: 'low' | 'out'
  /** `-` first for descending; the server's default is the name. */
  sort?: ProductSort
  /** UX2: each variant also gets its `stock` (the admin list only; needs inventory.view). */
  with_stock?: boolean
}

export type ProductSort = 'name' | '-name' | '-created_at' | '-updated_at'

/** SC10: one change for many products; a key left out is untouched, null clears a reference. */
export type BulkProductChanges = {
  category_id?: string | null
  /** MC2: shown in these categories too; the ones a product has stay. */
  add_category_ids?: string[]
  brand_id?: string | null
  tax_rate_id?: string | null
  is_active?: boolean
  max_discount_percent?: string | null
  reorder_level?: string
  price?: { field: 'selling_price' | 'purchase_price' | 'wholesale_price'; mode: 'set' | 'percent' | 'amount'; value: string; round?: string | null }
}
export const BULK_PRICE_ROUNDINGS = ['0.01', '0.50', '1.00', '5.00', '10.00'] as const
export const BULK_MAX_PRODUCTS = 500

export const productKeys = {
  all: ['products'] as const,
  list: (params: ProductListParams) => ['products', 'list', params] as const,
  detail: (id: string) => ['products', 'detail', id] as const,
  backInStock: (id: string, params: BackInStockParams) => ['products', 'back-in-stock', id, params] as const,
}

/** Query string of GET /products — shared by the list and its export. */
export function productListQuery(params: Omit<ProductListParams, 'page'> & { page?: number }) {
  return {
    ...params,
    is_active: params.is_active === undefined ? undefined : Number(params.is_active),
    archived: params.archived ? 1 : undefined,
    with_stock: params.with_stock ? 1 : undefined,
  }
}

export function useProductsQuery(params: ProductListParams) {
  return useQuery({
    queryKey: productKeys.list(params),
    queryFn: ({ signal }) => api.get<Product[]>('/products', { signal, query: productListQuery(params) }).then(toPaginated),
    placeholderData: (previous) => previous,
    // Stock on screen is never served from an older visit.
    ...(params.with_stock ? { staleTime: 0 } : {}),
  })
}

/** UX3: for each term, the products whose name, SKU or barcode match it (the list's own search). */
export function useExistingProducts(terms: string[]): Map<string, Product[]> {
  return useQueries({
    queries: terms.map((search) => {
      const params: ProductListParams = { page: 1, search }
      return {
        queryKey: productKeys.list(params),
        queryFn: ({ signal }: { signal: AbortSignal }) => api.get<Product[]>('/products', { signal, query: productListQuery(params) }).then(toPaginated),
        retry: false,
      }
    }),
    combine: (results) => new Map(results.map((r, i) => [terms[i] as string, r.data?.items ?? []])),
  })
}

/** SC10: `POST /products/bulk` → how many products and variants changed. */
export function useBulkUpdateProductsMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { product_ids: string[]; changes: BulkProductChanges }) =>
      api.post<{ products: number; variants: number }>('/products/bulk', input).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: productKeys.all })
    },
  })
}

/** "Archive selected": all chosen products archived together, or none (422 when one is gone or archived). */
export function useBulkArchiveProductsMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (productIds: string[]) => api.post<{ archived: number }>('/products/bulk-archive', { product_ids: productIds }).then((r) => r.data),
    onSuccess: (_, productIds) => {
      for (const id of productIds) queryClient.removeQueries({ queryKey: productKeys.detail(id) })
      void queryClient.invalidateQueries({ queryKey: productKeys.all })
    },
  })
}

/** Low-stock and out-of-stock counts for the list's other filters (one product per page: only the totals). */
export function useStockAlertCounts(filters: Omit<ProductListParams, 'page' | 'stock'>, enabled: boolean) {
  return useQueries({
    queries: (['low', 'out'] as const).map((stock) => ({
      queryKey: ['products', 'list', 'stock-count', stock, filters] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api.get<Product[]>('/products', { signal, query: { ...productListQuery({ ...filters, stock }), per_page: 1 } }).then((r) => toPaginated(r).pagination.total),
      enabled,
    })),
    combine: (results) => ({ low: results[0]?.data, out: results[1]?.data }),
  })
}

export function useProductQuery(id: string | undefined) {
  return useQuery({
    queryKey: productKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<Product>(`/products/${id}`, { signal }).then((r) => r.data),
    enabled: !!id,
  })
}

function useProductCache() {
  const queryClient = useQueryClient()
  return (product?: Product) => {
    if (product) {
      queryClient.setQueryData(productKeys.detail(product.id), product)
      // The web listing shows the product's variants, prices and images.
      void queryClient.invalidateQueries({ queryKey: onlineCatalogKeys.product(product.id) })
    }
    void queryClient.invalidateQueries({ queryKey: ['products', 'list'] })
  }
}

export function useSaveProductMutation() {
  const update = useProductCache()

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ProductInput }) =>
      (id ? api.put<Product>(`/products/${id}`, input) : api.post<Product>('/products', input)).then((r) => r.data),
    onSuccess: (product) => update(product),
  })
}

export function useArchiveProductMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/products/${id}`),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: productKeys.detail(id) })
      void queryClient.invalidateQueries({ queryKey: ['products', 'list'] })
    },
  })
}

/** What keeps a product from being deleted for good (the records it has). */
export type PurgeBlocker = 'sales' | 'orders' | 'purchases' | 'stock' | 'kits' | 'reviews' | 'other'
export type PurgeCheck = { deletable: boolean; reason: PurgeBlocker | null }

/** PD1: asked when the delete dialog opens, so a product with history is explained before anyone confirms. */
export function useProductPurgeCheckQuery(id: string | null) {
  return useQuery({
    queryKey: ['products', 'purge-check', id ?? ''],
    queryFn: ({ signal }) => api.get<PurgeCheck>(`/products/${id}/permanent`, { signal }).then((r) => r.data),
    enabled: !!id,
    staleTime: 0,
    gcTime: 0,
  })
}

/** PD1: deletes an unused product for good (409 PRODUCT_HAS_HISTORY when it was ever used). */
export function useDeleteProductPermanentlyMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/products/${id}/permanent`),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: productKeys.detail(id) })
      void queryClient.invalidateQueries({ queryKey: ['products', 'list'] })
    },
  })
}

export function useRestoreProductMutation() {
  const update = useProductCache()

  return useMutation({
    mutationFn: (id: string) => api.post<Product>(`/products/${id}/restore`).then((r) => r.data),
    onSuccess: (product) => update(product),
  })
}

/**
 * Uploads pictures one at a time (the server takes one per request) and stops at the first
 * failure. Pictures uploaded before a failure stay, and the cached product shows them.
 */
export function useUploadProductImagesMutation() {
  const update = useProductCache()

  return useMutation({
    mutationFn: async ({ productId, files }: { productId: string; files: File[] }) => {
      let product: Product | undefined
      try {
        for (const file of files) {
          const body = new FormData()
          body.append('image', file)
          product = await api.post<Product>(`/products/${productId}/images`, body).then((r) => r.data)
        }
      } finally {
        update(product)
      }
      return product
    },
  })
}

/**
 * Puts the product's pictures in the given order (all ids, each once); the first is the main
 * picture. The new order shows at once and goes back if the server refuses it.
 */
export function useReorderProductImagesMutation(productId: string) {
  const queryClient = useQueryClient()
  const update = useProductCache()
  const key = productKeys.detail(productId)

  return useMutation({
    mutationFn: (imageIds: string[]) => api.put<Product>(`/products/${productId}/images/order`, { image_ids: imageIds }).then((r) => r.data),
    onMutate: async (imageIds) => {
      await queryClient.cancelQueries({ queryKey: key })
      const before = queryClient.getQueryData<Product>(key)
      if (before) {
        const byId = new Map(before.images.map((i) => [i.id, i]))
        const images = imageIds.flatMap((id) => byId.get(id) ?? [])
        queryClient.setQueryData<Product>(key, { ...before, images })
      }
      return { before }
    },
    onError: (_error, _ids, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before)
    },
    onSuccess: (product) => update(product),
  })
}

export function useRemoveProductImageMutation(productId: string) {
  const update = useProductCache()

  return useMutation({
    mutationFn: (imageId: string) => api.delete<Product>(`/products/${productId}/images/${imageId}`).then((r) => r.data),
    onSuccess: (product) => update(product),
  })
}

/**
 * Names and first images of products by id (one cached GET /products/{id} each), for showing
 * references such as hand-picked homepage products. Missing products resolve to nothing.
 */
export function useProductNames(ids: string[]): Map<string, { name: string; image_url: string | null }> {
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: productKeys.detail(id),
      queryFn: ({ signal }: { signal: AbortSignal }) => api.get<Product>(`/products/${id}`, { signal }).then((r) => r.data),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  })
  const map = new Map<string, { name: string; image_url: string | null }>()
  results.forEach((r) => {
    if (r.data) map.set(r.data.id, { name: r.data.name, image_url: r.data.images[0]?.url ?? null })
  })
  return map
}

export function useSaveVariantGridMutation(productId: string) {
  const update = useProductCache()

  return useMutation({
    mutationFn: (input: VariantGridInput) => api.put<Product>(`/products/${productId}/variants`, input).then((r) => r.data),
    onSuccess: (product) => update(product),
  })
}

/** Photos by colour and swatch styles (P1a §1). */
export function useSaveOptionImagesMutation(productId: string) {
  const update = useProductCache()

  return useMutation({
    mutationFn: (input: OptionImagesInput) => api.put<Product>(`/products/${productId}/option-images`, input).then((r) => r.data),
    onSuccess: (product) => update(product),
  })
}

/**
 * Stock changes from the variant grid go through Inventory's adjustment use case (audited,
 * in a transaction); the product is refetched for the new stock figures.
 */
export function useGridStockAdjustmentMutation(productId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { store_id: string; reason: AdjustmentReason; lines: { variant_id: string; quantity?: string; counted_quantity?: string; batch_number?: string; expires_on?: string; serials?: string[] }[] }) =>
      api.post<{ id: string; number: string }>('/inventory/adjustments', { ...input, note: 'Variant grid' }).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: productKeys.detail(productId) })
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.all })
    },
  })
}

/** UX3: a new product's opening stock (reason "opening"), valued at its cost price. */
export function useOpeningStockMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    // PO1: a new product with options gets the same quantity on every variant, in one adjustment.
    mutationFn: ({ variantIds, storeId, quantity }: { variantIds: string[]; storeId: string; quantity: string }) =>
      api.post<{ id: string; number: string }>('/inventory/adjustments', { store_id: storeId, reason: 'opening', note: 'New product', lines: variantIds.map((id) => ({ variant_id: id, quantity })) }).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: productKeys.all })
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.all })
    },
  })
}

export type BackInStockParams = { page: number; status?: 'open' | 'notified' }

export function useBackInStockQuery(productId: string, params: BackInStockParams) {
  return useQuery({
    queryKey: productKeys.backInStock(productId, params),
    queryFn: ({ signal }) => api.get<BackInStockRequest[]>(`/products/${productId}/back-in-stock-requests`, { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}
