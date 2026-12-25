import type { AppFieldDefinition, AppPageDefinition, AppPartDefinition } from '@/features/app-designs/define-page'
import { designedFields, partOf } from '@/features/app-designs/part-view'
import { appPage } from '@/features/app-designs/registry'
import { translate } from '@/i18n/use-i18n'
import { APP_PART_TYPE, type AppPartField, type AppPartProps } from '@/storefront/builder/app/app-parts'
import type { BuilderContent, Element } from '@/storefront/builder/types'
import { findNode, setNode } from './tree'

/*
 * U1 (pure): the parts of an application page in its design. A part is on the page at most once;
 * one the page cannot do without can be moved and styled, never deleted or hidden. The server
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

/** Whether the page cannot do without the part. */
export const isNeededPart = (part: AppPartDefinition) => part.required === true || part.class === 'protected'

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

/** A tile of the Add panel's "Parts of this page": `placed` is the element that has it. */
export type PartTile = { id: string; label: string; needed: boolean; placed: string | null }

export function partTiles(content: BuilderContent, page: AppPageDefinition | null): PartTile[] {
  if (!page) return []
  const placed = placedParts(content).filter((entry) => entry.part?.page.id === page.id)
  return Object.entries(page.parts).map(([id, part]) => ({
    id,
    label: translate(part.label),
    needed: isNeededPart(part),
    placed: placed.find((entry) => entry.part?.id === id)?.id ?? null,
  }))
}

/** The props of a part put (back) on its page: everything it shows, in the page's own words. */
export function newPartProps(page: AppPageDefinition, id: string): AppPartProps | null {
  const part = Object.hasOwn(page.parts, id) ? page.parts[id] : undefined
  return part ? { part: `${page.id}:${id}`, fields: designedFields(part, []) } : null
}

/**
 * Why a change of an application page's design cannot be made (null: it can): a part would stand
 * on the page twice, one of another page would come in, or one the page needs would go or be hidden.
 */
export function partsRefusal(before: BuilderContent, after: BuilderContent, page: AppPageDefinition): string | null {
  const count = (list: readonly PlacedPart[], id: string | null) => list.filter((entry) => (entry.part?.page.id === page.id ? entry.part.id : null) === id).length
  const was = placedParts(before)
  const now = placedParts(after)
  if (count(now, null) > count(was, null)) return translate('appDesigns.refuse.otherPage')
  for (const [id, part] of Object.entries(page.parts)) {
    const name = translate(part.label)
    if (count(now, id) > Math.max(1, count(was, id))) return translate('appDesigns.refuse.twice', { part: name })
    if (!isNeededPart(part)) continue
    const shown = (list: readonly PlacedPart[]) => list.filter((entry) => !entry.hidden)
    if (count(was, id) > 0 && count(now, id) === 0) return translate('appDesigns.refuse.delete', { part: name })
    if (count(shown(was), id) > 0 && count(shown(now), id) === 0) return translate('appDesigns.refuse.hide', { part: name })
  }
  return null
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
