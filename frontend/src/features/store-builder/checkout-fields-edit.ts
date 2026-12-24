import { boxedFields, CHECKOUT_BOX_PARTS, CHECKOUT_BOX_PLACES, CHECKOUT_OPTIONAL_FIELDS, placePart, readPartFields, type CheckoutBoxPart, type CheckoutBoxPlace, type CheckoutFieldPlace, type CheckoutPartField } from '@/storefront/builder/templates/checkout-parts'
import type { BuilderContent, Column, Element } from '@/storefront/builder/types'
import { splitCheckoutBody } from './checkout-parts-edit'
import { collectIds, findNode, insertElement, moveNode, setNode, walk, type DropTarget } from './tree'

/*
 * CB4 (pure): the store's own inputs inside the checkout parts' boxes (`place`), and what a click
 * on a field of the checkout means. An own input keeps its place by name, so it stays with its part
 * wherever that moves; on the page it stands right after the part, among the others of its place.
 */

/** A place in a part's box: before the own input `before` (null: after the others of that place). */
export type BoxTarget = { kind: 'checkout-box'; place: CheckoutBoxPlace; before: string | null }

const propsOf = (element: Element) => element.props as Record<string, unknown>
const placeOf = (element: Element) => propsOf(element).place as CheckoutFieldPlace | undefined
const isBoxPart = (type: string): type is CheckoutBoxPart => (CHECKOUT_BOX_PARTS as readonly string[]).includes(type)

/** Kinds that start on a row of their own. */
const WHOLE_ROW_KINDS: ReadonlySet<unknown> = new Set(['textarea', 'label', 'radio', 'checkboxes'])

/** The first element of a type on the page. */
export function elementOfType(content: BuilderContent, type: string): Element | null {
  let found: Element | null = null
  walk(content, (node, info) => {
    if (info.kind !== 'element' || node.type !== type) return
    found = node as Element
    return false
  })
  return found
}

/** The box's places in the order they are drawn; `left out`: after a standard field the design leaves out. */
function slotsOf(content: BuilderContent, part: CheckoutBoxPart): { place: CheckoutBoxPlace; leftOut: boolean }[] {
  const places = CHECKOUT_BOX_PLACES[part]
  if (part !== 'checkout_contact' && part !== 'checkout_address') return places.map((place) => ({ place, leftOut: false }))
  const element = elementOfType(content, part)
  const fields = readPartFields(part, element && propsOf(element).fields)
  return [{ place: places[0], leftOut: false }, ...fields.map((field) => ({ place: field.id, leftOut: field.hidden })), { place: endPlace(part), leftOut: false }]
}

/** Where a box ends (the only place of a box without standard fields). */
export const endPlace = (part: CheckoutBoxPart): CheckoutBoxPlace => CHECKOUT_BOX_PLACES[part][CHECKOUT_BOX_PLACES[part].length - 1]!

/** The own inputs in a part's box, as they are drawn. */
export function fieldsInBox(content: BuilderContent, part: CheckoutBoxPart): Element[] {
  const order = slotsOf(content, part).map((slot) => slot.place)
  const at = (element: Element) => order.indexOf(placeOf(element) as CheckoutBoxPlace)
  return [...((boxedFields(content.sections as never).get(part) ?? []) as readonly Element[])].sort((a, b) => at(a) - at(b))
}

/** The part whose box draws this own input (null: it stands by itself). */
export function boxOf(content: BuilderContent, id: string | null): CheckoutBoxPart | null {
  const info = findNode(content, id)
  if (info?.kind !== 'element' || info.node.type !== 'checkout_field') return null
  const part = placePart(placeOf(info.node as Element))
  return part && elementOfType(content, part) ? part : null
}

