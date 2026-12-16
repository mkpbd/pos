import { useContext, useEffect, useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BuyForm } from '../cart/add-to-cart'
import { isNotFound, useProductQuery, type ProductPreview } from '../catalog/api'
import { ProductZone } from '../builder/zone'
import { PageRenderer } from '../builder/page-renderer'
import { ProductTitleH1Ctx } from '../builder/elements/product-types'
import type { BuilderPage } from '../builder/types'
import { Breadcrumbs } from '../catalog/breadcrumbs'
import { ProductBadges } from '../catalog/product-card'
import { ProductDetails } from '../catalog/product-details'
import { ProductGallery } from '../catalog/product-gallery'
import { useProductLayout } from '../catalog/product-layout'
import { ProductSummary } from '../catalog/product-summary'
import { QuickBuyBar } from '../catalog/quick-buy-bar'
import { recordRecentlyViewed } from '../catalog/recently-viewed'
import { useStickySummaryTop } from '../catalog/use-sticky-summary'
import { galleryPhotos } from '../catalog/use-variant-selection'
import { REVIEWS_SECTION_ID, REVIEWS_TAB_ID } from '../reviews/display'
import { RatingSummaryLink } from '../reviews/product-reviews'
import { ShareBar } from '../social/share-bar'
import { WhatsAppOrderButton } from '../social/whatsapp'
import type { ProductDetail } from '../types'
import { WishlistButton } from '../wishlist/wishlist-button'
import { useDocumentMeta } from '../use-document-meta'
import { useLocale } from '../i18n/locale'
import { BootstrapContext } from '../api'
import { productData } from '../tracking/payloads'
import { track } from '../tracking/track'
import { useTrackOnce } from '../tracking/use-track-once'
import { ProductSkeleton } from '../components/page-skeletons'
import { useFlatCanvas } from '../theme'
import { NotFoundPage } from './not-found-page'
import { ProductPageProvider } from './product-page-context'
import { useProductPage } from './product-page-state'
import { RecentlyViewed, RelatedSections } from './product-page-parts'
import { productLayoutFacts, quickBuyBarOn } from './product-layout-facts'

const PREVIEW_STATES = {
  draft: 'catalog.preview.draft',
  scheduled: 'catalog.preview.scheduled',
  expired: 'catalog.preview.expired',
} as const

export function ProductPage() {
  const { slug = '' } = useParams()
  return <ProductPageContent key={slug} slug={slug} />
}

function ProductPageContent({ slug }: { slug: string }) {
  const [params] = useSearchParams()
  // Staff previews: `?preview=1` opens an unpublished listing, `?preview=draft` (P1b) also shows builder zone drafts.
  const previewParam = params.get('preview')
  const preview: ProductPreview = previewParam === 'draft' ? 'draft' : previewParam === '1'
  const product = useProductQuery(slug, preview)
  const data = product.data
  const { t } = useLocale()

  // Canonical without ?variant= (one URL per product); previews are never indexed.
  useDocumentMeta(
    data
      ? {
          title: data.seo.title || data.name,
          description: data.seo.description || data.short_description,
          image: data.seo.image_url ?? data.images[0]?.url,
          canonical: data.url,
          type: 'product',
          noindex: Boolean(preview) || Boolean(data.preview_state),
        }
      : null,
  )

  useEffect(() => {
    if (data && !data.preview_state) recordRecentlyViewed(data.slug)
  }, [data])

  // BD1c: the ad pixels' ViewContent, once per product shown (never for a staff preview of an unpublished one).
  const currency = useContext(BootstrapContext)?.store.currency ?? null
  useTrackOnce(data && !data.preview_state ? data.id : null, () => {
    if (data) track('view_content', productData(data, data.variants.find((v) => v.id === params.get('variant')) ?? null, currency))
  })

  if (isNotFound(product.error)) return <NotFoundPage />
  if (product.error) {
    return (
      <section className="mx-auto max-w-sf px-4 py-16 text-center">
        <h1 className="text-2xl font-bold">{t('catalog.product.loadFailed')}</h1>
        <Button className="mt-4 h-11 rounded-sf-button px-6" onClick={() => void product.refetch()}>{t('common.tryAgain')}</Button>
      </section>
    )
  }
  if (!data) return <ProductSkeleton label={t('catalog.product.loading')} />

  return <ProductView product={data} />
}

