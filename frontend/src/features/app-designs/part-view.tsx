import { Children, cloneElement, Fragment, isValidElement, useLayoutEffect, useRef, type ComponentProps, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import { PageFields, PageItem } from '@/components/common/page-part'
import type { PartView } from '@/components/common/page-part-context'
import { TableCell, TableHead } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { partIdOf, readAppFields, type AppPartField } from '@/storefront/builder/app/app-parts'
import type { AppPageDefinition, AppPartDefinition } from './define-page'
import { chosen, lookOf, shareIn, shareStyle, WHOLE, type Share } from './field-grid'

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
    fields.push({
      id,
      label: definition.words === false ? '' : field.label,
      hidden: field.hidden && definition.required !== true,
      width: definition.width ? field.width : null,
      ...(definition.help && field.help && { help: field.help }),
      ...(definition.span && field.span && { span: field.span }),
    })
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

/** `ids` in the design's order; one that is not in the design's list stays after what shows before it. */
function inOrder(ids: readonly string[], fields: readonly AppPartField[]): string[] {
  const known = new Map(fields.map((field) => [field.id, field]))
  const ordered = [...known.keys()].filter((id) => ids.includes(id))
  ids.forEach((id, i) => {
    if (known.has(id)) return
    const before = ids.slice(0, i).reverse().find((other) => !known.get(other)?.hidden)
    ordered.splice(before === undefined ? 0 : ordered.indexOf(before) + 1, 0, id)
  })
  return ordered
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

/** Nodes by their ids, in the page's order. */
function byIds<T>(entries: readonly T[], nodeOf: (entry: T) => ReactNode, idOf: (node: ReactElement) => unknown): Map<string, T> {
  const nodes = new Map<string, T>()
  entries.forEach((entry, i) => {
    const node = nodeOf(entry)
    const id = isValidElement(node) ? idOf(node) : null
    nodes.set(typeof id === 'string' && !nodes.has(id) ? id : `~${i}`, entry)
  })
  return nodes
}

/** A row's nodes by their ids, in the design's order. */
function arranged(row: ReactNode, idOf: (node: ReactElement) => unknown, fields: readonly AppPartField[]): [id: string, node: ReactNode][] {
  const nodes = byIds(nodesOf(row), (node) => node, idOf)
  return inOrder([...nodes.keys()], fields).map((id) => [id, nodes.get(id)])
}

/** U5: an input (or what stands between them) with the part of the row it takes on the page; `grid`: it stands in a grid there. */
type Cell = { node: ReactNode; share: Share; grid: boolean; inner: boolean }

/** The part of the row it takes: on the element it draws, or on one around it. */
function inCell({ node, share, grid }: Cell, key: string): ReactNode {
  if (isValidElement<ComponentProps<typeof PageItem>>(node) && node.type === PageItem) {
    const { children } = node.props
    const drawn = (...own: Parameters<Extract<typeof children, (...own: never[]) => unknown>>) => (typeof children === 'function' ? children(...own) : children)
    const isOne = (item: ReactNode): item is ReactElement<{ className?: string; style?: CSSProperties }> => isValidElement(item) && typeof item.type === 'string'
    if (isOne(drawn((words) => words, (help) => help))) {
      return cloneElement(node, {
        children: (words, help) => {
          const item = drawn(words, help)
          return isOne(item) ? cloneElement(item, { className: cn(item.props.className, 'b-app-cell'), style: { ...item.props.style, ...shareStyle(share) } }) : item
        },
      })
    }
  }
  return (
    <div key={isValidElement(node) ? node.key : key} className={cn('b-app-cell', grid ? 'grid' : 'flex flex-col')} style={shareStyle(share)}>
      {node}
    </div>
  )
}

/** The inputs of a row, those of the rows in it too. */
function cellsOf(row: ReactNode, look: string | undefined, share: Share = WHOLE, within = ''): Cell[] {
  const nodes = nodesOf(row, within)
  const grid = /(^|\s)grid(\s|$)/.test(look ?? '')
  return nodes.flatMap((node) => {
    const own = shareIn(share, look, nodes.length, isValidElement(node) ? lookOf(node) : undefined)
    if (!isValidElement<ComponentProps<typeof PageFields>>(node) || node.type !== PageFields) return [{ node, share: own, grid, inner: within !== '' }]
    return cellsOf(node.props.children, node.props.className, own, `${node.key}/`)
  })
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

/** `PageItem`, `FormField` and other components that mark themselves say which of their properties is the id. */
const itemId = (node: ReactElement) => {
  const prop = (node.type as { itemProp?: string }).itemProp
  return prop === undefined ? null : (node.props as Record<string, unknown>)[prop]
}
const columnId = (node: ReactElement) => (node.props as { column?: string }).column

/** U5: a row with a cell across several columns: it takes the longest run of them that shows, and what is left of them stays empty. */
function totalRow(nodes: readonly ReactNode[], fields: readonly AppPartField[]): ReactNode[] {
  const across = (node: ReactNode) => (isValidElement<ComponentProps<typeof TableCell>>(node) ? node.props.columns : undefined)
  const cells = new Map(nodes.flatMap((node, i) => (across(node) ?? [(isValidElement(node) && columnId(node)) || `~${i}`]).map((id) => [id, node] as const)))
  const shown = inOrder([...cells.keys()], fields).filter((id) => !fields.some((field) => field.id === id && field.hidden))
  const runs = shown.reduce<{ node: ReactNode; of: number }[]>((all, id) => {
    const node = cells.get(id)
    const last = all.at(-1)
    if (last?.node === node) last!.of++
    else all.push({ node, of: 1 })
    return all
  }, [])
  const longest = new Map<ReactNode, { of: number }>()
  for (const run of runs) if ((longest.get(run.node)?.of ?? 0) < run.of) longest.set(run.node, run)
  return runs.map((run, i) => {
    if (!across(run.node) || !isValidElement<ComponentProps<typeof TableCell>>(run.node)) return run.node
    return longest.get(run.node) === run ? cloneElement(run.node, { colSpan: run.of }) : <TableCell key={`~${i}`} colSpan={run.of} />
  })
}

/** The part as a design has it. */
export function designedView(part: AppPartDefinition, stored: unknown, canvas: boolean): PartView {
  const fields = designedFields(part, stored)
  const byId = new Map(fields.map((field) => [field.id, field]))
  // Asked of the design, not of what shows at the moment: an input that comes and goes must not build the others anew.
  const moved = Object.keys(part.fields ?? {}).some((id, i) => fields[i]?.id !== id)
  const sized = fields.some((field) => field.span)
  const ownWords = (id: string) => byId.get(id)?.label.trim() ?? ''
  /** Words alone: they can be clicked on the canvas. */
  const clickable = (id: string, words: ReactNode) =>
    canvas && words ? (
      <span data-builder-item={id} className="inline-flex max-w-full">
        {words}
      </span>
    ) : (
      words
    )
  const text = (id: string, standard: ReactNode) => (byId.has(id) ? clickable(id, ownWords(id) || standard) : standard)

  return {
    head: {
      // A live title (an order's number) has no field: it stays the page's own.
      title: (standard) => text('title', standard),
      description: (standard) => (byId.get('description')?.hidden ? null : text('description', standard)),
    },
    items: (row) => arranged(row, itemId, fields).map(([, node]) => node),
    fields: (row, look) => {
      const cells = byIds(cellsOf(row, look), (cell) => cell.node, itemId)
      const ids = [...cells.keys()]
      // One that goes to another row, or takes more or less of its own: the page's rows give way to a grid.
      if (!sized && !(moved && [...cells.values()].some((cell) => cell.inner))) {
        return { row: arranged(row, itemId, fields).map(([, node]) => node), look: ids.some((id) => byId.get(id)?.hidden) ? cn(look, 'b-app-row') : look }
      }
      return {
        look: cn(look, 'b-app-cells'),
        row: inOrder(ids, fields).map((id) => {
          const cell = cells.get(id)!
          const own = byId.get(id)?.span
          return inCell(own ? { ...cell, share: chosen(own) } : cell, id)
        }),
      }
    },
    words: (id, standard) => ownWords(id) || standard,
    item: (id, draw, stays) => {
      const field = byId.get(id)
      // An input the design leaves out shows when it has an error: nobody could save otherwise.
      if (field?.hidden && !stays) return null
      const node = draw((standard) => ownWords(id) || standard, (standard) => field?.help?.trim() || standard)
      if (!canvas || !field) return node
      return typeof node === 'string' ? clickable(id, node) : <CanvasItem id={id}>{node}</CanvasItem>
    },
    cells: (row) => {
      const nodes = nodesOf(row)
      if (nodes.some((node) => isValidElement<ComponentProps<typeof TableCell>>(node) && node.props.columns)) return totalRow(nodes, fields)
      const cells = arranged(row, columnId, fields)
      // A row of another table (details under a line, a dialog's), or one cell across them all.
      if (!cells.some(([id]) => byId.has(id))) return row
      return cells.map(([id, node]) => {
        const field = byId.get(id)
        if (field?.hidden) return null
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
