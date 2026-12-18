import { normalizeListing } from '../../catalog/api'
import type { BlogPostDetail, Cart, CartLine, CheckoutPreview, OrderView, ProductListing, StoreBrand, StoreCategory } from '../../types'
import type { ProductListingData, StorePageContext, StorePageSample } from './types'
import { isStoreTemplateKey } from './types'

/*
 * B14: reading what the editor sends the canvas (`page-context`) and the server's product listing
 * data. The canvas shares the admin's origin, so the shapes are checked before anything is drawn.
 */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The sample's listing as the storefront's listing shape: a normalized ProductListing or the raw /store/products answer; null otherwise. */
export function readSampleListing(value: unknown): ProductListing | null {
  if (!isObject(value)) return null
  if (Array.isArray(value.products) && isObject(value.pagination)) return value as unknown as ProductListing
  if (Array.isArray(value.data)) {
    try {
      return normalizeListing({ ...value, meta: isObject(value.meta) ? value.meta : {} } as unknown as Parameters<typeof normalizeListing>[0])
    } catch {
      return null
    }
  }
  return null
}

export function readSamplePost(value: unknown): BlogPostDetail | null {
  if (!isObject(value) || typeof value.slug !== 'string' || typeof value.title !== 'string' || typeof value.body_html !== 'string') return null
  return { related: [], prev: null, next: null, ...value } as unknown as BlogPostDetail
}

export function readSampleOrder(value: unknown): OrderView | null {
  if (!isObject(value) || typeof value.number !== 'string' || typeof value.total !== 'string' || !Array.isArray(value.lines) || !isObject(value.contact)) return null
  return { history: [], promotions: [], ...value } as unknown as OrderView
}

/** CAT1: the sample category (GET /store/categories/{slug} answer) the listing's header draws; null otherwise. */
export function readSampleCategory(value: unknown): StoreCategory | null {
  if (!isObject(value) || typeof value.slug !== 'string' || typeof value.name !== 'string') return null
  return {
    ...value,
    description_html: typeof value.description_html === 'string' ? value.description_html : null,
    image: isObject(value.image) ? value.image : null,
    banner: isObject(value.banner) ? value.banner : null,
    breadcrumbs: Array.isArray(value.breadcrumbs) ? value.breadcrumbs.filter((crumb) => isObject(crumb) && typeof crumb.name === 'string') : [],
    children: Array.isArray(value.children) ? value.children.filter((child) => isObject(child) && typeof child.slug === 'string' && typeof child.name === 'string') : [],
  } as unknown as StoreCategory
}

/** CAT1: the sample brand (GET /store/brands/{slug} answer); null otherwise. */
export function readSampleBrand(value: unknown): StoreBrand | null {
  if (!isObject(value) || typeof value.slug !== 'string' || typeof value.name !== 'string') return null
  return { ...value, description: typeof value.description === 'string' ? value.description : null, logo: isObject(value.logo) ? value.logo : null } as unknown as StoreBrand
}

/** A `page-context` message's context, or null when it is not one. */
export function readPageContext(value: unknown): StorePageContext | null {
  if (!isObject(value) || !isObject(value.store) || typeof value.store.name !== 'string') return null
  if (value.template !== null && value.template !== undefined && !isStoreTemplateKey(value.template)) return null
  return { ...value, template: value.template ?? null } as unknown as StorePageContext
}

export function readSample(value: unknown): StorePageSample | null {
  if (!isObject(value)) return null
  return { listing: readSampleListing(value.listing), post: readSamplePost(value.post), order: readSampleOrder(value.order), category: readSampleCategory(value.category), brand: readSampleBrand(value.brand) }
}

/** `data[id]` of a product listing with chosen categories / brands: the slugs, or null. */
export function readListingData(value: unknown): ProductListingData | null {
  if (!isObject(value)) return null
  const slugs = (list: unknown) => (Array.isArray(list) ? list.filter((slug): slug is string => typeof slug === 'string' && slug.trim() !== '').slice(0, 20) : [])
  return { category_slugs: slugs(value.category_slugs), brand_slugs: slugs(value.brand_slugs) }
}

/*
 * B23c: the editor canvas's cart and checkout — made up here (the canvas fetches nothing and the
 * staff member's own cart is not the shoppers'). Amounts are fixed decimal strings, as the server
 * would send them.
 */

export type SampleNames = { items: readonly [string, string, string]; insideDhaka: string; outsideDhaka: string; cod: string; bankTransfer: string }

const SAMPLE_LINES: readonly { slug: string; price: string; quantity: string; total: string }[] = [
  { slug: 'cotton-panjabi', price: '1250.00', quantity: '1', total: '1250.00' },
  { slug: 'leather-sandals', price: '890.00', quantity: '1', total: '890.00' },
  { slug: 'attar-gift-box', price: '450.00', quantity: '2', total: '900.00' },
]

/** A cart with three lines (four items) in the store's currency. */
export function sampleCart(names: SampleNames, currency: string | null): Cart {
  const items: CartLine[] = SAMPLE_LINES.map((line, i) => ({
    id: `sample-${i + 1}`,
    variant_id: `sample-variant-${i + 1}`,
    product: { slug: line.slug, name: names.items[i] ?? line.slug, url: '#', image: null },
    variant_name: null,
    option_values: {},
    sku: `SAMPLE-${i + 1}`,
    quantity: line.quantity,
    unit_price: line.price,
    compare_at_price: null,
    line_total: line.total,
    purchasable: true,
    in_stock: true,
    max_quantity: null,
    exceeds_stock: false,
    allow_decimal: false,
    discount_amount: '0.00',
    promotion: null,
  }))
  return {
    id: null,
    items,
    item_count: '4',
    subtotal: '3040.00',
    discount_total: '0.00',
    tax_total: '0.00',
    total: '3040.00',
    prices_include_tax: true,
    currency,
    issues: [],
    promotions: [],
    free_shipping: null,
    coupon: null,
  }
}

/** The checkout summary of that cart with delivery inside Dhaka and cash on delivery chosen. */
export function sampleCheckoutPreview(names: SampleNames, currency: string | null): CheckoutPreview {
  const cart = sampleCart(names, currency)
  const method = { description: null, free_over: null, cod_allowed: true, cod_fee: '0.00' }
  return {
    lines: cart.items,
    subtotal: cart.subtotal,
    discount_total: '0.00',
    shipping_discount: '0.00',
    promotions: [],
    coupon_code: null,
    tax_total: '0.00',
    shipping_total: '60.00',
    cod_fee: '0.00',
    total: '3100.00',
    currency,
    prices_include_tax: true,
    shipping_methods: [
      { id: 'sample-inside', name: names.insideDhaka, fee: '60.00', eta_min_days: 1, eta_max_days: 2, ...method },
      { id: 'sample-outside', name: names.outsideDhaka, fee: '120.00', eta_min_days: 3, eta_max_days: 5, ...method },
    ],
    shipping_method_id: 'sample-inside',
    payment_method: 'cod',
    issues: [],
  }
}
