import { elementMeta } from '@/storefront/builder/registry'
import { isListingPartType, LISTING_PART_FILTERS, type ListingPartType } from '@/storefront/builder/templates/listing-parts'
import type { BuilderContent, Column, Element, InnerRowElement } from '@/storefront/builder/types'
import { elementOfType } from './checkout-fields-edit'
import { collectIds, findNode, newColumn, newId, setNode } from './tree'

/*
 * LP1 (pure): a listing page's one product listing taken apart into its own parts (page header,
 * filters, sort and count bar, products), laid out as it was, so each can be moved, sized,
 * styled, removed and added back.
 */

/**
 * The whole listing `id` replaced by its parts; `id` of the result: the products (null: nothing
 * changed). What the listing leaves out (a header with everything off, no filters, an empty bar)
 * stays out, except `include`. Filters beside the products become a row of two columns; inside a
 * row already, or with the filters on top or behind a button, the parts go one under another.
 */
export function splitProductListing(content: BuilderContent, id: string, include: ListingPartType | null = null): { content: BuilderContent; id: string | null } {
  const info = findNode(content, id)
  if (info?.kind !== 'element' || info.node.type !== 'product_listing' || !info.parentId) return { content, id: null }
  const parent = findNode(content, info.parentId)
  if (parent?.kind !== 'column') return { content, id: null }
  const body = info.node as Element
  const column = parent.node as Column
  const p = body.props as Record<string, unknown>
  const taken = collectIds(content)
  // Who sees the listing and when stays with every part of it.
  const part = (type: ListingPartType, props: Record<string, unknown> | null, style: unknown = {}): Element =>
    ({
      id: newId('e', taken),
      type,
      props: { ...structuredClone(elementMeta(type)!.props), ...props },
      style,
      visibility: body.visibility ?? { desktop: true, tablet: true, mobile: true },
      hidden: body.hidden === true,
      schedule: body.schedule ?? null,
      translations: {},
    }) as unknown as Element

  const description = p.description === 'short' || p.description === 'full' ? p.description : 'none'
  const subcategories = p.subcategories === 'chips' || p.subcategories === 'tiles' ? p.subcategories : 'none'
  const headerOn = p.show_breadcrumbs === true || p.show_banner === true || p.show_heading === true || description !== 'none' || subcategories !== 'none'
  const header = headerOn
    ? part('listing_header', { show_breadcrumbs: p.show_breadcrumbs === true, show_banner: p.show_banner === true, show_heading: p.show_heading === true, description, subcategories })
    : include === 'listing_header'
      ? part('listing_header', null)
      : null

  const chosen = (typeof p.filters === 'object' && p.filters !== null ? p.filters : {}) as Record<string, unknown>
  const layout = p.filter_layout === 'top' || p.filter_layout === 'drawer' ? p.filter_layout : 'sidebar'
  const filtersOn = LISTING_PART_FILTERS.some((key) => chosen[key] === true)
  const filters = filtersOn
    ? part('listing_filters', { filters: Object.fromEntries(LISTING_PART_FILTERS.map((key) => [key, chosen[key] === true])), layout })
    : include === 'listing_filters'
      ? part('listing_filters', { layout })
      : null

  const bar = { show_count: p.show_count !== false, show_sort: p.show_sort !== false, show_per_page: p.show_per_page !== false, show_view: p.show_view !== false }
  const toolbar = Object.values(bar).some(Boolean) ? part('listing_toolbar', bar) : include === 'listing_toolbar' ? part('listing_toolbar', null) : null

  const beside = filters !== null && layout === 'sidebar' && !parent.inner
  // The listing's own look: on the row that takes its place, else on the products.
  const products = part(
    'listing_products',
    { sort_default: p.sort_default, per_page: p.per_page, columns: structuredClone(p.columns), pagination: p.pagination, ...(typeof p.card_hover === 'string' && p.card_hover !== 'none' ? { card_hover: p.card_hover } : {}) },
    beside ? {} : (body.style ?? {}),
  )

  const main = [...(toolbar ? [toolbar] : []), products]
  let rest: Element[]
  if (beside) {
    const row = {
      id: newId('e', taken),
      type: 'inner_row',
      props: {},
      style: body.style ?? {},
      visibility: body.visibility,
      hidden: body.hidden,
      schedule: body.schedule ?? null,
      translations: {},
      // Below computers the filters are a button: the columns stack.
      columns: [newColumn({ base: 25, tablet: 100, mobile: 100 }, taken, [filters]), newColumn({ base: 75, tablet: 100, mobile: 100 }, taken, main)] as InnerRowElement['columns'],
    } as InnerRowElement
    rest = [row as unknown as Element]
  } else {
    rest = [...(filters ? [filters] : []), ...main]
  }
  const parts = [...(header ? [header] : []), ...rest]
  return { content: setNode(content, { ...column, elements: column.elements.flatMap((element) => (element.id === id ? parts : [element])) }), id: products.id }
}

/** The page's one listing as its parts, with the wanted one (added when the listing leaves it out). */
export function openProductListing(content: BuilderContent, item: string | null): { content: BuilderContent; id: string } | null {
  const body = elementOfType(content, 'product_listing')
  const wanted = isListingPartType(item) ? item : null
  const split = body && splitProductListing(content, body.id, wanted)
  if (!split?.id) return null
  return { content: split.content, id: (wanted && elementOfType(split.content, wanted)?.id) || split.id }
}
