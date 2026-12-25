import { Fragment, type ReactNode } from 'react'
import type { TableColumn } from '@/components/common/column-table'
import { partIdOf, readAppFields, type AppPartField } from '@/storefront/builder/app/app-parts'
import type { AppPageDefinition, AppPartDefinition } from './define-page'

/** U1: what a page's part asks while it draws itself: the design's words, order and choices, or the page's own. */
export type PartView<F extends string = string> = {
  /** Drawn where a design put it (false: in its usual place on the page as it always was). */
  designed: boolean
  /** On the editor's canvas: everything shows, nothing runs. */
  canvas: boolean
  shows: (id: F) => boolean
  /** The design's words for a field, else the page's own. */
  label: <T>(id: F, standard: T) => T | string
  /** The fields' nodes in the design's order without the hidden ones; a node that is false / null stays out. */
  arrange: (nodes: Partial<Record<F, ReactNode>>) => ReactNode
  /** The same for a table's columns, with the design's headings and widths. */
  columns: <T>(columns: readonly TableColumn<T>[]) => TableColumn<T>[]
  /** Makes an element of the part clickable on the canvas (nothing anywhere else). */
  item: (id: F) => { 'data-builder-item'?: string }
  /** The same around a component that takes no attributes. */
  mark: (id: F, node: ReactNode) => ReactNode
}

const nothing = {}

function arranged(nodes: Record<string, ReactNode>, ids: readonly string[]): ReactNode {
  return ids.map((id) => <Fragment key={id}>{nodes[id]}</Fragment>)
}

/** The page as it always was. */
export const STANDARD_VIEW: PartView = {
  designed: false,
  canvas: false,
  shows: () => true,
  label: (_id, standard) => standard,
  arrange: (nodes) => arranged(nodes, Object.keys(nodes)),
  columns: (columns) => [...columns],
  item: () => nothing,
  mark: (_id, node) => node,
}

/** The id of the part a design means (also by an earlier id), or null when the page has no such part. */
export function partOf(page: AppPageDefinition, reference: unknown): string | null {
  const id = partIdOf(page.id, reference)
  if (id === null || Object.hasOwn(page.parts, id)) return id
  return Object.keys(page.parts).find((key) => page.parts[key]?.was?.includes(id)) ?? null
}

/**
 * The part's fields by the design: today's ids (`was`), one the page does not have left out, one
 * the design does not know put back in its usual place (never hidden by an older design), and what
 * the page cannot do without always shown. The server keeps the same rules when a draft is saved.
 */
export function designedFields(part: AppPartDefinition, stored: unknown): AppPartField[] {
  const known = part.fields ?? {}
  const current = (id: string) => (Object.hasOwn(known, id) ? id : Object.keys(known).find((key) => known[key]?.was?.includes(id)))
  const fields: AppPartField[] = []
  for (const field of readAppFields(stored)) {
    const id = current(field.id)
    if (!id || fields.some((other) => other.id === id)) continue
    const definition = known[id]!
    fields.push({ id, label: definition.words === false ? '' : field.label, hidden: field.hidden && definition.required !== true, width: definition.width ? field.width : null })
  }
  let before: string | null = null
  for (const id of Object.keys(known)) {
    if (!fields.some((field) => field.id === id)) {
      fields.splice(before === null ? 0 : fields.findIndex((field) => field.id === before) + 1, 0, { id, label: '', hidden: false, width: null })
    }
    before = id
  }
  return fields
}

/** `ids` in the design's order; one that is not in the design's list keeps its usual neighbour. */
function inOrder(ids: readonly string[], fields: readonly AppPartField[]): string[] {
  const shown = fields.filter((field) => !field.hidden && ids.includes(field.id)).map((field) => field.id)
  const known = new Set(fields.map((field) => field.id))
  ids.forEach((id, i) => {
    if (known.has(id)) return
    const before = ids.slice(0, i).reverse().find((other) => shown.includes(other))
    shown.splice(before === undefined ? 0 : shown.indexOf(before) + 1, 0, id)
  })
  return shown
}

/** The part as a design has it. */
export function designedView(part: AppPartDefinition, stored: unknown, canvas: boolean): PartView {
  const fields = designedFields(part, stored)
  const byId = new Map(fields.map((field) => [field.id, field]))
  const item = (id: string) => (canvas ? { 'data-builder-item': id } : nothing)

  return {
    designed: true,
    canvas,
    shows: (id) => byId.get(id)?.hidden !== true,
    label: (id, standard) => byId.get(id)?.label.trim() || standard,
    arrange: (nodes) => arranged(nodes, inOrder(Object.keys(nodes), fields)),
    columns: (columns) =>
      inOrder(columns.map((column) => column.id), fields).map((id) => {
        const column = columns.find((other) => other.id === id)!
        const { label, width } = byId.get(id) ?? { label: '', width: null }
        const style = width === null ? undefined : { width, minWidth: width }
        return {
          ...column,
          head: label.trim() || column.head,
          headProps: { ...column.headProps, ...(style ? { style } : {}), ...item(id) },
          cellProps: { ...column.cellProps, ...item(id) },
        }
      }),
    item,
    mark: (id, node) =>
      canvas && node ? (
        <span data-builder-item={id} className="inline-flex max-w-full">
          {node}
        </span>
      ) : (
        node
      ),
  }
}