/** The page position of an own input at `target` (`except`: the one being moved). */
function pagePlace(content: BuilderContent, { place, before }: BoxTarget, except: string | null): DropTarget | null {
  const part = placePart(place)!
  const next = before && before !== except ? findNode(content, before) : null
  if (next?.parentId) return { kind: 'column', columnId: next.parentId, index: next.index }
  const others = fieldsInBox(content, part).filter((element) => placeOf(element) === place && element.id !== except)
  const after = findNode(content, (others.at(-1) ?? elementOfType(content, part))?.id)
  return after?.parentId ? { kind: 'column', columnId: after.parentId, index: after.index + 1 } : null
}

/** A new own input in a part's box, with the box's look of inputs; after a standard field as wide as that one, so they share a row. */
export function insertOwnField(content: BuilderContent, node: Element, target: BoxTarget, existing: Set<string> = collectIds(content)): BuilderContent {
  const part = elementOfType(content, placePart(target.place)!)
  const where = pagePlace(content, target, null)
  if (!part || !where) return content
  const { input_style, label_style } = propsOf(part)
  const look = { ...(input_style !== undefined && { input_style }), ...(label_style !== undefined && { label_style }) }
  const beside = WHOLE_ROW_KINDS.has(propsOf(node).kind) ? undefined : (propsOf(part).fields as CheckoutPartField[] | undefined)?.find((field) => field.id === target.place)
  const size = beside && { width: beside.width, phone_width: beside.phone_width }
  return insertElement(content, { ...node, props: { ...node.props, ...look, ...size, place: target.place } } as Element, where, existing)
}

const withPlace = (content: BuilderContent, id: string, place: CheckoutFieldPlace): BuilderContent => {
  const node = findNode(content, id)?.node as Element | undefined
  return node ? setNode(content, { ...node, props: { ...node.props, place } } as Element) : content
}

/** An own input to a place in a part's box. */
export function moveOwnField(content: BuilderContent, id: string, target: BoxTarget): BuilderContent {
  const where = pagePlace(content, target, id)
  if (!where || target.before === id) return content
  const placed = withPlace(content, id, target.place)
  return moveNode(placed, id, where)
}

/** An own input to a position of the page, by itself. */
export function moveOwnFieldOut(content: BuilderContent, id: string, target: DropTarget | null): BuilderContent {
  const placed = withPlace(content, id, '')
  return target ? moveNode(placed, id, target) : placed
}

/**
 * Layers lists a box's inputs under their part: an own input dropped next to one of them joins it,
 * dropped where it already is it stays, and anywhere else it stands by itself (null).
 */
export function layerBoxTarget(content: BuilderContent, id: string | null, target: DropTarget): BoxTarget | 'same' | null {
  if (target.kind !== 'column') return null
  const info = findNode(content, id)
  if (info && info.parentId === target.columnId && (target.index === info.index || target.index === info.index + 1)) return 'same'
  const elements = (findNode(content, target.columnId)?.node as Column | undefined)?.elements ?? []
  const boxed = (element: Element | undefined) => (element && element.id !== id && boxOf(content, element.id) ? (placeOf(element) as CheckoutBoxPlace) : null)
  const next = elements[target.index]
  const above = boxed(elements[target.index - 1])
  const below = boxed(next)
  if (above) return { kind: 'checkout-box', place: above, before: below === above ? next!.id : null }
  return below ? { kind: 'checkout-box', place: below, before: next!.id } : null
}

/** An own input one place up or down in its box: past the next own input, or the next standard field. */
export function stepOwnField(content: BuilderContent, id: string, direction: -1 | 1): BuilderContent {
  const part = boxOf(content, id)
  if (!part) return content
  const fields = fieldsInBox(content, part)
  const index = fields.findIndex((field) => field.id === id)
  const place = placeOf(fields[index]!) as CheckoutBoxPlace
  const samePlace = (element: Element | undefined, other: CheckoutBoxPlace) => (element && placeOf(element) === other ? element.id : null)
  if (samePlace(fields[index + direction], place)) {
    return moveOwnField(content, id, { kind: 'checkout-box', place, before: direction === -1 ? fields[index - 1]!.id : samePlace(fields[index + 2], place) })
  }
  const slots = slotsOf(content, part)
  let slot = slots.findIndex((other) => other.place === place) + direction
  while (slots[slot]?.leftOut) slot += direction
  const to = slots[slot]?.place
  if (!to) return content
  return moveOwnField(content, id, { kind: 'checkout-box', place: to, before: direction === 1 ? (fields.find((field) => placeOf(field) === to)?.id ?? null) : null })
}

