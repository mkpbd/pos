import { isNeeded, needsOf, wholePart, type AppFieldDefinition, type AppPageDefinition, type AppPartDefinition } from '@/features/app-designs/define-page'
import { designedFields, partOf } from '@/features/app-designs/part-view'
import { appPage } from '@/features/app-designs/registry'
import { translate } from '@/i18n/use-i18n'
import { APP_PART_TYPE, type AppPartField, type AppPartProps } from '@/storefront/builder/app/app-parts'
import type { BuilderContent, Column, Element, InnerRowElement } from '@/storefront/builder/types'
import { collectIds, findNode, newColumn, newId, setNode } from './tree'

/*
 * U1 (pure): the parts of an application page in its design. A part is on the page at most once;
 * one the page cannot do without can be moved and styled, never deleted or hidden. A design can
 * hold the page as a whole instead of its parts (U2); `openPage` takes it apart (U4). The server
 * keeps the same rules (BuilderDocumentSchema::appPartErrors).
 */

type NodeLike = { type: string; props?: unknown }
const propsOf = (node: NodeLike) => (node.props ?? {}) as Partial<AppPartProps>

/** A part of an application page: its page, id and definition. */
export type AppPart = { page: AppPageDefinition; id: string; definition: AppPartDefinition }

/** The part an element draws; null for other elements and a part its page does not have (any more). */
export function appPartOf(node: NodeLike | null | undefined): AppPart | null {
  const reference = node?.type === APP_PART_TYPE ? propsOf(node).part : null
  if (typeof reference !== 'string') return null
  const page = appPage(reference.split(':', 1)[0])
  const id = page ? partOf(page, reference) : null
  return page && id !== null ? { page, id, definition: page.parts[id]! } : null
}

/** What the editor calls the part an element draws ("Customer list"); null when it is none. */
export function appPartName(node: NodeLike | null | undefined): string | null {
  const part = appPartOf(node)
  return part ? translate(part.definition.label) : null
}

export type PlacedPart = { id: string; part: AppPart | null; hidden: boolean; conditional: boolean }

const isObj = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const conditional = (node: Record<string, unknown>) => (node.schedule ?? null) !== null || (isObj(node.visibility) && Object.values(node.visibility).includes(false))

/** The page parts in a design, in page order, with what hides them (themselves or what is around them). */
export function placedParts(content: BuilderContent): PlacedPart[] {
  const found: PlacedPart[] = []
  const visit = (nodes: unknown, hidden: boolean, at: boolean) => {
    for (const node of Array.isArray(nodes) ? (nodes as unknown[]) : []) {
      if (!isObj(node)) continue
      const off = hidden || node.hidden === true
      const sometimes = at || conditional(node)
      if (node.type === APP_PART_TYPE) found.push({ id: String(node.id), part: appPartOf(node as NodeLike), hidden: off, conditional: sometimes })
      visit(node.columns, off, sometimes)
      visit(node.elements, off, sometimes)
    }
  }
  visit(content.sections, false, false)
  return found
}

/** The id of the page's part an element is; null for one of another page. */
const idOn = (page: AppPageDefinition, entry: PlacedPart): string | null => (entry.part?.page.id === page.id ? entry.part.id : null)

/** A tile of the Add panel's "Parts of this page": `placed` is the element that has it; `inside`: the page as a whole does. */
export type PartTile = { id: string; label: string; needed: boolean; placed: string | null; inside: boolean }

export function partTiles(content: BuilderContent, page: AppPageDefinition | null): PartTile[] {
  if (!page) return []
  const placed = new Map(placedParts(content).toReversed().map((entry) => [idOn(page, entry), entry.id]))
  const whole = wholePart(page)
  const apart = Object.keys(page.parts).some((id) => id !== whole && placed.has(id))
  return Object.entries(page.parts)
    .filter(([id]) => id !== whole || !apart || placed.has(id))
    .map(([id, part]) => ({ id, label: translate(part.label), needed: isNeeded(part), placed: placed.get(id) ?? null, inside: id !== whole && whole !== undefined && placed.has(whole) }))
}

/** The props of a part put (back) on its page: everything it shows, in the page's own words. */
export function newPartProps(page: AppPageDefinition, id: string): AppPartProps | null {
  const part = Object.hasOwn(page.parts, id) ? page.parts[id] : undefined
  return part ? { part: `${page.id}:${id}`, fields: designedFields(part, []) } : null
}

/**
 * Why a change of an application page's design cannot be made (null: it can): a part would stand
 * on the page twice (by itself and in the page as a whole, too), one of another page would come
 * in, or one the page needs would go or be hidden.
 */
export function partsRefusal(before: BuilderContent, after: BuilderContent, page: AppPageDefinition): string | null {
  const count = (list: readonly PlacedPart[], id: string | null) => list.filter((entry) => idOn(page, entry) === id).length
  const shown = (list: readonly PlacedPart[]) => list.filter((entry) => !entry.hidden)
  const whole = wholePart(page) ?? null
  /** By itself or in the page as a whole. */
  const holds = (list: readonly PlacedPart[], id: string) => count(list, id) > 0 || count(list, whole) > 0
  const was = placedParts(before)
  const now = placedParts(after)
  const name = (id: string) => translate(page.parts[id]!.label)
  if (count(now, null) > count(was, null)) return translate('appDesigns.refuse.otherPage')
  for (const id of Object.keys(page.parts)) {
    const again = id !== whole && count(now, whole) > 0 && count(now, id) > count(was, id)
    if (again || count(now, id) > Math.max(1, count(was, id))) return translate('appDesigns.refuse.twice', { part: name(id) })
  }
  const apart = Object.keys(page.parts).some((id) => id !== whole && count(now, id) > 0)
  if (whole !== null && !apart && count(was, whole) > 0 && count(now, whole) === 0) return translate('appDesigns.refuse.delete', { part: name(whole) })
  for (const id of needsOf(page, (part) => count(now, part) > 0)) {
    if (holds(was, id) && count(now, id) === 0) return translate('appDesigns.refuse.delete', { part: name(id) })
    if (holds(shown(was), id) && count(shown(now), id) === 0) return translate('appDesigns.refuse.hide', { part: name(id) })
  }
  return null
}

