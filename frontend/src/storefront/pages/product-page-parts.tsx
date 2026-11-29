import { useState } from 'react'
import { useProductsBySlugsQuery, useRelatedProductsQuery } from '../catalog/api'
import { FrequentlyBought } from '../catalog/frequently-bought'
import { ProductCard } from '../catalog/product-card'
import { PRODUCT_RAIL_ITEM, Rail } from '../catalog/product-rail'
import { readRecentlyViewed } from '../catalog/recently-viewed'
import { useLocale } from '../i18n/locale'
import type { ProductCard as Card, ProductDetail, ProductVariant } from '../types'

/*
 * The product page's product rows — related products, "Frequently bought together" and recently
 * viewed — shared by the classic page and the B22b product blocks (one request for related and
 * frequently bought: the same query).
 */

/** A titled row of product cards; `className` (default the classic page's top margin) — B22b blocks space themselves. */
export function ProductRow({ title, products, className = 'mt-12' }: { title: string; products: Card[]; className?: string }) {
  if (products.length === 0) return null

  return (
    <section className={className || undefined} aria-label={title}>
      <h2 className="mb-6 text-2xl font-extrabold lg:text-3xl">{title}</h2>
      <Rail label={title} count={products.length} itemClassName={PRODUCT_RAIL_ITEM}>
        {products.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </Rail>
    </section>
  )
}

type RelatedProps = { product: ProductDetail; variant: ProductVariant | null; onChooseOptions: () => void }

/** "Frequently bought together" (P1b: hand-picked, else from co-purchases) and the related products (hand-picked, else same category / brand). */
export function RelatedSections({ product, variant, onChooseOptions }: RelatedProps) {
  return (
    <>
      <FrequentlyBoughtRow product={product} variant={variant} onChooseOptions={onChooseOptions} />
      <RelatedRow slug={product.slug} />
    </>
  )
}

/** "Frequently bought together" alone (B22b `product_frequently_bought`). */
export function FrequentlyBoughtRow({ product, variant, onChooseOptions }: RelatedProps) {
  const related = useRelatedProductsQuery(product.slug)
  if (!related.data) return null
  return (
    <FrequentlyBought
      product={product}
      variant={variant}
      cards={Array.isArray(related.data.frequently_bought) ? related.data.frequently_bought : []}
      source={related.data.frequently_bought_source ?? null}
      onChooseOptions={onChooseOptions}
    />
  )
}

/** The related products row; `title` (B22b `product_related`) replaces "Related products". */
export function RelatedRow({ slug, title }: { slug: string; title?: string }) {
  const related = useRelatedProductsQuery(slug)
  const { t } = useLocale()
  if (!related.data) return null
  return <ProductRow title={title || t('catalog.product.related')} products={Array.isArray(related.data.related) ? related.data.related : []} />
}

/** Up to eight products this visitor looked at before, fetched fresh (current prices). */
export function RecentlyViewed({ currentSlug, title }: { currentSlug: string; title?: string }) {
  const [slugs] = useState(() => readRecentlyViewed().filter((s) => s !== currentSlug).slice(0, 8))
  const products = useProductsBySlugsQuery(slugs)
  const { t } = useLocale()

  return <ProductRow title={title || t('catalog.product.recentlyViewed')} products={products.data ?? []} />
}