/** Whether an own input in a box can go one place up or down (null: not in a box). */
export const canStepOwnField = (content: BuilderContent, id: string, direction: -1 | 1): boolean | null => (boxOf(content, id) ? stepOwnField(content, id, direction) !== content : null)

/** How many places an element moves to pass its neighbour: own inputs drawn in a box are not in the way (0: nothing beyond). */
export function stepsPast(content: BuilderContent, id: string, direction: -1 | 1): number {
  const info = findNode(content, id)
  const elements = info?.kind === 'element' ? ((findNode(content, info.parentId)?.node as Column | undefined)?.elements ?? []) : []
  if (!info || !elements.some((element) => element.type === 'checkout_field')) return 1
  let steps = 1
  while (boxOf(content, elements[info.index + direction * steps]?.id ?? null)) steps += 1
  return elements[info.index + direction * steps] ? steps : 0
}

/**
 * Where a click in the Add panel puts a new own input: after the clicked standard field, else at
 * the end of the selected part's box (nothing or the whole form selected: the contact details'),
 * else after the selected own input. Null: by itself, after the selection.
 */
export function clickedBoxTarget(content: BuilderContent, selection: string | null, item: string | null): BoxTarget | null {
  const node = findNode(content, selection)?.node
  const end = (part: CheckoutBoxPart): BoxTarget => ({ kind: 'checkout-box', place: endPlace(part), before: null })
  const whole = node?.type === 'checkout_body' || (!node && elementOfType(content, 'checkout_body') !== null)
  if (whole || (node && isBoxPart(node.type))) {
    const clicked = placePart(item)
    if (clicked && (whole || clicked === node!.type)) return { kind: 'checkout-box', place: item as CheckoutBoxPlace, before: null }
    if (!whole) return end(node!.type as CheckoutBoxPart)
    return end(item && isBoxPart(item) ? item : 'checkout_contact')
  }
  if (!node) return elementOfType(content, 'checkout_contact') ? end('checkout_contact') : null
  const part = boxOf(content, node.id)
  if (!part) return null
  const fields = fieldsInBox(content, part)
  const next = fields[fields.findIndex((field) => field.id === node.id) + 1]
  const place = placeOf(node as Element) as CheckoutBoxPlace
  return { kind: 'checkout-box', place, before: next && placeOf(next) === place ? next.id : null }
}

/** The one checkout form as its parts, with the part that holds the clicked field (or is the clicked part) and that field. */
export function openCheckoutForm(content: BuilderContent, item: string | null): { content: BuilderContent; id: string; field: CheckoutPartField['id'] | null } | null {
  const body = elementOfType(content, 'checkout_body')
  const split = body && splitCheckoutBody(content, body.id)
  if (!split?.id) return null
  const part = placePart(item)
  return { content: split.content, id: elementOfType(split.content, part ?? item ?? '')?.id ?? split.id, field: part ? (item as CheckoutPartField['id']) : null }
}

/** A standard field left out of the checkout or put back (the same content: it can't be left out). */
export function setFieldHidden(content: BuilderContent, partId: string, field: string, hidden: boolean): BuilderContent {
  const node = findNode(content, partId)?.node as Element | undefined
  if (!node || (node.type !== 'checkout_contact' && node.type !== 'checkout_address') || !(CHECKOUT_OPTIONAL_FIELDS as readonly string[]).includes(field)) return content
  return setNode(content, { ...node, props: { ...node.props, fields: readPartFields(node.type, propsOf(node as Element).fields).map((entry) => (entry.id === field ? { ...entry, hidden } : entry)) } } as Element)
}
