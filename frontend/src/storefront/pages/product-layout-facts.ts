import type { BuilderPage } from '../builder/types'

/*
 * B22b: what the product page needs to know about its builder layout before drawing it — which
 * title block is the page's `h1`, whether there is a Buy block (the quick-buy bar follows it) and
 * whether the layout keeps the quick-buy bar.
 */

export type ProductLayoutFacts = {
  /** The first `product_title` asking for an h1 (null: none — the page draws a visually hidden h1). */
  h1Id: string | null
  hasBuy: boolean
}

type Node = { id?: unknown; type?: unknown; props?: { tag?: unknown } | null; columns?: unknown; elements?: unknown }

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null

/** Sections → columns → elements (inner rows included), in document order. */
export function productLayoutFacts(page: BuilderPage): ProductLayoutFacts {
  const facts: ProductLayoutFacts = { h1Id: null, hasBuy: false }
  const visit = (node: unknown) => {
    if (!isNode(node)) return
    if (node.type === 'product_title' && facts.h1Id === null && typeof node.id === 'string' && (node.props?.tag ?? 'h1') === 'h1') facts.h1Id = node.id
    if (node.type === 'product_buy') facts.hasBuy = true
    if (Array.isArray(node.columns)) node.columns.forEach(visit)
    if (Array.isArray(node.elements)) node.elements.forEach(visit)
  }
  if (Array.isArray(page.sections)) page.sections.forEach(visit)
  return facts
}

/** The layout's quick-buy bar switch (`document.quick_buy_bar`; absent / null = on). */
export function quickBuyBarOn(page: BuilderPage): boolean {
  return page.document?.quick_buy_bar !== false
}
