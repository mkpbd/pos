import { useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api/client'
import { ProductPageProvider } from '../../pages/product-page-context'
import { useProductPage } from '../../pages/product-page-state'
import type { ProductDetail } from '../../types'
import { ProductPreviewSourceCtx, type PreviewWidgetPart, type ProductPreviewSource } from '../elements/product-preview-data'

/*
 * B22b: the canvas of a product layout draws the document with the product it is previewed with
 * (render `previewProduct`, a slug). The canvas runs on the admin origin, so the product detail
 * comes from the builder's own endpoint (GET /storefront/builder/preview-product — the store's
 * product detail, unpublished listings included). It is the canvas's one request that runs while
 * the canvas is offline (networkMode `always`); a failed load leaves the product blocks outlined.
 * B23a: its related / frequently bought / recently viewed / reviews widgets load their part from
 * GET /storefront/builder/preview-product/{part} when drawn (../elements/product-preview-data.ts).
 */

const previewProductKey = (slug: string, locale: string) => ['builder-canvas', 'preview-product', slug, locale] as const

function usePreviewProduct(slug: string | null, locale: string) {
  return useQuery({
    queryKey: previewProductKey(slug ?? '', locale),
    queryFn: ({ signal }) => api.get<ProductDetail>('/storefront/builder/preview-product', { signal, query: { slug: slug ?? '', lang: locale } }).then((r) => r.data),
    enabled: slug !== null,
    networkMode: 'always',
    retry: false,
  })
}

/** The document inside the preview product's page (its blocks draw that product); without one, as it is. */
export function CanvasProductScope({ slug, locale, children }: { slug: string | null; locale: string; children: ReactNode }) {
  const product = usePreviewProduct(slug, locale).data
  const productId = product?.id ?? null
  const source = useMemo<ProductPreviewSource | null>(
    () =>
      slug && productId
        ? {
            key: [slug, locale],
            load: (part: PreviewWidgetPart, signal: AbortSignal) =>
              api
                .get<unknown>(`/storefront/builder/preview-product/${part}`, { signal, query: part === 'reviews' ? { product: productId } : { slug, lang: locale } })
                .then((r) => r.data),
          }
        : null,
    [slug, productId, locale],
  )
  if (!slug || !product) return <>{children}</>
  return (
    // A new product starts from its own default variant and photos.
    <ProductPageProvider key={product.id} product={product}>
      <ProductPreviewSourceCtx value={source}>
        <CanvasProductPage>{children}</CanvasProductPage>
      </ProductPreviewSourceCtx>
    </ProductPageProvider>
  )
}

function CanvasProductPage({ children }: { children: ReactNode }) {
  const { pageRef, product } = useProductPage()!
  return (
    <article ref={pageRef} data-testid="canvas-product-page" data-product={product.slug}>
      {children}
    </article>
  )
}
