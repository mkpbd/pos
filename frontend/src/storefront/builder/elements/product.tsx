import { useContext, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { BuyForm } from '../../cart/add-to-cart'
import { useProductsBySlugsQuery } from '../../catalog/api'
import { Breadcrumbs } from '../../catalog/breadcrumbs'
import { DeliveryNote } from '../../catalog/delivery-note'
import { FrequentlyBought } from '../../catalog/frequently-bought'
import { ProductBadges } from '../../catalog/product-card'
import { ProductDetails } from '../../catalog/product-details'
import { ProductGallery } from '../../catalog/product-gallery'
import { Availability, SummaryBrand, SummaryPrice } from '../../catalog/product-summary'
import { readRecentlyViewed } from '../../catalog/recently-viewed'
import { galleryPhotos } from '../../catalog/use-variant-selection'
import { VariantSelector } from '../../catalog/variant-selector'
import { useLocale } from '../../i18n/locale'
import { useProductPage, type ProductPageValue } from '../../pages/product-page-state'
import { ProductRow } from '../../pages/product-page-parts'
import { QUESTIONS_TAB_ID, REVIEWS_SECTION_ID, REVIEWS_TAB_ID } from '../../reviews/display'
import { RatingSummaryLink } from '../../reviews/product-reviews'
import { ShareBar } from '../../social/share-bar'
import { WhatsAppOrderButton } from '../../social/whatsapp'
import { WishlistButton } from '../../wishlist/wishlist-button'
import { DraftPlaceholder } from '../preview-mark'
import { elementMeta } from '../registry'
import { isProductElementType, ProductTitleH1Ctx } from './product-types'
import { useWidgetRecentlyViewedSample, useWidgetRelated, useWidgetReviewsSeed } from './product-preview-data'
import type { ProductDetailsSectionKey, ProductMetaField, ProductPageElement, RenderElement } from '../types'
import { oneOf } from '../validate'
import { bool, str, type El } from './shared'

/*
 * B22b: the product page's own blocks in a builder product layout (contract §1.3). Each reads the
 * product page around it (../../pages/product-page-context.tsx) and draws the classic page's own
 * component, so the layout and the classic page behave alike. Outside a product page (or without
 * the product, e.g. the canvas before its preview product loads) visitors see nothing and a draft
 * preview keeps an outlined place. Roots carry `data-b` (compiled styles, canvas outlines).
 */

type ProductType = ProductPageElement['type']

const DETAIL_IDS: Record<ProductDetailsSectionKey, string> = {
  description: 'description',
  specifications: 'specifications',
  reviews: REVIEWS_TAB_ID,
  questions: QUESTIONS_TAB_ID,
}
const DETAIL_KEYS = Object.keys(DETAIL_IDS) as ProductDetailsSectionKey[]
const META_FIELDS: readonly ProductMetaField[] = ['sku', 'category', 'brand', 'stock']

/** A list prop's known values in their order, without repeats; absent / not a list = `fallback`. */
function listOf<T extends string>(value: unknown, known: readonly T[], fallback: readonly T[]): T[] {
  if (!Array.isArray(value)) return [...fallback]
  return value.filter((item, i): item is T => typeof item === 'string' && (known as readonly string[]).includes(item) && value.indexOf(item) === i)
}

type BlockProps<T extends ProductType> = { element: El<T>; page: ProductPageValue }

const RENDERERS: { [T in ProductType]: (props: BlockProps<T>) => ReactNode } = {
  product_breadcrumbs: ({ element, page }) =>
    page.product.breadcrumbs.length > 0 ? (
      <div data-b={element.id}>
        <Breadcrumbs items={page.product.breadcrumbs} />
      </div>
    ) : (
      <DraftPlaceholder element={element} />
    ),
  product_gallery: GalleryBlock,
  product_title: TitleBlock,
  product_rating: ({ element, page }) =>
    page.product.rating && page.product.rating.count > 0 ? (
      <div data-b={element.id} className="flex">
        <RatingSummaryLink rating={page.product.rating} onOpen={() => page.openSection(REVIEWS_TAB_ID)} showCount={bool(element.props?.show_count, true)} />
      </div>
    ) : (
      <DraftPlaceholder element={element} />
    ),
  product_price: ({ element, page }) => (
    <div data-b={element.id} className="flex flex-col gap-5">
      <SummaryPrice product={page.product} variant={page.variant} showSavings={bool(element.props?.show_savings, true)} />
      <DeliveryNote delivery={page.product.delivery} />
    </div>
  ),
  product_short_description: ({ element, page }) =>
    page.product.short_description ? (
      <p data-b={element.id} className="leading-relaxed whitespace-pre-line">
        {page.product.short_description}
      </p>
    ) : (
      <DraftPlaceholder element={element} />
    ),
  product_buy: BuyBlock,
  product_wishlist: ({ element, page }) => (
    <div data-b={element.id}>
      <WishlistButton product={page.product} name={page.product.name} appearance="text" />
    </div>
  ),
  product_meta: MetaBlock,
  product_share: ShareBlock,
  product_details: DetailsBlock,
  product_related: RelatedBlock,
  product_frequently_bought: FrequentlyBoughtBlock,
  product_recently_viewed: RecentlyViewedBlock,
}

/** One product block (the caller has checked its visibility). */
export function ProductElementContent({ element }: { element: RenderElement }) {
  const page = useProductPage()
  if (!isProductElementType(element.type)) return null
  if (!page) return <DraftPlaceholder element={element} hint={elementMeta(element.type)?.label} />
  const Render = RENDERERS[element.type] as (props: BlockProps<ProductType>) => ReactNode
  return <Render element={element as El<ProductType>} page={page} />
}

function GalleryBlock({ element, page }: BlockProps<'product_gallery'>) {
  const { product, gallery, variant, promo } = page
  const thumbnails = oneOf(element.props?.thumbnails, ['bottom', 'left', 'none'] as const) ?? 'bottom'
  return (
    <div data-b={element.id} className="relative min-w-0">
      <ProductGallery
        images={gallery.images}
        name={product.name}
        index={gallery.index}
        onIndexChange={gallery.setIndex}
        photos={galleryPhotos(product, gallery)}
        video={gallery.video}
        thumbnails={thumbnails === 'left' ? 'side' : thumbnails}
        zoom={bool(element.props?.zoom, true)}
        overlay={
          bool(element.props?.badges, true) ? (
            <ProductBadges
              onSale={variant ? variant.on_sale : product.on_sale}
              discountPercent={null}
              isNew={product.is_new}
              inStock={variant ? variant.in_stock : product.in_stock}
              promotionLabel={promo?.label}
              custom={product.badges}
              className="absolute top-3 left-3 max-w-[calc(100%-1.5rem)]"
            />
          ) : undefined
        }
      />
    </div>
  )
}

function TitleBlock({ element, page }: BlockProps<'product_title'>) {
  const h1Id = useContext(ProductTitleH1Ctx)
  const wantsH1 = (oneOf(element.props?.tag, ['h1', 'h2'] as const) ?? 'h1') === 'h1'
  const Tag = wantsH1 && (h1Id === undefined || h1Id === element.id) ? 'h1' : 'h2'
  return (
    <Tag data-b={element.id} className="text-3xl leading-tight font-extrabold lg:text-4xl">
      {page.product.name}
    </Tag>
  )
}

function BuyBlock({ element, page }: BlockProps<'product_buy'>) {
  const { product, variant, box, buyRef } = page
  return (
    <div data-b={element.id} ref={buyRef} className="flex flex-col gap-5" data-testid="buy-area">
      <VariantSelector product={product} selection={page.selection} onChoose={page.choose} />
      <BuyForm
        key={variant?.id ?? 'none'}
        product={product}
        variant={variant}
        box={box}
        buyNow
        showQuantity={bool(element.props?.show_quantity, true)}
        fullWidth={bool(element.props?.full_width_button, false)}
        extra={bool(element.props?.show_whatsapp, true) ? <WhatsAppOrderButton product={product} variant={variant} quantity={box.quantity} /> : undefined}
      />
    </div>
  )
}

function MetaBlock({ element, page }: BlockProps<'product_meta'>) {
  const { t } = useLocale()
  const { product, variant } = page
  const fields = listOf(element.props?.fields, META_FIELDS, ['sku', 'category'])
  // The chosen variant's SKU; a product with one variant has it before any choice.
  const sku = variant?.sku ?? (product.variants.length === 1 ? (product.variants[0]?.sku ?? null) : null)
  const parts: ReactNode[] = []
  for (const field of fields) {
    if (field === 'sku' && sku) {
      parts.push(
        <p key="sku">
          {t('catalog.summary.sku')} <span className="font-medium text-sf-heading" data-testid="meta-sku">{sku}</span>
        </p>,
      )
    } else if (field === 'category' && product.category?.slug) {
      parts.push(
        <p key="category">
          {t('catalog.product.category')}{' '}
          <Link to={`/category/${product.category.slug}`} className="font-semibold text-sf-link hover:underline">
            {product.category.name}
          </Link>
        </p>,
      )
    } else if (field === 'brand' && product.brand) {
      parts.push(<SummaryBrand key="brand" product={product} />)
    } else if (field === 'stock') {
      parts.push(
        <Availability key="stock" inStock={variant ? variant.in_stock : product.in_stock} lowStock={variant?.low_stock ?? false} stockLeft={variant?.stock_left ?? null} />,
      )
    }
  }
  if (parts.length === 0) return <DraftPlaceholder element={element} />
  return (
    <div data-b={element.id} className="flex flex-col gap-2 text-sm" data-testid="product-meta">
      {parts}
    </div>
  )
}

function ShareBlock({ element, page }: BlockProps<'product_share'>) {
  const { t } = useLocale()
  const { product } = page
  // P2b: never for a staff preview (its address is not for sharing).
  if (product.preview_state) return <DraftPlaceholder element={element} />
  return (
    <div data-b={element.id}>
      <ShareBar target={{ url: product.url, title: product.name, image: product.seo.image_url ?? product.images[0]?.url ?? null }} label={t('social.share.product')} />
    </div>
  )
}

function DetailsBlock({ element, page }: BlockProps<'product_details'>) {
  const { t } = useLocale()
  const mode = oneOf(element.props?.layout, ['tabs', 'accordion', 'stacked'] as const) ?? 'tabs'
  const keys = listOf(element.props?.sections, DETAIL_KEYS, DETAIL_KEYS)
  const sections = keys.flatMap((key) => page.sections.filter((section) => section.id === DETAIL_IDS[key]))
  // B23a: in the editor canvas the reviews part draws the preview product's real reviews.
  useWidgetReviewsSeed(page.product.slug, sections.some((section) => section.id === REVIEWS_TAB_ID))
  if (sections.length === 0) return <DraftPlaceholder element={element} />
  return (
    <section data-b={element.id} id={REVIEWS_SECTION_ID} aria-label={t('catalog.product.information')} className="scroll-mt-24">
      {/* Remounted when the layout changes (the canvas), so the accordion starts from its first part again. */}
      <ProductDetails
        key={mode}
        sections={sections}
        mode={mode}
        label={t('catalog.product.information')}
        active={page.section.id}
        request={page.section.request}
        onActivate={page.activateSection}
      />
    </section>
  )
}

/** A product row's title: the block's own (already in the shopper's language), else the page's. */
const titleOf = (value: unknown) => str(value).trim() || undefined

function RelatedBlock({ element, page }: BlockProps<'product_related'>) {
  const related = useWidgetRelated(page.product.slug)
  const { t } = useLocale()
  const cards = Array.isArray(related?.related) ? related.related : []
  if (cards.length === 0) return <DraftPlaceholder element={element} />
  return (
    <div data-b={element.id} className="min-w-0">
      <ProductRow title={titleOf(element.props?.title) ?? t('catalog.product.related')} products={cards} className="" />
    </div>
  )
}

function FrequentlyBoughtBlock({ element, page }: BlockProps<'product_frequently_bought'>) {
  const related = useWidgetRelated(page.product.slug)
  const cards = Array.isArray(related?.frequently_bought) ? related.frequently_bought : []
  if (cards.length === 0) return <DraftPlaceholder element={element} />
  return (
    <div data-b={element.id}>
      <FrequentlyBought product={page.product} variant={page.variant} cards={cards} source={related?.frequently_bought_source ?? null} onChooseOptions={page.chooseOptions} />
    </div>
  )
}

function RecentlyViewedBlock({ element, page }: BlockProps<'product_recently_viewed'>) {
  // B23a: the editor canvas has no shopper history — a few sample products stand in, with a note.
  const sample = useWidgetRecentlyViewedSample(page.product.slug)
  const [slugs] = useState(() => (sample.inCanvas ? [] : readRecentlyViewed().filter((s) => s !== page.product.slug).slice(0, 8)))
  const products = useProductsBySlugsQuery(slugs)
  const { t } = useLocale()
  const cards = (sample.inCanvas ? sample.products : products.data) ?? []
  if (cards.length === 0) return <DraftPlaceholder element={element} />
  return (
    <div data-b={element.id} className="min-w-0">
      {sample.inCanvas && (
        <p className="mb-2 text-xs text-sf-text" data-testid="recently-viewed-sample">
          Sample products — each shopper sees the ones they viewed.
        </p>
      )}
      <ProductRow title={titleOf(element.props?.title) ?? t('catalog.product.recentlyViewed')} products={cards} className="" />
    </div>
  )
}
