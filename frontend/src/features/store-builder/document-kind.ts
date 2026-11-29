import { documentContext, elementMeta } from '@/storefront/builder/registry'
import { TEMPLATE_CORE_ELEMENT, templateKeyOf, type StoreTemplateKey } from '@/storefront/builder/templates/types'
import type { DocumentContext } from '@/storefront/builder/types'
import type { DocumentKind, ProductLayoutKey, ProductZoneKey, TargetedZoneKey, ZoneDocumentKey as ZoneKey, ZoneTarget } from './api'

/*
 * What kind of document the editor has open (B4) and what that means for people: which elements
 * it may hold (`allowed_in` of the element registry), the words the editor uses for it ("page",
 * "header", …) and where it shows on the store.
 * P1b: three product page zones, each with versions for one category or one product
 * (`zone:<zone>@category:<uuid>`); on a product page the most specific published version shows.
 */

/** The registry's `allowed_in` contexts. */
export type ElementContext = DocumentContext

export const LISTING_ZONE_KEYS = ['zone:listing.top', 'zone:listing.bottom'] as const satisfies readonly ZoneKey[]

/** P1b: in the order they sit on the product page. */
export const PRODUCT_ZONE_KEYS = ['zone:product.below_price', 'zone:product.after', 'zone:product.bottom'] as const satisfies readonly ProductZoneKey[]

export const ZONE_DOCUMENT_KEYS: readonly ZoneKey[] = [...LISTING_ZONE_KEYS, ...PRODUCT_ZONE_KEYS]

export const isProductZone = (key: string): key is ProductZoneKey => (PRODUCT_ZONE_KEYS as readonly string[]).includes(key)

const TARGETED = /^(zone:product\.(?:below_price|after|bottom))@(category|product):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

/** A zone document's zone and, for a version, what it is for; null for other keys. */
export function parseZoneKey(key: string): { zone: ZoneKey; target: { type: ZoneTarget['type']; id: string } | null } | null {
  if ((ZONE_DOCUMENT_KEYS as readonly string[]).includes(key)) return { zone: key as ZoneKey, target: null }
  const match = TARGETED.exec(key)
  if (!match) return null
  return { zone: match[1] as ProductZoneKey, target: { type: match[2] as ZoneTarget['type'], id: match[3]! } }
}

/** The key of a product zone's version for a category or a product (ids are lower case on the server). */
export function targetedZoneKey(zone: ProductZoneKey, type: ZoneTarget['type'], id: string): TargetedZoneKey {
  return `${zone}@${type}:${id.toLowerCase()}`
}

/** B22b: the product page layout for all products (versions: `product_layout@category:<uuid>` / `@product:<uuid>`). */
export const PRODUCT_LAYOUT_KEY = 'product_layout'

const LAYOUT_TARGETED = /^product_layout@(category|product):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

/** B22b: a product layout key's target (null: the layout for all products); undefined for other keys. */
export function parseProductLayoutKey(key: string): { type: ZoneTarget['type']; id: string } | null | undefined {
  if (key === PRODUCT_LAYOUT_KEY) return null
  const match = LAYOUT_TARGETED.exec(key)
  return match ? { type: match[1] as ZoneTarget['type'], id: match[2]! } : undefined
}

/** B22b: the key of a product layout for a category or a product (ids are lower case on the server). */
export function productLayoutKey(target: { type: ZoneTarget['type']; id: string } | null): ProductLayoutKey {
  return target ? `${PRODUCT_LAYOUT_KEY}@${target.type}:${target.id.toLowerCase()}` : PRODUCT_LAYOUT_KEY
}

/** B22b: the store address of the draft preview on another product (the server's preview URL with the product's path). */
export function productPreviewUrl(url: string | null, slug: string | null | undefined): string | null {
  if (!url || !slug) return url
  try {
    const next = new URL(url)
    next.pathname = `/product/${encodeURIComponent(slug)}`
    return next.toString()
  } catch {
    return url
  }
}

/** The element context of a document: CMS pages (`cms:<uuid>`) have their own (FAQ list, contact form). */
export function elementContext(doc: { kind: DocumentKind; key: string; context?: 'page' | 'header' | 'footer' | null }): ElementContext {
  // B9: a global section holds what its context allows (page: pages, CMS pages and shop areas alike).
  if (doc.kind === 'global') return doc.context ?? 'page'
  if (doc.kind === 'header' || doc.kind === 'footer' || doc.kind === 'zone' || doc.kind === 'popup') return doc.kind
  // B22b: a product page layout holds the product's own blocks and everything a zone may.
  if (doc.kind === 'product_layout') return 'product'
  return documentContext(doc.key)
}

