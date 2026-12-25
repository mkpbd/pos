import { Children, cloneElement, Fragment, isValidElement, useLayoutEffect, useRef, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { PageItem } from '@/components/common/page-part'
import type { PartView } from '@/components/common/page-part-context'
import { TableHead } from '@/components/ui/table'
import { partIdOf, readAppFields, type AppPartField } from '@/storefront/builder/app/app-parts'
import type { AppPageDefinition, AppPartDefinition } from './define-page'

/*
 * U1, U4: what a design makes of a page's part: its words, the order of its columns, inputs and
 * buttons, and what it leaves out. The page's marks ask for it (components/common/page-part.tsx).
 */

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

/** The nodes of a row one by one, those inside fragments too, each with a key that stays its own. */
function nodesOf(row: ReactNode, within = ''): ReactNode[] {
  return Children.toArray(row).flatMap((node) => {
    if (!isValidElement<{ children?: ReactNode }>(node)) return [node]
    const key = `${within}${node.key}`
    if (node.type === Fragment) return nodesOf(node.props.children, `${key}/`)
    return [within === '' ? node : cloneElement(node, { key })]
  })
}

/** A row's nodes by their ids, in the design's order. */
function arranged(row: ReactNode, idOf: (node: ReactElement) => unknown, fields: readonly AppPartField[]): [id: string, node: ReactNode][] {
  const nodes = new Map<string, ReactNode>()
  nodesOf(row).forEach((node, i) => {
    const id = isValidElement(node) ? idOf(node) : null
    nodes.set(typeof id === 'string' && !nodes.has(id) ? id : `~${i}`, node)
  })
  return inOrder([...nodes.keys()], fields).map((id) => [id, nodes.get(id)])
}

/** On the canvas: whatever an item draws can be clicked as that item, and lies as it does on the page. */
function CanvasItem({ id, children }: { id: string; children: ReactNode }) {
  const around = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const host = around.current!
    const mark = () => Array.from(host.children).forEach((element) => element.setAttribute('data-builder-item', id))
    mark()
    const changes = new MutationObserver(mark)
    changes.observe(host, { childList: true })
    return () => changes.disconnect()
  }, [id])
  return (
    <span ref={around} className="contents">
      {children}
    </span>
  )
}

const itemId = (node: ReactElement) => (node.type === PageItem ? (node.props as { id: string }).id : null)
const columnId = (node: ReactElement) => (node.props as { column?: string }).column

/** The part as a design has it. */
export function designedView(part: AppPartDefinition, stored: unknown, canvas: boolean): PartView {
  const fields = designedFields(part, stored)
  const byId = new Map(fields.map((field) => [field.id, field]))
  const ownWords = (id: string) => byId.get(id)?.label.trim() ?? ''
  /** Words of the head: they can be clicked on the canvas. */
  const text = (id: string, standard: ReactNode) => {
    if (!byId.has(id)) return standard
    const words = ownWords(id) || standard
    return canvas && words ? (
      <span data-builder-item={id} className="inline-flex max-w-full">
        {words}
      </span>
    ) : (
      words
    )
  }

  return {
    head: {
      // A live title (an order's number) has no field: it stays the page's own.
      title: (standard) => text('title', standard),
      description: (standard) => (byId.get('description')?.hidden ? null : text('description', standard)),
    },
    items: (row) => arranged(row, itemId, fields).map(([, node]) => node),
    item: (id, draw) => {
      if (byId.get(id)?.hidden) return null
      const node = draw((standard) => ownWords(id) || standard)
      return canvas && byId.has(id) ? <CanvasItem id={id}>{node}</CanvasItem> : node
    },
    cells: (row) => {
      const cells = arranged(row, columnId, fields)
      // A row of another table (details under a line, a dialog's), or one cell across them all.
      if (!cells.some(([id]) => byId.has(id))) return row
      return cells.map(([id, node]) => {
        const field = byId.get(id)
        if (!field || !isValidElement<ComponentProps<'th'>>(node)) return node
        const heading = node.type === TableHead && node.props.scope !== 'row'
        const more: ComponentProps<'th'> & { 'data-builder-item'?: string } = {
          ...(canvas && { 'data-builder-item': id }),
          ...(heading && field.width !== null && { style: { ...node.props.style, width: field.width, minWidth: field.width } }),
        }
        return heading && ownWords(id) ? cloneElement(node, more, ownWords(id)) : cloneElement(node, more)
      })
    },
  }
}
