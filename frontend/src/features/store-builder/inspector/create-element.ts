/*
 * New elements for the editor (B2 contract §4). Plain elements get the registry defaults with
 * fresh ids; wrapped homepage sections whose defaults aren't valid yet (they need banners, tabs,
 * text, …) open a setup dialog first.
 */

import { appDesigns as bnAppDesigns } from '@/i18n/bn/app-designs'
import { appDesigns as enAppDesigns } from '@/i18n/en/app-designs'
import { elementMeta, isWrappedSectionType, type ElementMeta } from '@/storefront/builder/registry'
import type { Column, DocumentContext, Element, InnerRowElement, WrappedElement } from '@/storefront/builder/types'
import { b19StartingProps } from './b19-model'
import { requestSetup } from './setup-store'
import type { BuilderNode, ElementsMetadata } from './types'
import { B4_TYPES, B6_TYPES, B8A_TYPES, P2A_TYPES, validateNode } from './validate'

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** `<prefix>_<6 random [a-z0-9]>`, not in `taken` (and added to it). */
export function newId(prefix: string, taken: Set<string>): string {
  for (;;) {
    let id = `${prefix}_`
    for (let i = 0; i < 6; i++) id += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)]
    if (!taken.has(id)) {
      taken.add(id)
      return id
    }
  }
}

/** Starting texts of a new element (friendlier than the stored defaults). */
export const STARTING_PROPS: Record<string, Record<string, unknown>> = {
  heading: { text: 'Your heading' },
  text: { html: '<p>Write something.</p>' },
  button: { label: 'Shop now', link: { url: '/shop' } },
}

/**
 * B24a: Bangla starting texts for an element added while editing Bangla. They go into
 * `translations.bn` (stored field keys); the base texts stay the English ones above, which the
 * server's base-language rules require (a heading's text, a button's label may not be empty).
 */
export const BANGLA_STARTING_TEXTS: Record<string, Record<string, string>> = {
  heading: { text: 'আপনার শিরোনাম' },
  text: { html: '<p>এখানে কিছু লিখুন।</p>' },
  button: { label: 'এখনই কিনুন' },
  cta: { title: 'আজই অর্ডার করুন', 'primary.label': 'এখনই কিনুন' },
  discount: { button_label: 'এখনই কিনুন' },
  promo_card: { button_label: 'এখনই কিনুন' },
  category_card: { button_label: 'এখনই কিনুন' },
  newsletter_form: { title: 'আমাদের নিউজলেটারে যোগ দিন', button_label: 'সাবস্ক্রাইব করুন' },
  search_box: { placeholder: 'পণ্য খুঁজুন' },
  icon_box: { title: 'দ্রুত ডেলিভারি' },
  quote: { text: 'এখানে উক্তিটি লিখুন।' },
  notice: { text: 'এখানে নোটিশটি লিখুন।' },
}

/** The Bangla starting texts of the type that its registry entry translates. */
function banglaStartingTexts(meta: ElementMeta): Record<string, string> {
  return Object.fromEntries(Object.entries(BANGLA_STARTING_TEXTS[meta.type] ?? {}).filter(([key]) => meta.translatable.includes(key)))
}

function metaOf(type: string, registry: ElementsMetadata): ElementMeta | undefined {
  return registry.types?.find((t) => t.type === type) ?? elementMeta(type)
}

/** B4: starting props that depend on where the element goes (a footer menu is a list). */
function contextProps(type: string, context: DocumentContext | undefined): Record<string, unknown> {
  if (type === 'menu' && context === 'footer') return { layout: 'vertical', show_children: 'list' }
  // B14: on a store page the list shows the page's own products; on a normal page all products to start with.
  if (type === 'product_listing') return { scope: context === 'template' ? 'current' : 'all' }
  // U1: an admin page's button leads to an admin page.
  if (type === 'button' && context === 'app') return { label: enAppDesigns['appDesigns.start.button'], link: { url: '/dashboard' } }
  return {}
}

/** A new element of the type with registry defaults and fresh ids; null for an unknown type. B24a: `locale` bn adds Bangla starting texts. */
export function buildElement(type: string, registry: ElementsMetadata, existingIds: Set<string>, context?: DocumentContext, locale: 'en' | 'bn' = 'en'): Element | null {
  const meta = metaOf(type, registry)
  if (!meta || type === 'section' || type === 'column') return null
  const taken = new Set(existingIds)
  const bangla = locale === 'bn' ? { ...banglaStartingTexts(meta), ...(type === 'button' && context === 'app' ? { label: bnAppDesigns['appDesigns.start.button'] } : {}) } : {}
  const node = {
    id: newId('e', taken),
    type: meta.type,
    props: { ...structuredClone(meta.props), ...structuredClone(STARTING_PROPS[type] ?? {}), ...contextProps(type, context) },
    style: {},
    visibility: { desktop: true, tablet: true, mobile: true },
    hidden: false,
    schedule: null,
    translations: Object.keys(bangla).length > 0 ? { bn: bangla } : {},
  }
  // B19: a story / gallery from a registry without starting items still starts with some (pictures chosen later).
  Object.assign(node.props, b19StartingProps(type, node.props))
  if (meta.children === 'columns') {
    const columns: Column[] = [0, 1].map(() => ({ id: newId('c', taken), type: 'column', width: { base: 50, tablet: 50, mobile: 100 }, style: {}, elements: [] }))
    return { ...node, props: {}, columns } as unknown as InnerRowElement
  }
  return node as unknown as Element
}

/**
 * Elements whose default content isn't valid yet: wrapped sections (a hero slider without
 * banners) and B4 elements that need something chosen first (a video's link, a promoted
 * product, a countdown's end, a discount's promotion, a menu) and B6 elements that need content
 * (gallery / carousel images, logos, a map address, a category, a product, the shop-the-look photo)
 * and B8a elements that need it (before / after photos, bundle products, photo grid images), and
 * P2a's order form (the product it sells).
 */
export function needsSetup(node: Element): node is WrappedElement | Element {
  return (isWrappedSectionType(node.type) || B4_TYPES.has(node.type) || B6_TYPES.has(node.type) || B8A_TYPES.has(node.type) || P2A_TYPES.has(node.type)) && validateNode(node).length > 0
}

/** A new element of the type with fresh ids, or null when the user cancels its setup dialog. */
export async function createElement(type: string, ctx: { registry: ElementsMetadata; existingIds: Set<string>; context?: DocumentContext; locale?: 'en' | 'bn' }): Promise<BuilderNode | null> {
  const node = buildElement(type, ctx.registry, ctx.existingIds, ctx.context, ctx.locale)
  if (!node) return null
  if (!needsSetup(node)) return node
  return requestSetup(node, metaOf(type, ctx.registry)?.label ?? type, ctx.context ?? 'page')
}