/**
 * The product page. P1b: the theme's product layout (gallery side, thumbnail position, sticky
 * summary, details as tabs, accordion or stacked), "Buy now" next to "Add to cart" with a quick-buy
 * bar once the buy area scrolls away, the delivery note and the `product.below_price` zone under the
 * price, questions & answers next to the reviews, "Frequently bought together" to add in one go, and
 * the `product.after` / `product.bottom` zones — each resolved by the server for this product.
 * P2b: "Order on WhatsApp" under "Buy now" and the share bar at the end of the summary.
 * B22b: a product layout built in the store builder (`product.layout`) replaces all of it (zones
 * included), its product blocks sharing the same page state (ProductPageProvider).
 */
function ProductView({ product }: { product: ProductDetail }) {
  const layout = useProductLayout()
  return (
    <ProductPageProvider product={product} detailsMode={product.layout ? null : layout.details}>
      {product.layout ? <ProductBuilderView page={product.layout} /> : <ClassicProductView />}
    </ProductPageProvider>
  )
}

/** The staff preview's notice (an unpublished, scheduled or expired product). */
function PreviewNotice({ product }: { product: ProductDetail }) {
  const { t } = useLocale()
  const previewKey = product.preview_state ? PREVIEW_STATES[product.preview_state as keyof typeof PREVIEW_STATES] : undefined
  if (!previewKey) return null
  return (
    <p role="status" className="bg-neutral-900 px-4 py-1.5 text-center text-xs font-semibold text-white">
      {t(previewKey)}
    </p>
  )
}

