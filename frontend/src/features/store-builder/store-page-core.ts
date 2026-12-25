import { TEMPLATE_CORE_ELEMENT, type StoreTemplateKey } from '@/storefront/builder/templates/types'
import { currentI18n, translate } from '@/i18n/use-i18n'
import { CHECKOUT_FIELDS_MAX, CHECKOUT_PART_TYPES, CHECKOUT_REQUIRED_PARTS } from '@/storefront/builder/templates/checkout-parts'
import { CART_PART_TYPES, CART_REQUIRED_PARTS } from '@/storefront/builder/templates/cart-parts'
import { LISTING_PART_TEMPLATES, LISTING_PART_TYPES, LISTING_REQUIRED_PARTS } from '@/storefront/builder/templates/listing-parts'
import { ORDER_PART_TYPES, ORDER_REQUIRED_PARTS } from '@/storefront/builder/templates/order-parts'
import { NOT_FOUND_PART_TYPES, NOT_FOUND_REQUIRED_PARTS, POST_PART_TYPES, POST_REQUIRED_PARTS } from '@/storefront/builder/templates/page-parts'
import type { BuilderContent, Element } from '@/storefront/builder/types'
import { elementName } from './builder-text'

/*
 * B14 (pure): a store page design's main part — the element it must hold exactly once (the
 * product listing on shop / category / brand / search, the blog post, the order summary, the
 * page-not-found message) — counted and named for the Add panel, inserting and the page check.
 */

/** The main part's name in plain words (English; `coreName` reads the admin's language). */
export const CORE_NAMES: Record<string, string> = {
  product_listing: 'the product list',
  blog_post_body: 'the blog post',
  order_summary: 'the order details',
  not_found_message: 'the “page not found” message',
  cart_body: 'the cart',
  checkout_body: 'the checkout form',
}

/** BN3c: the main part's name in the admin's language. */
function coreName(type: string): string {
  if (currentI18n().locale === 'en') return CORE_NAMES[type] ?? translate('builderEditor.core.main')
  return type in CORE_NAMES ? translate(`builderEditor.core.${type as 'product_listing' | 'blog_post_body' | 'order_summary' | 'not_found_message' | 'cart_body' | 'checkout_body'}`) : translate('builderEditor.core.main')
}

export const coreElementOf = (template: StoreTemplateKey): string => TEMPLATE_CORE_ELEMENT[template]

/** A main part's (CB1, OP1: a checkout or order part's) name in the admin's language, for the page check. */
export const mainPartName = (type: string): string => (currentI18n().locale === 'en' ? (CORE_NAMES[type] ?? `“${elementName(type)}”`) : elementName(type))

type Obj = Record<string, unknown>
const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null

/** The elements of a type in page order (inner rows included), and whether each is hidden with the eye (itself, its section or inner row). */
export function elementsOfTypeWithState(content: BuilderContent, type: string): { id: string; hidden: boolean }[] {
  const found: { id: string; hidden: boolean }[] = []
  const columns = (list: unknown, hidden: boolean) => {
    if (!Array.isArray(list)) return
    for (const column of list) {
      if (!isObj(column) || !Array.isArray(column.elements)) continue
      for (const element of column.elements) {
        if (!isObj(element)) continue
        const off = hidden || element.hidden === true
        if (element.type === type && typeof element.id === 'string') found.push({ id: element.id, hidden: off })
        columns(element.columns, off)
      }
    }
  }
  for (const section of content.sections as unknown[]) if (isObj(section)) columns(section.columns, section.hidden === true)
  return found
}

/** A schedule, an audience or a device switched off on the node itself. */
const conditional = (node: Obj) =>
  (node.schedule !== null && node.schedule !== undefined) || (node.audience !== null && node.audience !== undefined) || (isObj(node.visibility) && Object.values(node.visibility).includes(false))

/**
 * B23c: whether the first element of a type shows only at some times, to some visitors or on some
 * devices — a schedule, an audience or a device switched off on it or on what holds it (the server's
 * BuilderDocumentSchema::coreConditional; the cart and checkout refuse to publish then).
 */
export function elementIsConditional(content: BuilderContent, type: string): boolean {
  let result: boolean | null = null
  const columns = (list: unknown, outer: boolean) => {
    if (!Array.isArray(list)) return
    for (const column of list) {
      if (!isObj(column) || !Array.isArray(column.elements)) continue
      const inColumn = outer || conditional(column)
      for (const element of column.elements) {
        if (result !== null || !isObj(element)) continue
        const off = inColumn || conditional(element)
        if (element.type === type) result = off
        else columns(element.columns, off)
      }
    }
  }
  for (const section of content.sections as unknown[]) if (result === null && isObj(section) && section.type !== 'global_section') columns(section.columns, conditional(section))
  return result === true
}

/**
 * CB1: the shown elements a checkout cannot do without at times (`needed`) that show only at some
 * times, to some visitors or on some devices (the server's conditionalCheckoutInputs).
 */
export function conditionalElements(content: BuilderContent, needed: (element: Element) => boolean): string[] {
  const found: string[] = []
  const columns = (list: unknown, outer: boolean) => {
    if (!Array.isArray(list)) return
    for (const column of list) {
      if (!isObj(column) || !Array.isArray(column.elements)) continue
      for (const element of column.elements) {
        if (!isObj(element) || element.hidden === true) continue
        const off = outer || conditional(column) || conditional(element)
        if (off && typeof element.id === 'string' && needed(element as unknown as Element)) found.push(element.id)
        columns(element.columns, off)
      }
    }
  }
  for (const section of content.sections as unknown[]) if (isObj(section) && section.hidden !== true && section.type !== 'global_section') columns(section.columns, conditional(section))
  return found
}

