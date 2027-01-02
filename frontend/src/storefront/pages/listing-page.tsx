import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useBrandQuery, useCategoryQuery } from '../catalog/api'
import { ListingBody, ListingSpinner } from '../catalog/listing-body'
import { ListingHeader } from '../catalog/listing-header'
import { listingBreadcrumbs } from '../catalog/listing-header-parts'
import { useListingController } from '../catalog/listing-controller'
import { isWholeList, parseListingState, type ListingScope } from '../catalog/listing-params'
import { useShopGroupsQuery, useStorefront } from '../api'
import { useTemplateQuery } from '../builder/api'
import { brandContext, categoryContext, storeContext } from '../builder/templates/context'
import type { StorePageRuntime } from '../builder/templates/runtime'
import { useTemplateEnabled } from '../builder/templates/enabled'
import { StoreTemplateView } from '../builder/templates/template-view'
import type { StoreTemplateKey } from '../builder/templates/types'
import { BuilderZone } from '../builder/zone'
import { useLocale } from '../i18n/locale'
import { useListingMeta } from './listing-meta'
import { NotFoundPage } from './not-found-page'
import { ShopGroups } from './shop-groups'

export function ShopPage() {
  return <ListingRoute scope={{ kind: 'shop' }} template="shop" />
}

export function SearchPage() {
  return <ListingRoute scope={{ kind: 'search' }} template="search" />
}

export function CategoryPage() {
  const { slug = '' } = useParams()
  return <ListingRoute key={slug} scope={{ kind: 'category', slug }} template="category" />
}

export function BrandPage() {
  const { slug = '' } = useParams()
  return <ListingRoute key={slug} scope={{ kind: 'brand', slug }} template="brand" />
}

/** B14: the store page template when one is published for this page type, else the standard listing page. */
function ListingRoute({ scope, template }: { scope: ListingScope; template: StoreTemplateKey }) {
  const enabled = useTemplateEnabled(template)
  return enabled ? <TemplateListingPage scope={scope} template={template} /> : <ListingPage scope={scope} />
}

/**
 * A listing page drawn from its template: the route still loads the category / brand (404s, meta,
 * the page context) and keeps the standard page's meta; the template's product listing element
 * draws the products with the URL's filters and reports the total for the page context.
 */
function TemplateListingPage({ scope, template }: { scope: ListingScope; template: StoreTemplateKey }) {
  const [params] = useSearchParams()
  const state = useMemo(() => parseListingState(params), [params])
  const bootstrap = useStorefront()
  const { t } = useLocale()
  const [total, setTotal] = useState<number | null>(null)
  // Starts loading the template alongside the category / brand.
  useTemplateQuery(template)

  const category = useCategoryQuery(scope.kind === 'category' ? scope.slug : '', scope.kind === 'category')
  const brand = useBrandQuery(scope.kind === 'brand' ? scope.slug : '', scope.kind === 'brand')
  // The listing's own 404 (an unknown category / brand) is the category / brand query's too.
  const { heading, notFound } = useListingMeta(scope, state, category, brand, null)

  const runtime = useMemo<StorePageRuntime>(
    () => ({
      context: {
        template,
        store: storeContext(bootstrap),
        category: scope.kind === 'category' && category.data ? categoryContext(category.data, total) : null,
        brand: scope.kind === 'brand' && brand.data ? brandContext(brand.data, total) : null,
        search: scope.kind === 'search' ? { query: state.q, result_count: state.q ? total : null } : null,
      },
      // CAT1: what the listing's own header draws (the category / brand the route loaded).
      listing: { scope, onTotal: setTotal, heading, category: category.data ?? null, brand: brand.data ?? null },
    }),
    [template, bootstrap, scope, category.data, brand.data, state.q, total, heading],
  )

  if (notFound) return <NotFoundPage />
  if ((scope.kind === 'category' && category.isPending) || (scope.kind === 'brand' && brand.isPending)) return <ListingSpinner label={t('catalog.listing.loading')} />
  if (scope.kind === 'category' && category.error) return <ListingPage scope={scope} />
  if (scope.kind === 'brand' && brand.error) return <ListingPage scope={scope} />

  return (
    <div data-testid="listing-page">
      <StoreTemplateView template={template} runtime={runtime} fallback={<ListingPage scope={scope} />} heading={heading} />
    </div>
  )
}

/**
 * The product listing shared by /shop, /search, /category/:slug and /brand/:slug: header with
 * breadcrumbs, filters (sidebar on desktop, drawer on mobile), toolbar, cards and pagination.
 * Every filter, the sort, page size, page and view live in the URL. SGP1: /shop shows its product
 * groups above the list until the shopper narrows, sorts or pages it.
 */
function ListingPage({ scope }: { scope: ListingScope }) {
  const controller = useListingController(scope)
  const { state, results: listing } = controller
  const { t } = useLocale()
  const groupCount = useStorefront().shop_groups ?? 0
  const grouped = scope.kind === 'shop' && groupCount > 0 && isWholeList(state)
  const groups = useShopGroupsQuery(grouped)
  const listRef = useListWithoutGroups(grouped, grouped && (groups.isPending || (groups.data?.length ?? 0) > 0))

  const category = useCategoryQuery(scope.kind === 'category' ? scope.slug : '', scope.kind === 'category')
  const brand = useBrandQuery(scope.kind === 'brand' ? scope.slug : '', scope.kind === 'brand')
  const { heading, notFound } = useListingMeta(scope, state, category, brand, listing.error)

  if (notFound) return <NotFoundPage />

  if ((scope.kind === 'category' && category.isPending) || (scope.kind === 'brand' && brand.isPending)) return <ListingSpinner label={t('catalog.listing.loading')} />

  return (
    <div data-testid="listing-page">
      <ListingHeader heading={heading} breadcrumbs={listingBreadcrumbs(scope, heading, category.data, t)} category={category.data} brand={brand.data} />
      <BuilderZone zone="listing.top" />
      {grouped && <ShopGroups count={groupCount} groups={groups.data} pending={groups.isPending} />}
      <div ref={listRef} tabIndex={-1} className="scroll-mt-32 outline-none">
        <ListingBody controller={controller} />
      </div>
      <BuilderZone zone="listing.bottom" />
    </div>
  )
}

/**
 * SGP1: the list stays in view when the groups above it go. Most browsers keep the page in place by
 * themselves (scroll anchoring); this is for the others, and for "View all": its link goes with its
 * group, so the list takes the focus. `drawn`: rows (or the room kept for them) are on the page;
 * without them nothing moves, so the page stays where the shopper left it.
 */
function useListWithoutGroups(grouped: boolean, drawn: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const before = useRef(drawn)
  useLayoutEffect(() => {
    const gone = before.current && !grouped
    before.current = drawn
    if (!gone) return
    const focusLost = document.activeElement === null || document.activeElement === document.body
    if (focusLost || !window.CSS?.supports?.('overflow-anchor', 'auto')) ref.current?.scrollIntoView?.({ block: 'start' })
    if (focusLost) ref.current?.focus({ preventScroll: true })
  }, [grouped, drawn])
  return ref
}
