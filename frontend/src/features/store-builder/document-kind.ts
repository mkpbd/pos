import { documentContext, elementMeta } from '@/storefront/builder/registry'
import { isCheckoutPartType } from '@/storefront/builder/templates/checkout-parts'
import { isCartPartType } from '@/storefront/builder/templates/cart-parts'
import { isListingPartType, LISTING_PART_TEMPLATES } from '@/storefront/builder/templates/listing-parts'
import { isOrderPartType } from '@/storefront/builder/templates/order-parts'
import { isPagePartType, pagePartTemplate } from '@/storefront/builder/templates/page-parts'
import { isSafeTemplate, SAFE_TEMPLATE_BLOCKED, TEMPLATE_CORE_ELEMENT, templateKeyOf, type StoreTemplateKey } from '@/storefront/builder/templates/types'
import type { DocumentContext } from '@/storefront/builder/types'
import type { DocumentKind, ProductLayoutKey, ProductZoneKey, TargetedZoneKey, ZoneDocumentKey as ZoneKey, ZoneTarget } from './api'
import { ct, ctDynamic } from './builder-text'
import { translatedRecord } from './catalogue'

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
  // B23c: no code, embeds or forms on the cart and checkout.
  if (context === 'template' && isSafeTemplate(template) && SAFE_TEMPLATE_BLOCKED.has(meta.type)) return false
  // CB1, OP1: the checkout's own parts only on the checkout, the order page's only there.
  if (isCheckoutPartType(meta.type)) return template === 'checkout'
  if (isOrderPartType(meta.type)) return template === 'order'
  if (isCartPartType(meta.type)) return template === 'cart'
  // LP1: a listing page's parts only on the pages that list products.
  if (isListingPartType(meta.type)) return template !== null && (LISTING_PART_TEMPLATES as readonly string[]).includes(template)
  // PP1: the blog post page's and the "page not found" page's parts only there.
  if (isPagePartType(meta.type)) return template === pagePartTemplate(meta.type)
  // B14: a store page's main part only in its own templates (the product listing also on normal pages).
  return context !== 'template' || !isCoreElement(meta.type) || (template !== null && TEMPLATE_CORE_ELEMENT[template] === meta.type)
}

/** B14: the main parts of the store page templates (product listing, blog post, order summary, page-not-found message). */
const CORE_TYPES: ReadonlySet<string> = new Set(Object.values(TEMPLATE_CORE_ELEMENT))

export const isCoreElement = (type: string) => CORE_TYPES.has(type)

/** B14: the store page a template document designs (`template:category` → `category`), else null. */
export const documentTemplate = (doc: { kind?: string; key?: string | null }): StoreTemplateKey | null => ((doc.kind ?? 'page') === 'page' ? templateKeyOf(doc.key ?? '') : null)

export type KindInfo = {
  /** "page", "header", "footer", "area" (BN3c: in the admin's language). */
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

/** Where each zone shows (BN3c: `builderChecks.kind.zone.<zone>`, read when used). */
export const ZONE_PLACEMENT: Record<ZoneKey, string> = translatedRecord(ZONE_DOCUMENT_KEYS, (key) => `kind.${key.replace(':', '.')}`)

/** P1b: where a product zone's version for a category or a product shows (`builderChecks.kind.version.<zone>.*`). */
const VERSION_WORDS: Record<ProductZoneKey, 'below_price' | 'after' | 'bottom'> = {
  'zone:product.below_price': 'below_price',
  'zone:product.after': 'after',
  'zone:product.bottom': 'bottom',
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
  if (!parsed) return ct('kind.zone.unknown')
  if (!parsed.target) return ZONE_PLACEMENT[parsed.zone]
  const words = VERSION_WORDS[parsed.zone as ProductZoneKey]
  const name = target && target.id === parsed.target.id ? target.name : null
  const type = parsed.target.type
  if (name === null) return ct(type === 'category' ? 'kind.version.goneCategory' : 'kind.version.goneProduct', { where: ctDynamic(`kind.version.${words}.where`) })
  return type === 'category'
    ? ct('kind.version.categoryWins', { text: ctDynamic(`kind.version.${words}.category`, { name }) })
    : ctDynamic(`kind.version.${words}.product`, { name })
}

/** B14: where a store page design shows (the strip above the canvas; `builderChecks.kind.template.<key>`). */
const templatePlacement = (template: StoreTemplateKey) => ctDynamic(`kind.template.${template}`)

/** B22b: where a product page layout shows (a version names its category or product; `target.name` null = gone). */
function productLayoutPlacement(key: string, target: ZoneTarget | null | undefined): string {
  const parsed = parseProductLayoutKey(key)
  if (!parsed) return ct('kind.layout.all')
  const name = target && target.id === parsed.id ? target.name : null
  if (name === null) return ct(parsed.type === 'category' ? 'kind.layout.goneCategory' : 'kind.layout.goneProduct')
  return ct(parsed.type === 'category' ? 'kind.layout.category' : 'kind.layout.product', { name })
}

export function kindInfo(doc: { kind: DocumentKind; key: string; target?: ZoneTarget | null }): KindInfo {
  switch (doc.kind) {
    case 'header':
      return {
        noun: ct('kind.noun.header'),
        placement: ct('kind.header.placement'),
        empty: ct('kind.header.empty'),
        sample: 'below',
      }
    case 'footer':
      return {
        noun: ct('kind.noun.footer'),
        placement: ct('kind.footer.placement'),
        empty: ct('kind.footer.empty'),
        sample: 'above',
      }
    case 'zone': {
      const zone = parseZoneKey(doc.key)?.zone
      return {
        noun: ct('kind.noun.area'),
        placement: zonePlacement(doc.key, doc.target),
        empty: ct('kind.zone.empty'),
        sample: zone ? ZONE_SAMPLE[zone] : 'above',
      }
    }
    case 'global':
      return {
        noun: ct('kind.noun.global'),
        placement: ct('kind.global.placement'),
        empty: ct('kind.global.empty'),
        sample: 'none',
      }
    case 'popup':
      return {
        noun: ct('kind.noun.popup'),
        placement: ct('kind.popup.placement'),
        empty: ct('kind.popup.empty'),
        sample: 'behind',
      }
    case 'product_layout':
      return { noun: ct('kind.noun.productPage'), placement: productLayoutPlacement(doc.key, doc.target), empty: ct('kind.productLayout.empty'), sample: 'none' }
    case 'app':
      return { noun: ct('kind.noun.page'), placement: ct('kind.app.placement'), empty: ct('kind.app.empty'), sample: 'none' }
    case 'page': {
      const template = documentTemplate(doc)
      if (template) return { noun: ct('kind.noun.storePage'), placement: templatePlacement(template), empty: ct('kind.template.empty'), sample: 'none' }
      return { noun: ct('kind.noun.page'), placement: null, empty: ct('kind.page.empty'), sample: 'none' }
    }
    default:
      return { noun: ct('kind.noun.page'), placement: null, empty: ct('kind.page.empty'), sample: 'none' }
  }
}
