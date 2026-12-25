import type { CheckoutPartBox } from './checkout-parts'

/*
 * LP1: a listing page's own parts — each block of the store's product listing as an element of
 * its own (only in the shop, category, brand and search templates), instead of the whole of it in
 * one piece (`product_listing`), so a design can move, style and leave out each of them. One
 * place for their shapes; the server (ElementRegistry::LISTING) defines the same.
 */

export const LISTING_PART_TYPES = ['listing_header', 'listing_filters', 'listing_toolbar', 'listing_products'] as const
export type ListingPartType = (typeof LISTING_PART_TYPES)[number]

/** The products themselves (with their loading, empty and "nothing found" states and the pages): a listing made of parts needs them. */
export const LISTING_REQUIRED_PARTS = ['listing_products'] as const satisfies readonly ListingPartType[]

/** The store pages that list products: their templates share these parts. */
export const LISTING_PART_TEMPLATES = ['shop', 'category', 'brand', 'search'] as const

export function isListingPartType(type: unknown): type is ListingPartType {
  return (LISTING_PART_TYPES as readonly unknown[]).includes(type)
}

export const LISTING_PART_FILTERS = ['price', 'brand', 'category', 'attributes', 'availability', 'on_sale'] as const
export type ListingPartFilter = (typeof LISTING_PART_FILTERS)[number]

/** `sidebar`: a panel on computers; `top`: a bar there; `drawer`: a button on every screen. Phones and tablets always get the button. */
export const LISTING_PART_FILTER_LAYOUTS = ['sidebar', 'top', 'drawer'] as const
export const LISTING_PART_BOXES = ['filled', 'outlined', 'plain', 'none'] as const satisfies readonly CheckoutPartBox[]
export const LISTING_PART_SORTS = ['featured', 'popularity', 'latest', 'price_asc', 'price_desc', 'name', 'rating'] as const
export const LISTING_PART_PER_PAGE = [12, 24, 36, 48] as const
export const LISTING_PART_PAGINATIONS = ['pages', 'load_more'] as const
export const LISTING_PART_DESCRIPTIONS = ['none', 'short', 'full'] as const
export const LISTING_PART_SUBCATEGORIES = ['none', 'chips', 'tiles'] as const
/** Products in a row, the choices on each device. */
export const LISTING_PART_COLUMNS = { desktop: [3, 4, 5], tablet: [2, 3, 4], mobile: [1, 2] } as const

export type ListingHeaderProps = {
  show_breadcrumbs: boolean
  show_banner: boolean
  show_heading: boolean
  description: (typeof LISTING_PART_DESCRIPTIONS)[number]
  subcategories: (typeof LISTING_PART_SUBCATEGORIES)[number]
}
export type ListingFiltersProps = { filters: Record<ListingPartFilter, boolean>; layout: (typeof LISTING_PART_FILTER_LAYOUTS)[number]; box: CheckoutPartBox }
export type ListingToolbarProps = { show_count: boolean; show_sort: boolean; show_per_page: boolean; show_view: boolean; box: CheckoutPartBox }
export type ListingProductsProps = {
  sort_default: (typeof LISTING_PART_SORTS)[number]
  per_page: (typeof LISTING_PART_PER_PAGE)[number]
  columns: { desktop: number; tablet: number; mobile: number }
  pagination: (typeof LISTING_PART_PAGINATIONS)[number]
}

/** Each part as a new design has it (the server's defaults). */
export const LISTING_PART_DEFAULTS: Record<ListingPartType, Record<string, unknown>> = {
  listing_header: { show_breadcrumbs: true, show_banner: true, show_heading: true, description: 'short', subcategories: 'chips' },
  listing_filters: { filters: { price: true, brand: true, category: true, attributes: true, availability: true, on_sale: true }, layout: 'sidebar', box: 'filled' },
  listing_toolbar: { show_count: true, show_sort: true, show_per_page: true, show_view: true, box: 'filled' },
  listing_products: { sort_default: 'featured', per_page: 24, columns: { desktop: 3, tablet: 3, mobile: 2 }, pagination: 'pages' },
}

/** The switches of each part (true / false props). */
export const LISTING_PART_FLAGS: Record<ListingPartType, readonly string[]> = {
  listing_header: ['show_breadcrumbs', 'show_banner', 'show_heading'],
  listing_filters: [],
  listing_toolbar: ['show_count', 'show_sort', 'show_per_page', 'show_view'],
  listing_products: [],
}

type Node = { type?: unknown; hidden?: unknown; props?: unknown; columns?: readonly { elements?: readonly Node[] }[] }

function findElement(elements: readonly Node[] | undefined, type: string): Node | null {
  for (const element of elements ?? []) {
    if (element.type === type) return element
    if (element.type === 'inner_row') {
      for (const column of element.columns ?? []) {
        const found = findElement(column.elements, type)
        if (found) return found
      }
    }
  }
  return null
}

/**
 * The props of the page's products part (the first one, in page order; global sections are not
 * looked into) — what the other parts go by: the order and page size the listing starts with and
 * how it pages. Null without the part.
 */
export function listingProductsProps(sections: readonly { type?: unknown; columns?: readonly { elements?: readonly Node[] }[] }[] | null | undefined): Record<string, unknown> | null {
  for (const section of sections ?? []) {
    if (section.type === 'global_section') continue
    for (const column of section.columns ?? []) {
      const found = findElement(column.elements, 'listing_products')
      if (found) return typeof found.props === 'object' && found.props !== null ? (found.props as Record<string, unknown>) : {}
    }
  }
  return null
}
