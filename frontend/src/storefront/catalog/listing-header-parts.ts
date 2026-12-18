import type { Translate } from '../i18n/translate'
import type { Breadcrumb, StoreCategory } from '../types'
import type { ListingScope } from './listing-params'

/*
 * Which parts the header of a listing page draws (see listing-header.tsx). The standard page shows
 * every part; the store builder's product listing (CAT1) chooses them one by one.
 */

/** `short`: the first lines with "Read more"; `full`: all of it. */
export type ListingDescriptionStyle = 'none' | 'short' | 'full'
/** `chips`: small round links; `tiles`: a picture, the name and the number of products. */
export type ListingSubcategoryStyle = 'none' | 'chips' | 'tiles'

export type ListingHeaderParts = {
  breadcrumbs: boolean
  banner: boolean
  heading: boolean
  description: ListingDescriptionStyle
  subcategories: ListingSubcategoryStyle
}

export const STANDARD_LISTING_HEADER: ListingHeaderParts = { breadcrumbs: true, banner: true, heading: true, description: 'short', subcategories: 'chips' }

/** Whether any part is switched on. */
export function hasListingHeader(parts: ListingHeaderParts): boolean {
  return parts.breadcrumbs || parts.banner || parts.heading || parts.description !== 'none' || parts.subcategories !== 'none'
}

/** The trail of a listing page: the category's own (its parents), else Home and the page. */
export function listingBreadcrumbs(scope: ListingScope, heading: string, category: StoreCategory | null | undefined, t: Translate): Breadcrumb[] {
  if (scope.kind === 'category' && category) return category.breadcrumbs
  return [
    { name: t('catalog.listing.home'), url: '/' },
    { name: scope.kind === 'search' ? t('catalog.listing.search') : scope.kind === 'brand' ? heading : t('catalog.listing.shop'), url: null },
  ]
}