function ClassicProductView() {
  const { product, variant, selection, choose, gallery, promo, box, section, sections, pageRef, buyRef, summaryRef, ...page } = useProductPage()!
  const layout = useProductLayout()
  const { t } = useLocale()
  const stickyTop = useStickySummaryTop(summaryRef, layout.sticky_summary)
  // UX1: on a theme without a card colour the panels would only be empty padding (a dark scheme has the colour).
  const flat = useFlatCanvas() && 'p-0 md:p-0 sf-dark:p-4 sf-dark:md:p-8'

  return (
    <article ref={pageRef} data-testid="product-page" data-gallery={layout.gallery} data-details={layout.details}>
      <PreviewNotice product={product} />
      <div className="bg-sf-surface">
        <div className="mx-auto max-w-sf px-4 py-5">
          <Breadcrumbs items={product.breadcrumbs} />
        </div>
      </div>

      <div className="mx-auto max-w-sf px-4 pt-8">
        <div className={cn('grid gap-8 rounded-sf-card bg-sf-surface p-4 md:grid-cols-2 md:p-8 lg:gap-12', flat, layout.sticky_summary && 'md:items-start')}>
          <div className={cn('relative min-w-0', layout.gallery === 'right' && 'md:order-last')}>
            <ProductGallery
              images={gallery.images}
              name={product.name}
              index={gallery.index}
              onIndexChange={gallery.setIndex}
              photos={galleryPhotos(product, gallery)}
              video={gallery.video}
              thumbnails={layout.thumbnails}
              overlay={
                <ProductBadges
                  onSale={variant ? variant.on_sale : product.on_sale}
                  discountPercent={null}
                  isNew={product.is_new}
                  inStock={variant ? variant.in_stock : product.in_stock}
                  promotionLabel={promo?.label}
                  custom={product.badges}
                  className="absolute top-3 left-3 max-w-[calc(100%-1.5rem)]"
                />
              }
            />
          </div>
          <div
            ref={summaryRef}
            className={cn('flex min-w-0 flex-col gap-5', layout.sticky_summary && 'md:sticky md:self-start')}
            style={stickyTop === null ? undefined : { top: `calc(var(--sf-popup-bar-top, 0px) + ${stickyTop}px)` }}
            data-testid="product-summary"
          >
            <div className="flex flex-col gap-2">
              <h1 className="text-3xl leading-tight font-extrabold lg:text-4xl">{product.name}</h1>
              <RatingSummaryLink rating={product.rating} onOpen={() => page.openSection(REVIEWS_TAB_ID)} />
            </div>
            <ProductSummary
              product={product}
              variant={variant}
              selection={selection}
              onChoose={choose}
              belowPrice={<ProductZone zone="product.below_price" product={product} inline />}
            />
            <div ref={buyRef} className="flex flex-col gap-3 border-t pt-5" data-testid="buy-area">
              <BuyForm
                key={variant?.id ?? 'none'}
                product={product}
                variant={variant}
                box={box}
                buyNow
                extra={<WhatsAppOrderButton product={product} variant={variant} quantity={box.quantity} />}
              />
              <WishlistButton product={product} name={product.name} appearance="text" />
            </div>
            {product.category?.slug && (
              <p className="border-t pt-4 text-sm">
                {t('catalog.product.category')}{' '}
                <Link to={`/category/${product.category.slug}`} className="font-semibold text-sf-link hover:underline">
                  {product.category.name}
                </Link>
              </p>
            )}
            {/* P2b: never for a staff preview (its address is not for sharing). */}
            {!product.preview_state && (
              <ShareBar
                target={{ url: product.url, title: product.name, image: product.seo.image_url ?? product.images[0]?.url ?? null }}
                label={t('social.share.product')}
                className={product.category?.slug ? undefined : 'border-t pt-4'}
              />
            )}
          </div>
        </div>

        {sections.length > 0 && (
          <section id={REVIEWS_SECTION_ID} aria-label={t('catalog.product.information')} className={cn('mt-8 scroll-mt-24 rounded-sf-card bg-sf-surface p-4 md:p-8', flat)}>
            <ProductDetails
              sections={sections}
              mode={layout.details}
              label={t('catalog.product.information')}
              active={section.id}
              request={section.request}
              onActivate={page.activateSection}
            />
          </section>
        )}
      </div>

      {/* B4: the store builder's "after the details" zone, full width below the details and tabs. */}
      <ProductZone zone="product.after" product={product} />

      <div className="mx-auto max-w-sf px-4 pb-8">
        <RelatedSections product={product} variant={variant} onChooseOptions={page.chooseOptions} />
        <RecentlyViewed currentSlug={product.slug} />
      </div>

      {/* P1b: the very end of the product page. */}
      <ProductZone zone="product.bottom" product={product} />

      <QuickBuyBar product={product} variant={variant} box={box} image={page.barImage} watch={buyRef} onChooseOptions={page.chooseOptions} onNotify={page.notify} />
    </article>
  )
}

/**
 * B22b: the product page as its builder layout draws it — sections, columns, any element and the
 * product blocks, with per-device styles, schedules, audiences and motion as on any builder page.
 * One `h1`: the first title block asking for it, else a visually hidden one. The quick-buy bar
 * follows the Buy block unless the layout turns it off. The product zones are not drawn.
 */
function ProductBuilderView({ page: layoutPage }: { page: BuilderPage }) {
  const { product, variant, box, pageRef, buyRef, ...page } = useProductPage()!
  const facts = useMemo(() => productLayoutFacts(layoutPage), [layoutPage])

  return (
    <article ref={pageRef} data-testid="product-page" data-layout="builder">
      <PreviewNotice product={product} />
      {facts.h1Id === null && <h1 className="sr-only">{product.name}</h1>}
      <ProductTitleH1Ctx value={facts.h1Id}>
        <PageRenderer page={layoutPage} testId="product-layout" scope="product" />
      </ProductTitleH1Ctx>
      {facts.hasBuy && quickBuyBarOn(layoutPage) && (
        <QuickBuyBar product={product} variant={variant} box={box} image={page.barImage} watch={buyRef} onChooseOptions={page.chooseOptions} onNotify={page.notify} />
      )}
    </article>
  )
}
