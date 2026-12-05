import { createContext, useContext, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRelatedProductsQuery } from '../../catalog/api'
import { useLocale } from '../../i18n/locale'
import { localized, reviewKeys } from '../../store-keys'
import type { ProductCard, ProductReviews, RelatedProducts } from '../../types'

/*
 * B23a: the product page widgets in the editor canvas. The canvas runs on the admin origin with
 * its store queries paused, so related / frequently bought / recently viewed / reviews used to
 * stay outlined. The canvas (./canvas/preview-product.tsx) provides a source that loads the same
 * data from the builder's staff endpoint for the preview product; each widget asks for its part
 * only when it is drawn, and the answer is kept per preview product and language (the canvas
 * query client never drops it). On the store there is no source and the widgets load as before.
 */

export type PreviewWidgetPart = 'related' | 'recently-viewed' | 'reviews'

export type ProductPreviewSource = {
  /** Identifies the preview product and language (part of each answer's cache key). */
  key: readonly unknown[]
  load: (part: PreviewWidgetPart, signal: AbortSignal) => Promise<unknown>
}

export const ProductPreviewSourceCtx = createContext<ProductPreviewSource | null>(null)

/** The editor's stand-ins for "recently viewed" (there is no shopper history there). */
export type PreviewSample = { products: ProductCard[]; sample: true }

function usePreviewPart<T>(source: ProductPreviewSource | null, part: PreviewWidgetPart, enabled = true) {
  return useQuery({
    queryKey: ['builder-canvas', 'preview-widgets', ...(source?.key ?? []), part],
    queryFn: ({ signal }) => source!.load(part, signal) as Promise<T>,
    enabled: source !== null && enabled,
    // The canvas's store queries are paused (offline); this one asks the admin API.
    networkMode: 'always',
    retry: false,
  })
}

/** Related and frequently bought together: the store's query, or the canvas's preview answer. */
export function useWidgetRelated(slug: string): RelatedProducts | undefined {
  const source = useContext(ProductPreviewSourceCtx)
  const store = useRelatedProductsQuery(slug, source === null)
  const preview = usePreviewPart<RelatedProducts>(source, 'related')
  return source ? preview.data : store.data
}

/** In the canvas: sample products for "recently viewed" (null on the store, which uses the shopper's own). */
export function useWidgetRecentlyViewedSample(slug: string): { inCanvas: boolean; products: ProductCard[] | undefined } {
  const source = useContext(ProductPreviewSourceCtx)
  const preview = usePreviewPart<PreviewSample>(source, 'recently-viewed')
  const products = preview.data && Array.isArray(preview.data.products) ? preview.data.products.filter((p) => p.slug !== slug) : undefined
  return { inCanvas: source !== null, products }
}

/** The first reviews page as the store's reviews part asks for it first (newest, all ratings). */
const FIRST_PAGE = { sort: 'newest', rating: null, page: 1 } as const

type ReviewsAnswer = { data?: unknown; summary?: ProductReviews['summary'] }

/**
 * In the canvas, while the details block shows the reviews part: its first page loaded once and
 * placed where the store's reviews part reads it, so that part draws real reviews (or its empty state).
 */
export function useWidgetReviewsSeed(slug: string, enabled: boolean): void {
  const source = useContext(ProductPreviewSourceCtx)
  const { locale } = useLocale()
  const client = useQueryClient()
  const preview = usePreviewPart<ReviewsAnswer>(source, 'reviews', enabled)
  const answer = preview.data
  useEffect(() => {
    if (!answer || !answer.summary) return
    const reviews = (Array.isArray(answer.data) ? answer.data : []) as ProductReviews['reviews']
    const value: ProductReviews = {
      reviews,
      summary: answer.summary,
      pagination: { current_page: 1, per_page: 10, total: answer.summary.count, last_page: Math.max(1, Math.ceil(answer.summary.count / 10)) },
    }
    client.setQueryData(localized(reviewKeys.product(slug, FIRST_PAGE), locale), value)
  }, [answer, client, slug, locale])
}
