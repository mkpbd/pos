import { elementMeta } from '@/storefront/builder/registry'
import { isOrderPartType, isStandardOrderField, ORDER_FIXED_FIELDS, readOrderFields, type OrderPartField, type OrderPartType } from '@/storefront/builder/templates/order-parts'
import type { BuilderContent, Column, Element, InnerRowElement } from '@/storefront/builder/types'
import { elementOfType } from './checkout-fields-edit'
import { moveItemTranslations } from './inspector/b6-model'
import { collectIds, findNode, newColumn, newId, setNode } from './tree'

/*
 * OP1 (pure): the order page's one summary taken apart into its own parts (thank-you heading, how
 * to pay, products, total, address, delivery, progress), placed as the standard page has them, so
 * each card can be moved, styled, reworded, removed and added back — and the entries inside a part.
 */

type Props = Record<string, unknown>
const propsOf = (element: Element) => element.props as Props

/** Beside each other on computers, one under another on phones (three: also on tablets). */
const WIDTHS: Record<number, number[]> = { 2: [66, 34], 3: [33, 33, 34] }

/**
 * The whole order summary `id` replaced by its parts; `id` of the result: the first part (null:
 * nothing changed). Cards the summary leaves out stay out, except `include`. Rows don't nest: in
 * a row already, the parts go one under another.
 */
export function splitOrderSummary(content: BuilderContent, id: string, include: OrderPartType | null = null): { content: BuilderContent; id: string | null } {
  const info = findNode(content, id)
  const parent = info?.kind === 'element' && (info.node.type as string) === 'order_summary' ? findNode(content, info.parentId) : null
  if (!info || parent?.kind !== 'column') return { content, id: null }
  const whole = info.node as Element
  const p = propsOf(whole)
  const taken = collectIds(content)
  const shown = (type: OrderPartType, key: string) => type === include || p[key] !== false
  // Hidden, scheduled, moving or off on a device: the parts are what the summary was.
  const same = () => structuredClone({ style: whole.style ?? {}, visibility: whole.visibility ?? { desktop: true, tablet: true, mobile: true }, hidden: whole.hidden ?? false, schedule: whole.schedule ?? null })
  const plain = () => ({ style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null })
  const make = (type: string, props: Props = {}, translations: Props = {}, look: Props = plain()): Element =>
    ({ id: newId('e', taken), type, props: { ...structuredClone(elementMeta(type)!.props), ...props }, ...look, translations }) as unknown as Element
  const part = (type: OrderPartType) => make(type)
  const heading = part('order_heading')
  const items = shown('order_items', 'show_items') ? [part('order_items')] : []
  const button = make('button', { label: 'Continue shopping', link: { url: '/shop' }, variant: 'outline', full_width: true }, { bn: { label: 'কেনাকাটা চালিয়ে যান' } })
  const rows: Element[][][] = [
    [items, [part('order_totals')]],
    [
      shown('order_address', 'show_address') ? [part('order_address')] : [],
      shown('order_delivery', 'show_delivery') ? [part('order_delivery')] : [],
      [...(shown('order_timeline', 'show_timeline') ? [part('order_timeline')] : []), button],
    ],
  ].map((cells) => cells.filter((cell) => cell.length > 0))

  const row = (cells: Element[][]): Element[] => {
    if (cells.length < 2 || parent.inner) return cells.flat()
    const widths = cells.length === 2 && cells[0]![0]!.type !== ('order_items' as string) ? [50, 50] : WIDTHS[cells.length]!
    const columns = cells.map((elements, index) => newColumn({ base: widths[index]!, tablet: cells.length === 3 ? 100 : 50, mobile: 100 }, taken, elements))
    return [{ id: newId('e', taken), type: 'inner_row', props: {}, ...plain(), translations: {}, columns: columns as InnerRowElement['columns'] } as unknown as Element]
  }
  const elements = [heading, part('order_payment'), ...rows.flatMap(row)].map((element) => ({ ...element, ...same() }) as Element)
  const column = parent.node as Column
  return { content: setNode(content, { ...column, elements: column.elements.flatMap((element) => (element.id === id ? elements : [element])) }), id: heading.id }
}

/** The one order summary as its parts, with the clicked card (added when the summary leaves it out). */
export function openOrderSummary(content: BuilderContent, item: string | null): { content: BuilderContent; id: string } | null {
  const summary = elementOfType(content, 'order_summary')
  const wanted = isOrderPartType(item) ? item : null
  const split = summary && splitOrderSummary(content, summary.id, wanted)
  if (!split?.id) return null
  return { content: split.content, id: (wanted && elementOfType(split.content, wanted)?.id) || split.id }
}

/** An entry of an order part as the design has it: `own` = a line of text of the store's own, `fixed` = what the part is for. */
export function orderEntry(node: { type: string; props?: unknown } | null | undefined, id: string | null): (OrderPartField & { own: boolean; fixed: boolean }) | null {
  if (!node || !id || !isOrderPartType(node.type)) return null
  const entry = readOrderFields(node.type, (node.props as Props | undefined)?.fields).find((field) => field.id === id)
  return entry ? { ...entry, own: !isStandardOrderField(node.type, id), fixed: ORDER_FIXED_FIELDS.includes(id) } : null
}

function withFields(content: BuilderContent, partId: string, change: (fields: OrderPartField[]) => OrderPartField[], removed?: string): BuilderContent {
  const node = findNode(content, partId)?.node as Element | undefined
  if (!node || !isOrderPartType(node.type)) return content
  const fields = readOrderFields(node.type, propsOf(node).fields)
  const next = change(fields)
  if (next === fields) return content
  return setNode(content, { ...node, props: { ...node.props, fields: next }, ...(removed && { translations: moveItemTranslations(node.translations, 'fields', { removed }) }) } as unknown as Element)
}

/** A standard entry left out of its part or put back (the same content: the part is nothing without it). */
export const setOrderEntryHidden = (content: BuilderContent, partId: string, id: string, hidden: boolean): BuilderContent => {
  const entry = orderEntry(findNode(content, partId)?.node, id)
  return !entry || entry.own || entry.fixed || entry.hidden === hidden ? content : withFields(content, partId, (fields) => fields.map((field) => (field.id === id ? { ...field, hidden } : field)))
}

/** A line of the store's own taken out of its part, with its Bangla words. */
export const removeOrderLine = (content: BuilderContent, partId: string, id: string): BuilderContent =>
  orderEntry(findNode(content, partId)?.node, id)?.own ? withFields(content, partId, (fields) => fields.filter((field) => field.id !== id), id) : content

/** An entry one place up or down among the ones that show (the same content: nothing beyond). */
export const stepOrderEntry = (content: BuilderContent, partId: string, id: string, direction: -1 | 1): BuilderContent =>
  withFields(content, partId, (fields) => {
    const from = fields.findIndex((field) => field.id === id)
    let to = from + direction
    while (fields[to]?.hidden) to += direction
    if (from < 0 || !fields[to]) return fields
    const next = fields.filter((field) => field.id !== id)
    next.splice(to, 0, fields[from]!)
    return next
  })
