import { useEffect, useMemo, useRef, useState } from 'react'
import { SlidersHorizontalIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { bool, isObject } from '../builder/elements/shared'
import { usePage } from '../builder/render-context'
import {
  isListingPartType,
  LISTING_PART_BOXES,
  LISTING_PART_COLUMNS,
  LISTING_PART_DESCRIPTIONS,
  LISTING_PART_FILTER_LAYOUTS,
  LISTING_PART_FILTERS,
  LISTING_PART_PER_PAGE,
  LISTING_PART_SORTS,
  LISTING_PART_SUBCATEGORIES,
  listingProductsProps,
} from '../builder/templates/listing-parts'
import { useStorePage } from '../builder/templates/runtime'
import type { RenderElement } from '../builder/types'
import { normalizeCardHover, oneOf } from '../builder/validate'
import { checkoutBoxClass } from '../checkout/checkout-look'
import { HeaderSearch } from '../components/header-search'
import { useLocale } from '../i18n/locale'
import type { ListingColumns } from '../types'
import { FilterPanel } from './filter-panel'
import { ListingPageHeader } from '../builder/elements/b14'
import { ActiveFilters, LoadMore, Results } from './listing-body'
import { useListingController, type ListingController } from './listing-controller'
import type { ListingHeaderParts } from './listing-header-parts'
import { activeFilterCount, STANDARD_DEFAULTS, type ListingDefaults, type ListingScope, type PerPage } from './listing-params'
import { ListingToolbar, Pagination } from './listing-toolbar'

/*
 * LP1: a listing page's parts, each drawn by the store listing's own pieces. They share one
 * listing: the filters, the order, the page size, the page and the view live in the page address
 * (as on the standard page), and the products come from one request whatever the number of parts.
 * The products part says how the listing starts (order, page size, pages or "Load more"); the
 * others go by it. It also carries the loading, empty and "nothing found" states.
 */

/** What the page's products part says about the listing as a whole. */
export type ListingPartsDesign = { defaults: ListingDefaults; loadMore: boolean; columns: ListingColumns }

const pickColumn = (value: unknown, choices: readonly number[], fallback: number) => (choices.includes(value as number) ? (value as number) : fallback)

/** The listing as the page's products part sets it (the store's standard order and page size without one). */
export function useListingPartsDesign(): ListingPartsDesign {
  const { page } = usePage()
  const props = listingProductsProps(page.sections)
  const key = JSON.stringify([props?.sort_default, props?.per_page, props?.pagination, props?.columns])
  return useMemo(() => {
    const p = props ?? {}
    const columns = isObject(p.columns) ? p.columns : {}
    return {
      defaults: {
        sort: oneOf(p.sort_default, LISTING_PART_SORTS) ?? STANDARD_DEFAULTS.sort,
        perPage: (LISTING_PART_PER_PAGE as readonly unknown[]).includes(p.per_page) ? (p.per_page as PerPage) : STANDARD_DEFAULTS.perPage,
      },
      loadMore: p.pagination === 'load_more',
      columns: {
        desktop: pickColumn(columns.desktop, LISTING_PART_COLUMNS.desktop, 3),
        tablet: pickColumn(columns.tablet, LISTING_PART_COLUMNS.tablet, 3),
        mobile: pickColumn(columns.mobile, LISTING_PART_COLUMNS.mobile, 2),
      } as ListingColumns,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the props by value
  }, [key])
}

const SHOP: ListingScope = { kind: 'shop' }

/** A part with the page's own listing (the category, the brand or the search words of the route). */
export function LiveListingPart({ element }: { element: RenderElement }) {
  const runtime = useStorePage()
  const design = useListingPartsDesign()
  const controller = useListingController(runtime?.listing?.scope ?? SHOP, { defaults: design.defaults, loadMore: design.loadMore })
  // The page's own fields ("24 products") go by the total, told once: by the products part.
  const report = element.type === 'listing_products' ? runtime?.listing?.onTotal : undefined
  const total = controller.results.data?.pagination.total ?? null
  useEffect(() => {
    report?.(total)
  }, [report, total])
  return <ListingPartView element={element} controller={controller} design={design} />
}

/** A part of a listing (the editor canvas draws its sample products with it). */
export function ListingPartView({ element, controller, design }: { element: RenderElement; controller: ListingController; design: ListingPartsDesign }) {
  if (!isListingPartType(element.type)) return null
  switch (element.type) {
    case 'listing_header':
      return <HeaderPart element={element} />
    case 'listing_filters':
      return <FiltersPart element={element} controller={controller} />
    case 'listing_toolbar':
      return <ToolbarPart element={element} controller={controller} />
    case 'listing_products':
      return <ProductsPart element={element} controller={controller} design={design} />
  }
}

const propsOf = (element: RenderElement): Record<string, unknown> => (isObject(element.props) ? element.props : {})
const boxOf = (p: Record<string, unknown>) => checkoutBoxClass({ sections: oneOf(p.box, LISTING_PART_BOXES) ?? 'filled' })

/** Breadcrumbs, the category's banner, the page's name, its description and its subcategories — each as the design chose. */
function HeaderPart({ element }: { element: RenderElement }) {
  const p = propsOf(element)
  const parts: ListingHeaderParts = {
    breadcrumbs: bool(p.show_breadcrumbs, true),
    banner: bool(p.show_banner, true),
    heading: bool(p.show_heading, true),
    description: oneOf(p.description, LISTING_PART_DESCRIPTIONS) ?? 'short',
    subcategories: oneOf(p.subcategories, LISTING_PART_SUBCATEGORIES) ?? 'chips',
  }
  return (
    <div data-b={element.id} className="b-listing-part w-full" data-testid="builder-listing-header">
      <ListingPageHeader parts={parts} />
    </div>
  )
}

/**
 * The filters: a panel or a bar on computers, a button that opens them in a drawer on phones and
 * tablets (and on computers too when the design says so). Nothing while a search has no words yet.
 */
function FiltersPart({ element, controller }: { element: RenderElement; controller: ListingController }) {
  const { scope, state, needsTerm, results, update, clear, categoryHref } = controller
  const { t, formatNumber } = useLocale()
  const [open, setOpen] = useState(false)
  const p = propsOf(element)
  const chosen = isObject(p.filters) ? p.filters : {}
  const show = Object.fromEntries(LISTING_PART_FILTERS.map((kind) => [kind, bool(chosen[kind], true)]))
  const layout = oneOf(p.layout, LISTING_PART_FILTER_LAYOUTS) ?? 'sidebar'
  const facets = results.data?.facets ?? null
  const root = { 'data-b': element.id, 'data-testid': 'builder-listing-filters' }
  if (needsTerm || !facets || !Object.values(show).some(Boolean)) return <div {...root} className="b-listing-part w-full" />

  const count = activeFilterCount(state)
  const panel = (row: boolean) => <FilterPanel scope={scope} state={state} facets={facets} onChange={update} onClear={clear} categoryHref={categoryHref} show={show} layout={row ? 'row' : 'column'} />
  return (
    <div {...root} className="b-listing-part w-full">
      {layout !== 'drawer' && (
        <aside aria-label={t('catalog.listing.filters')} className={cn(boxOf(p), 'hidden lg:flex')} data-testid={layout === 'top' ? 'filter-bar' : undefined}>
          <h2 className="text-lg font-extrabold">{t('catalog.listing.filterBy')}</h2>
          {panel(layout === 'top')}
        </aside>
      )}
      <Button variant="outline" className={cn('rounded-sf-button', layout !== 'drawer' && 'lg:hidden')} onClick={() => setOpen(true)}>
        <SlidersHorizontalIcon aria-hidden className="size-4" />
        {t('catalog.listing.filters')}
        {count > 0 && (
          <span aria-hidden className="grid h-5 min-w-5 place-items-center rounded-full bg-sf-accent px-1 text-xs font-bold text-sf-accent-foreground" data-testid="filter-count">
            {formatNumber(count)}
          </span>
        )}
        {count > 0 && <span className="sr-only">{t('catalog.listing.filtersActive')}</span>}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-80 max-w-[90vw] gap-0 p-0">
          <SheetHeader className="border-b">
            <SheetTitle className="font-heading text-lg text-sf-heading">{t('catalog.listing.filters')}</SheetTitle>
            <SheetDescription className="sr-only">{t('catalog.listing.narrowDown')}</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-5">{panel(false)}</div>
          <div className="border-t p-4">
            <Button className="w-full rounded-sf-button" onClick={() => setOpen(false)}>
              {results.data ? t('catalog.listing.showCount', { count: results.data.pagination.total }) : t('catalog.listing.showProducts')}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

/** How many products, the order, the page size, grid or list, and the filters that are set (each can be taken off there). */
function ToolbarPart({ element, controller }: { element: RenderElement; controller: ListingController }) {
  const { state, needsTerm, results, update, clear, setState } = controller
  const p = propsOf(element)
  const data = results.data
  const root = { 'data-b': element.id, 'data-testid': 'builder-listing-toolbar' }
  if (needsTerm) return <div {...root} className="b-listing-part w-full" />
  return (
    <div {...root} className={cn('b-listing-part w-full gap-4', boxOf(p))}>
      <ListingToolbar
        pagination={data?.pagination ?? null}
        sort={state.sort}
        perPage={state.perPage}
        view={state.view}
        onSort={(sort) => update({ sort })}
        onPerPage={(perPage) => update({ perPage })}
        onView={(view) => setState({ ...state, view })}
        showCount={bool(p.show_count, true)}
        showSort={bool(p.show_sort, true)}
        showPerPage={bool(p.show_per_page, true)}
        showView={bool(p.show_view, true)}
      />
      {data?.facets && <ActiveFilters state={state} facets={data.facets} listing={data} onChange={update} onClear={clear} />}
    </div>
  )
}

/** The products with their pages (or "Load more"), and what shows instead: loading, nothing found, a search without words. */
function ProductsPart({ element, controller, design }: { element: RenderElement; controller: ListingController; design: ListingPartsDesign }) {
  const { scope, state, needsTerm, results, clear, setState, hrefFor } = controller
  const { t } = useLocale()
  // A new page of results starts at the top of the results (not when more are added below).
  const top = useRef<HTMLDivElement>(null)
  const shown = useRef(state.page)
  useEffect(() => {
    if (state.page !== shown.current) {
      shown.current = state.page
      if (!design.loadMore) top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }
  }, [state.page, design.loadMore])
  const data = results.data
  return (
    <div
      ref={top}
      data-b={element.id}
      className="b-product-listing b-listing-part w-full scroll-mt-32"
      data-testid="builder-listing-products"
      data-b-card-hover={normalizeCardHover(element.type, (element.props as { card_hover?: unknown } | undefined)?.card_hover)}
    >
      {needsTerm ? (
        <div className="mx-auto flex max-w-xl flex-col gap-4 rounded-sf-card bg-sf-surface p-6 text-center">
          <p>{t('catalog.listing.lookingFor')}</p>
          <HeaderSearch />
        </div>
      ) : (
        <>
          <Results results={results} state={state} scope={scope} onClear={clear} columns={design.columns} />
          {data &&
            (design.loadMore ? (
              <LoadMore pagination={data.pagination} loading={results.isLoadingMore} onMore={() => setState({ ...state, page: state.page + 1 })} />
            ) : (
              <Pagination pagination={data.pagination} hrefFor={hrefFor} />
            ))}
        </>
      )}
    </div>
  )
}
