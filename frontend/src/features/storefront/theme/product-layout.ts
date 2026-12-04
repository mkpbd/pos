import { z } from 'zod'
import type { ThemeDocument } from '@/features/storefront/api'
import type { AdminMessageKey } from '@/i18n/types'
import { translate } from '@/i18n/use-i18n'

/*
 * P1b: how every product page is arranged — the theme's `layout.product`, saved with the theme
 * draft and published like the other layout keys. Shared by the Theme page and the store builder's
 * Site styles panel (value in, value out). The first option of each list is today's look.
 */

export const PRODUCT_LAYOUT_OPTIONS = {
  gallery: ['left', 'right'],
  thumbnails: ['bottom', 'side'],
  details: ['tabs', 'accordion', 'stacked'],
} as const

export type ProductGallerySide = (typeof PRODUCT_LAYOUT_OPTIONS.gallery)[number]
export type ProductThumbnails = (typeof PRODUCT_LAYOUT_OPTIONS.thumbnails)[number]
export type ProductDetailsStyle = (typeof PRODUCT_LAYOUT_OPTIONS.details)[number]

export type ProductLayout = {
  /** The photos' side on wide screens (phones show the photos first). */
  gallery: ProductGallerySide
  /** The small photos: under the main photo, or a column beside it on wide screens. */
  thumbnails: ProductThumbnails
  /** The name, price and buy box stay in view while the photos scroll (wide screens). */
  sticky_summary: boolean
  /** Description, specifications and reviews: tabs, fold-out sections, or one after another. */
  details: ProductDetailsStyle
}

export const PRODUCT_LAYOUT_KEYS = ['gallery', 'thumbnails', 'sticky_summary', 'details'] as const satisfies readonly (keyof ProductLayout)[]

/** Today's product page; the API fills the same values in. */
export const DEFAULT_PRODUCT_LAYOUT: ProductLayout = { gallery: 'left', thumbnails: 'bottom', sticky_summary: false, details: 'tabs' }

/** The theme form's rules (the API checks the same values). */
export const productLayoutSchema = z.object({
  gallery: z.enum(PRODUCT_LAYOUT_OPTIONS.gallery),
  thumbnails: z.enum(PRODUCT_LAYOUT_OPTIONS.thumbnails),
  sticky_summary: z.boolean(),
  details: z.enum(PRODUCT_LAYOUT_OPTIONS.details),
})

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback
}

/** Every key filled in; missing or unknown values are today's look. */
export function normalizeProductLayout(value: unknown): ProductLayout {
  const v = value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    gallery: oneOf(v.gallery, PRODUCT_LAYOUT_OPTIONS.gallery, DEFAULT_PRODUCT_LAYOUT.gallery),
    thumbnails: oneOf(v.thumbnails, PRODUCT_LAYOUT_OPTIONS.thumbnails, DEFAULT_PRODUCT_LAYOUT.thumbnails),
    sticky_summary: typeof v.sticky_summary === 'boolean' ? v.sticky_summary : DEFAULT_PRODUCT_LAYOUT.sticky_summary,
    details: oneOf(v.details, PRODUCT_LAYOUT_OPTIONS.details, DEFAULT_PRODUCT_LAYOUT.details),
  }
}

export function isDefaultProductLayout(value: ProductLayout): boolean {
  return PRODUCT_LAYOUT_KEYS.every((key) => value[key] === DEFAULT_PRODUCT_LAYOUT[key])
}

type LayoutWithProduct = ThemeDocument['layout'] & { product?: unknown }

/** Whether the theme document has `layout.product` (every theme does once the API knows the key). */
export function hasProductLayout(settings: ThemeDocument | null | undefined): boolean {
  return (settings?.layout as LayoutWithProduct | undefined)?.product !== undefined
}

/** The theme's product layout with every key filled in. */
export function productLayoutOf(settings: ThemeDocument | null | undefined): ProductLayout {
  return normalizeProductLayout((settings?.layout as LayoutWithProduct | undefined)?.product)
}

/** The theme document with another product layout; every other layout key is kept. */
export function withProductLayout(settings: ThemeDocument, product: ProductLayout): ThemeDocument {
  return { ...settings, layout: { ...settings.layout, product } as ThemeDocument['layout'] }
}

/** The owner's words for each choice (message keys, BN3b). */
export const PRODUCT_LAYOUT_LABELS = {
  gallery: { left: 'storeTheme.product.gallery.left', right: 'storeTheme.product.gallery.right' },
  thumbnails: { bottom: 'storeTheme.product.thumbnails.bottom', side: 'storeTheme.product.thumbnails.side' },
  details: { tabs: 'storeTheme.product.details.tabs', accordion: 'storeTheme.product.details.accordion', stacked: 'storeTheme.product.details.stacked' },
} as const satisfies { [K in keyof typeof PRODUCT_LAYOUT_OPTIONS]: Record<(typeof PRODUCT_LAYOUT_OPTIONS)[K][number], AdminMessageKey> }

/** One sentence describing a layout, e.g. for the preview's text alternative (in the admin's language). */
export function describeProductLayout(value: ProductLayout): string {
  const parts = [
    translate(value.gallery === 'left' ? 'storeTheme.product.describe.left' : 'storeTheme.product.describe.right'),
    translate(value.thumbnails === 'bottom' ? 'storeTheme.product.describe.bottom' : 'storeTheme.product.describe.side'),
    translate(value.sticky_summary ? 'storeTheme.product.describe.sticky' : 'storeTheme.product.describe.scroll'),
    translate(value.details === 'tabs' ? 'storeTheme.product.describe.tabs' : value.details === 'accordion' ? 'storeTheme.product.describe.accordion' : 'storeTheme.product.describe.stacked'),
  ]
  return translate('storeTheme.product.describe', { parts: parts.join(', ') })
}