/**
 * The hidden nodes that keep a store page's main part off the page: the part itself and what holds
 * it (its inner row, its section). The canvas draws them all the same, marked "Hidden" (render-tree
 * `reveal`): a checkout form hidden by accident stays in sight instead of leaving an empty page.
 */
export function hiddenMainNodes(content: BuilderContent, template: StoreTemplateKey): string[] {
  const main = mainPartsOf(content, template)
  const found = new Set<string>()
  const columns = (list: unknown, above: readonly string[]) => {
    if (!Array.isArray(list)) return
    for (const column of list) {
      if (!isObj(column) || !Array.isArray(column.elements)) continue
      for (const element of column.elements) {
        if (!isObj(element) || typeof element.id !== 'string') continue
        const chain = element.hidden === true ? [...above, element.id] : above
        if (typeof element.type === 'string' && main.includes(element.type)) for (const id of chain) found.add(id)
        columns(element.columns, chain)
      }
    }
  }
  for (const section of content.sections as unknown[]) if (isObj(section) && typeof section.id === 'string') columns(section.columns, section.hidden === true ? [section.id] : [])
  return [...found]
}

/** The ids of the elements of a type, in page order. */
export const elementsOfType = (content: BuilderContent, type: string): string[] => elementsOfTypeWithState(content, type).map((e) => e.id)

/** CB1, OP1: the store pages that can be made of parts instead of their one main part (the server's TEMPLATE_PARTS). */
const TEMPLATE_PARTS: Partial<Record<StoreTemplateKey, { types: readonly string[]; required: readonly string[] }>> = {
  checkout: { types: CHECKOUT_PART_TYPES, required: CHECKOUT_REQUIRED_PARTS },
  order: { types: ORDER_PART_TYPES, required: ORDER_REQUIRED_PARTS },
  cart: { types: CART_PART_TYPES, required: CART_REQUIRED_PARTS },
  // LP1: the pages that list products share their parts.
  ...Object.fromEntries(LISTING_PART_TEMPLATES.map((key) => [key, { types: LISTING_PART_TYPES, required: LISTING_REQUIRED_PARTS }])),
  // PP1: the blog post page, the "page not found" page.
  blog_post: { types: POST_PART_TYPES, required: POST_REQUIRED_PARTS },
  not_found: { types: NOT_FOUND_PART_TYPES, required: NOT_FOUND_REQUIRED_PARTS },
}

/** The types of the page's parts it holds (none: it holds its main part, or nothing yet). */
export const partsOf = (content: BuilderContent, template: StoreTemplateKey): string[] => (TEMPLATE_PARTS[template]?.types ?? []).filter((type) => elementsOfType(content, type).length > 0)

/** What a store page can't go live without: its main part — or, when made of parts, each required one (the server's mainParts). */
export const mainPartsOf = (content: BuilderContent, template: StoreTemplateKey): readonly string[] =>
  partsOf(content, template).length > 0 ? TEMPLATE_PARTS[template]!.required : [coreElementOf(template)]

/** B22b: why a second Buy block can't be added (English; shown text: `translate('builderEditor.core.buyTaken')`). */
export const PRODUCT_BUY_TAKEN = 'This product page already has its Buy block. A page holds one — move the one you have instead.'

/** Why an element can't be added to this store page design now (it holds its main part once), or null. */
export function coreInsertRefusal(content: BuilderContent, type: string, template: StoreTemplateKey | null): string | null {
  // B22b: a product page layout holds its Buy block once (only product layouts can hold one).
  if (type === 'product_buy') return elementsOfType(content, type).length > 0 ? translate('builderEditor.core.buyTaken') : null
  const parts = template && TEMPLATE_PARTS[template]
  if (parts) {
    // CB1, OP1: the whole form (or order summary), or its parts — never both; each part once, and a few inputs of the store's own.
    // CB4: adding a part or an own input while the whole is there takes it apart (commands.ts).
    const order = template === 'order'
    const cart = template === 'cart'
    const listing = (LISTING_PART_TEMPLATES as readonly string[]).includes(template)
    // PP1: the blog post page's and the "page not found" page's own words.
    const own = template === 'blog_post' ? 'post' : template === 'not_found' ? 'notFound' : null
    if (type === coreElementOf(template) && partsOf(content, template).length > 0) return translate(own ? `builderEditor.${own}.partsThere` : listing ? 'builderEditor.listing.partsThere' : cart ? 'builderEditor.cart.partsThere' : order ? 'builderEditor.order.partsThere' : 'builderEditor.core.partsThere')
    if (parts.types.includes(type)) {
      const there = elementsOfType(content, type).length
      if (type === 'checkout_field') return there >= CHECKOUT_FIELDS_MAX ? translate('builderEditor.core.fieldsMax', { max: CHECKOUT_FIELDS_MAX }) : null
      return there > 0 ? translate(own ? `builderEditor.${own}.partTaken` : listing ? 'builderEditor.listing.partTaken' : cart ? 'builderEditor.cart.partTaken' : order ? 'builderEditor.order.partTaken' : 'builderEditor.core.partTaken', { name: elementName(type) }) : null
    }
  }
  if (!template || coreElementOf(template) !== type) return null
  if (elementsOfType(content, type).length === 0) return null
  return translate('builderEditor.core.taken', { name: coreName(type) })
}
