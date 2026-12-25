import { elementMeta } from '@/storefront/builder/registry'
import { isCartPartType, type CartPartType } from '@/storefront/builder/templates/cart-parts'
import type { BuilderContent, Column, Element, InnerRowElement, Section } from '@/storefront/builder/types'
import { elementOfType } from './checkout-fields-edit'
import { collectIds, findNode, newColumn, newId, setNode } from './tree'

/*
 * CP1 (pure): the cart page's one cart taken apart into its own parts (products, free delivery
 * progress, coupon box, total, checkout button), the products beside the rest as they were, so
 * each can be moved, sized, styled, reworded, removed and added back.
 */

const isEmpty = (value: unknown) => typeof value !== 'object' || value === null || Object.keys(value).length === 0

/** Shown to everyone, always, everywhere (a cart can only be published so): nothing is lost with the element itself. */
const isPlain = (element: Element) => isEmpty(element.style) && !element.hidden && !element.schedule && Object.values(element.visibility ?? {}).every(Boolean)

/**
 * The whole cart `id` replaced by its parts; `id` of the result: the products (null: nothing
 * changed). A coupon box the cart leaves out stays out, except `include`. Its section gets the two
 * columns when the cart is all it holds, else a row takes the cart's place; inside a row already,
 * the parts go one under another.
 */
export function splitCartBody(content: BuilderContent, id: string, include: CartPartType | null = null): { content: BuilderContent; id: string | null } {
  const info = findNode(content, id)
  if (info?.kind !== 'element' || (info.node.type as string) !== 'cart_body' || !info.parentId) return { content, id: null }
  const parent = findNode(content, info.parentId)
  const section = findNode(content, info.sectionId)
  if (parent?.kind !== 'column' || section?.kind !== 'section') return { content, id: null }
  const body = info.node as Element
  const column = parent.node as Column
  const p = body.props as Record<string, unknown>
  const taken = collectIds(content)
  const part = (type: CartPartType, props: Record<string, unknown> = {}): Element =>
    ({
      id: newId('e', taken),
      type,
      props: { ...structuredClone(elementMeta(type)!.props), ...props },
      style: {},
      visibility: { desktop: true, tablet: true, mobile: true },
      hidden: false,
      schedule: null,
      translations: {},
    }) as unknown as Element
  const items = part('cart_items')
  const aside = [
    part('cart_progress'),
    ...(p.show_coupon !== false || include === 'cart_coupon' ? [part('cart_coupon')] : []),
    part('cart_totals'),
    part('cart_checkout', { show_continue: p.show_continue !== false }),
  ]
  const replaced = (elements: Element[]) => setNode(content, { ...column, elements: column.elements.flatMap((element) => (element.id === id ? elements : [element])) })

  // Rows don't nest: the parts one under another.
  if (parent.inner) return { content: replaced([items, ...aside]), id: items.id }

  const left = newColumn({ base: 66, tablet: 60, mobile: 100 }, taken, [items])
  const right = newColumn({ base: 34, tablet: 40, mobile: 100 }, taken, aside)
  const columns = p.summary_position === 'left' ? [right, left] : [left, right]
  const whole = section.node as Section
  if (whole.columns.length === 1 && column.elements.length === 1 && isPlain(body) && isEmpty(column.style)) {
    return { content: setNode(content, { ...whole, columns }), id: items.id }
  }
  const row = {
    id: newId('e', taken),
    type: 'inner_row',
    props: {},
    style: body.style ?? {},
    visibility: body.visibility,
    hidden: body.hidden,
    schedule: body.schedule ?? null,
    translations: {},
    columns: columns as InnerRowElement['columns'],
  } as InnerRowElement
  return { content: replaced([row as unknown as Element]), id: items.id }
}

/** The one cart as its parts, with the clicked one (added when the cart leaves it out). */
export function openCartBody(content: BuilderContent, item: string | null): { content: BuilderContent; id: string } | null {
  const body = elementOfType(content, 'cart_body')
  const wanted = isCartPartType(item) ? item : null
  const split = body && splitCartBody(content, body.id, wanted)
  if (!split?.id) return null
  return { content: split.content, id: (wanted && elementOfType(split.content, wanted)?.id) || split.id }
}
