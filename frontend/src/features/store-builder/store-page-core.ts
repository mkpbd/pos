import { TEMPLATE_CORE_ELEMENT, type StoreTemplateKey } from '@/storefront/builder/templates/types'
import { currentI18n, translate } from '@/i18n/use-i18n'
import type { BuilderContent } from '@/storefront/builder/types'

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

/**
 * B23c: whether the first element of a type shows only at some times, to some visitors or on some
 * devices — a schedule, an audience or a device switched off on it or on what holds it (the server's
 * BuilderDocumentSchema::coreConditional; the cart and checkout refuse to publish then).
 */
export function elementIsConditional(content: BuilderContent, type: string): boolean {
  const conditional = (node: Obj) =>
    (node.schedule !== null && node.schedule !== undefined) || (node.audience !== null && node.audience !== undefined) || (isObj(node.visibility) && Object.values(node.visibility).includes(false))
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

/** The ids of the elements of a type, in page order. */
export const elementsOfType = (content: BuilderContent, type: string): string[] => elementsOfTypeWithState(content, type).map((e) => e.id)

/** B22b: why a second Buy block can't be added (English; shown text: `translate('builderEditor.core.buyTaken')`). */
export const PRODUCT_BUY_TAKEN = 'This product page already has its Buy block. A page holds one — move the one you have instead.'

/** Why an element can't be added to this store page design now (it holds its main part once), or null. */
export function coreInsertRefusal(content: BuilderContent, type: string, template: StoreTemplateKey | null): string | null {
  // B22b: a product page layout holds its Buy block once (only product layouts can hold one).
  if (type === 'product_buy') return elementsOfType(content, type).length > 0 ? translate('builderEditor.core.buyTaken') : null
  if (!template || coreElementOf(template) !== type) return null
  if (elementsOfType(content, type).length === 0) return null
  return translate('builderEditor.core.taken', { name: coreName(type) })
}