/**
 * Whether an element type may be added to a document of this context: the server's `allowed_in`,
 * else the storefront registry's; unknown types go on pages only.
 */
export function allowedIn(meta: { type: string; allowed_in?: readonly string[] }, context: ElementContext, template: StoreTemplateKey | null = null): boolean {
  if (!(meta.allowed_in ?? elementMeta(meta.type)?.allowed_in ?? ['page', 'cms', 'zone']).includes(context)) return false
  // B14: a store page's main part only in its own templates (the product listing also on normal pages).
  return context !== 'template' || !isCoreElement(meta.type) || (template !== null && TEMPLATE_CORE_ELEMENT[template] === meta.type)
}

/** B14: the main parts of the store page templates (product listing, blog post, order summary, page-not-found message). */
const CORE_TYPES: ReadonlySet<string> = new Set(Object.values(TEMPLATE_CORE_ELEMENT))

export const isCoreElement = (type: string) => CORE_TYPES.has(type)

/** B14: the store page a template document designs (`template:category` → `category`), else null. */
export const documentTemplate = (doc: { kind?: string; key?: string | null }): StoreTemplateKey | null => ((doc.kind ?? 'page') === 'page' ? templateKeyOf(doc.key ?? '') : null)

export type KindInfo = {
  /** "page", "header", "footer", "area". */
  noun: string
  /** Where it shows, for the strip above the canvas (null: a normal page, no strip). */
  placement: string | null
  /** The canvas text while it is empty. */
  empty: string
  /** Where the faded sample page sits on the canvas, around the document (B8b: a popup sits over it; P1b: product zones sit between parts of the product page). */
  sample: 'none' | 'below' | 'above' | 'around' | 'behind'
}

/** The editor's (English) names of the areas; new documents are created with them. */
export const ZONE_TITLES: Record<ZoneKey, string> = {
  'zone:listing.top': 'Listing top',
  'zone:listing.bottom': 'Listing bottom',
  'zone:product.below_price': 'Under the price',
  'zone:product.after': 'Product page',
  'zone:product.bottom': 'Product page bottom',
}

export const ZONE_PLACEMENT: Record<ZoneKey, string> = {
  'zone:listing.top': 'Above the product grid on shop, category, brand and search pages.',
  'zone:listing.bottom': 'Below the product grid on shop, category, brand and search pages.',
  'zone:product.below_price': 'Under the price on every product page, above Add to cart.',
  'zone:product.after': 'Below the product details on every product page.',
  'zone:product.bottom': 'At the very bottom of every product page, after related products.',
}

/** P1b: where a product zone's version for a category or a product shows. */
const VERSION_PLACEMENT: Record<ProductZoneKey, { where: string; category: (name: string) => string; product: (name: string) => string }> = {
  'zone:product.below_price': {
    where: 'Under the price',
    category: (name) => `Under the price on product pages in “${name}” and its subcategories.`,
    product: (name) => `Under the price on the “${name}” product page only.`,
  },
  'zone:product.after': {
    where: 'Below the product details',
    category: (name) => `Below the product details on product pages in “${name}” and its subcategories.`,
    product: (name) => `Below the product details on the “${name}” product page only.`,
  },
  'zone:product.bottom': {
    where: 'At the bottom of the product page',
    category: (name) => `At the bottom of product pages in “${name}” and its subcategories.`,
    product: (name) => `At the bottom of the “${name}” product page only.`,
  },
}

const ZONE_SAMPLE: Record<ZoneKey, KindInfo['sample']> = {
  'zone:listing.top': 'below',
  'zone:listing.bottom': 'above',
  'zone:product.below_price': 'around',
  'zone:product.after': 'around',
  'zone:product.bottom': 'above',
}

/** Where a zone document shows; a version names its category or product (`target.name`, null when it is gone). */
function zonePlacement(key: string, target: ZoneTarget | null | undefined): string {
  const parsed = parseZoneKey(key)
  if (!parsed) return 'Shown on your shop pages.'
  if (!parsed.target) return ZONE_PLACEMENT[parsed.zone]
  const words = VERSION_PLACEMENT[parsed.zone as ProductZoneKey]
  const name = target && target.id === parsed.target.id ? target.name : null
  const type = parsed.target.type
  if (name === null) return `${words.where} — for a ${type} that no longer exists, so shoppers don’t see this version.`
  return type === 'category' ? `${words.category(name)} A product’s own version wins over this one.` : words.product(name)
}