const isEmpty = (value: unknown) => !isObj(value) || Object.keys(value).length === 0

/**
 * U4: the page as a whole taken apart: its own parts in its place, as they stand on the page and
 * with the words the design had. `id`: the part that was asked for, else the first. Null: the
 * design does not hold the page as a whole, or the page has no other parts.
 */
export function openPage(content: BuilderContent, page: AppPageDefinition, wanted: string | null = null): { content: BuilderContent; id: string } | null {
  const whole = wholePart(page) ?? null
  const parts = Object.keys(page.parts).filter((id) => id !== whole)
  const info = findNode(content, placedParts(content).find((entry) => idOn(page, entry) === whole)?.id ?? null)
  const parent = info?.kind === 'element' ? findNode(content, info.parentId) : null
  if (whole === null || parts.length === 0 || !info || parent?.kind !== 'column') return null
  const before = info.node as Element
  const taken = collectIds(content)
  const plain = () => ({ visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} })
  const make = (id: string): Element => {
    const { gap } = page.parts[id]!
    return { id: newId('e', taken), type: APP_PART_TYPE, props: newPartProps(page, id), style: gap ? { base: { spacing: { margin: { bottom: `${gap}px` } } } } : {}, ...plain() } as unknown as Element
  }
  const elements = parts.map((id) => {
    const element = make(id)
    if (id !== 'header') return element
    // The page's title and description, as the design had them.
    const words = new Map(partEntries(before).map(({ field }) => [field.id, field]))
    const props = element.props as unknown as AppPartProps
    return { ...element, props: { ...props, fields: props.fields.map((field) => words.get(field.id) ?? field) }, translations: before.translations ?? {} } as unknown as Element
  })
  const column = parent.node as Column
  // What the design gave the page as a whole (a frame, a background) stays around its parts; rows don't nest.
  const styled = !isEmpty(before.style) && !parent.inner
  const row = () => ({ id: newId('e', taken), type: 'inner_row', props: {}, style: before.style, ...plain(), columns: [newColumn({ base: 100 }, taken, elements)] }) as unknown as InnerRowElement
  const placed = styled ? [row() as unknown as Element] : elements
  return {
    content: setNode(content, { ...column, elements: column.elements.flatMap((element) => (element.id === before.id ? placed : [element])) }),
    id: elements[Math.max(0, parts.indexOf(wanted ?? ''))]!.id,
  }
}

/** One column, input or button of a part, as the design has it. */
export type PartEntry = { field: AppPartField; definition: AppFieldDefinition; name: string }

/** Everything a part shows, in the design's order. */
export function partEntries(node: NodeLike | null | undefined): PartEntry[] {
  const part = appPartOf(node)
  if (!part) return []
  const known = part.definition.fields ?? {}
  return designedFields(part.definition, propsOf(node!).fields).map((field) => ({ field, definition: known[field.id]!, name: translate(known[field.id]!.label) }))
}

export const partEntry = (node: NodeLike | null | undefined, id: string | null): PartEntry | null => (id === null ? null : (partEntries(node).find((entry) => entry.field.id === id) ?? null))

function withFields(content: BuilderContent, nodeId: string, change: (fields: AppPartField[], entries: PartEntry[]) => AppPartField[] | null): BuilderContent {
  const node = findNode(content, nodeId)?.node as Element | undefined
  const entries = partEntries(node)
  const next = entries.length > 0 ? change(entries.map((entry) => entry.field), entries) : null
  return next ? setNode(content, { ...node, props: { ...node!.props, fields: next } } as unknown as Element) : content
}

/** One entry left out of its part or put back (the same content: the page needs it, or nothing changes). */
export const setPartFieldHidden = (content: BuilderContent, nodeId: string, id: string, hidden: boolean): BuilderContent =>
  withFields(content, nodeId, (fields, entries) => {
    const entry = entries.find((other) => other.field.id === id)
    if (!entry || entry.definition.required || entry.field.hidden === hidden) return null
    return fields.map((field) => (field.id === id ? { ...field, hidden } : field))
  })

/** One entry one place up or down among those that show and can move (the same content: nothing beyond). */
export const stepPartField = (content: BuilderContent, nodeId: string, id: string, direction: -1 | 1): BuilderContent =>
  withFields(content, nodeId, (fields, entries) => {
    const from = fields.findIndex((field) => field.id === id)
    let to = from + direction
    while (fields[to]?.hidden) to += direction
    if (from < 0 || !fields[to] || entries[from]!.definition.fixed || entries[to]!.definition.fixed) return null
    const next = fields.filter((field) => field.id !== id)
    next.splice(to, 0, fields[from]!)
    return next
  })