/** B14: where a store page design shows (the strip above the canvas). */
const TEMPLATE_PLACEMENT: Record<StoreTemplateKey, string> = {
  shop: 'Your design for the shop page (/shop), with all your products. Once published, shoppers see it instead of the standard shop page.',
  category: 'Your design for every category page. Once published, shoppers see it instead of the standard category page; the canvas shows it with the category chosen under “Preview with”.',
  brand: 'Your design for every brand page. Once published, shoppers see it instead of the standard brand page; the canvas shows it with the brand chosen under “Preview with”.',
  search: 'Your design for the search results page. Once published, shoppers see it instead of the standard one; the canvas shows it with the words chosen under “Preview with”.',
  blog_post: 'Your design for every blog post. Once published, readers see it instead of the standard post page; the canvas shows the post chosen under “Preview with”.',
  order: 'Your design for the order page shoppers see after ordering and when they check their order. Each shopper sees only their own order; the canvas shows the order chosen under “Preview with”, with personal details hidden.',
  not_found: 'Your design for the page shoppers see when an address doesn’t exist. Once published, it replaces the standard “Page not found” page.',
}

const TEMPLATE_EMPTY = 'This store page is empty. Add its main part from the Add panel, then anything else around it — banners, text, trust badges.'

const PRODUCT_LAYOUT_EMPTY = 'This product page is empty. Add the product’s blocks from the Product group of the Add panel — photos, name, price, Buy — and anything else around them.'

/** B22b: where a product page layout shows (a version names its category or product; `target.name` null = gone). */
function productLayoutPlacement(key: string, target: ZoneTarget | null | undefined): string {
  const parsed = parseProductLayoutKey(key)
  const after = 'Once published, shoppers see it instead of the standard product page. The canvas shows it with the product chosen under “Preview with”.'
  if (!parsed) return `Your design for every product page. ${after}`
  const name = target && target.id === parsed.id ? target.name : null
  if (name === null) return `Your product page design for a ${parsed.type} that no longer exists, so shoppers don’t see it.`
  return parsed.type === 'category'
    ? `Your design for product pages in “${name}” and its subcategories. A product’s own design wins over this one. ${after}`
    : `Your design for the “${name}” product page only. ${after}`
}

export function kindInfo(doc: { kind: DocumentKind; key: string; target?: ZoneTarget | null }): KindInfo {
  switch (doc.kind) {
    case 'header':
      return {
        noun: 'header',
        placement: 'Shown at the top of every page. Phones show its phone layout — see the Phone preview.',
        empty: 'Your header is empty. Drag the logo, a menu or the cart from the Add panel onto this area.',
        sample: 'below',
      }
    case 'footer':
      return {
        noun: 'footer',
        placement: 'Shown at the bottom of every page, on all screen sizes.',
        empty: 'Your footer is empty. Drag a menu, contact details or social icons from the Add panel onto this area.',
        sample: 'above',
      }
    case 'zone': {
      const zone = parseZoneKey(doc.key)?.zone
      return {
        noun: 'area',
        placement: zonePlacement(doc.key, doc.target),
        empty: 'This area is empty. Drag an element from the Add panel onto it — for example a banner or a call to action.',
        sample: zone ? ZONE_SAMPLE[zone] : 'above',
      }
    }
    case 'global':
      return {
        noun: 'global section',
        placement: 'A global section shows the same on every page that uses it. Publish it to update all of them at once.',
        empty: 'This global section is empty. Drag an element from the Add panel onto it.',
        sample: 'none',
      }
    case 'popup':
      return {
        noun: 'popup',
        placement: 'Shown on your shop as set in Popup settings, once it is published and switched on. Never on the cart, checkout, account or order pages.',
        empty: 'This popup is empty. Drag a heading, a text, a button or a form from the Add panel into it.',
        sample: 'behind',
      }
    case 'product_layout':
      return { noun: 'product page', placement: productLayoutPlacement(doc.key, doc.target), empty: PRODUCT_LAYOUT_EMPTY, sample: 'none' }
    case 'page': {
      const template = documentTemplate(doc)
      if (template) return { noun: 'store page', placement: TEMPLATE_PLACEMENT[template], empty: TEMPLATE_EMPTY, sample: 'none' }
      return { noun: 'page', placement: null, empty: 'This page is empty. Drag an element from the Add panel onto this area, or click one to add it.', sample: 'none' }
    }
    default:
      return { noun: 'page', placement: null, empty: 'This page is empty. Drag an element from the Add panel onto this area, or click one to add it.', sample: 'none' }
  }
}
