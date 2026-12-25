import type { BuilderContent, BuilderNode, Column } from '@/storefront/builder/types'
import { orderedIds } from '@/storefront/builder/device-order'
import { globalRefOf } from './global-sections'
import { ancestors, findNode, setNode, walk } from './tree'

/*
 * U3 (pure): the name people give an item and its lock (`name`, `locked` on a section, column or
 * element; a global section keeps its own title and is edited in its own page). Both are the
 * editor's own: published pages never carry them. A locked item, with everything in it, can be
 * looked at and copied, not changed, moved, hidden or deleted until it is unlocked. The store
 * checks every edit with `lockRefusal`; it helps against slips, it is no permission.
 */

/** The server's BuilderDocumentSchema::NAME_MAX. */
export const NAME_MAX = 60

type Marked = BuilderNode & { name?: string; locked?: boolean }

/** The name people gave the item (null: none, it goes by what it is). */
export function ownName(node: BuilderNode): string | null {
  const name = (node as Marked).name
  return typeof name === 'string' && name.trim() !== '' ? name : null
}

export const isLocked = (node: BuilderNode): boolean => (node as Marked).locked === true

/** Names and locks go on everything but a reference to a global section. */
export const canMark = (node: BuilderNode): boolean => globalRefOf(node) === null

/** Gives the item a name (blank: back to the automatic one). */
export function setName(content: BuilderContent, id: string, name: string): BuilderContent {
  const node = findNode(content, id)?.node as Marked | undefined
  if (!node || !canMark(node)) return content
  const { name: _old, ...rest } = node
  // Whole characters, as the server counts them (half an emoji can't be saved).
  const next = [...name.trim()].slice(0, NAME_MAX).join('').trim()
  return setNode(content, (next ? { ...rest, name: next } : rest) as BuilderNode)
}

export function setLocked(content: BuilderContent, ids: readonly string[], locked: boolean): BuilderContent {
  return ids.reduce((next, id) => {
    const node = findNode(next, id)?.node as Marked | undefined
    if (!node || !canMark(node) || isLocked(node) === locked) return next
    const { locked: _old, ...rest } = node
    return setNode(next, (locked ? { ...rest, locked: true } : rest) as BuilderNode)
  }, content)
}

/** The locked item `id` is or is in, the outermost one (null: free to change). */
export function lockOf(content: BuilderContent, id: string | null | undefined): string | null {
  if (!id) return null
  return [...ancestors(content, id), id].find((at) => {
    const node = findNode(content, at)?.node
    return node !== undefined && isLocked(node)
  }) ?? null
}

type Held = { node: BuilderNode; parentId: string | null }

function lockedNodes(content: BuilderContent): Held[] {
  const found: Held[] = []
  walk(content, (node, info) => {
    if (isLocked(node)) found.push({ node, parentId: info.parentId })
  })
  return found
}

/** What the lock holds, as text: the item without its own lock. */
const heldValue = (node: BuilderNode) => JSON.stringify({ ...node, locked: undefined })

/** The order tablets and phones show the elements of the item's columns in. */
function heldOrder(content: BuilderContent, node: BuilderNode): string {
  const columnsIn = (at: BuilderNode): Column[] => (at.type === 'column' ? [at as Column, ...(at as Column).elements.flatMap(columnsIn)] : 'columns' in at ? (at.columns as Column[]).flatMap(columnsIn) : [])
  return JSON.stringify(columnsIn(node).map((column) => (['tablet', 'mobile'] as const).map((device) => orderedIds(column.id, column.elements.map((element) => element.id), content.device_order, device))))
}

/** The locked item an edit would change, move elsewhere or remove (null: the edit touches none). */
export function lockRefusal(before: BuilderContent, after: BuilderContent): string | null {
  const locked = lockedNodes(before)
  if (locked.length === 0) return null
  const now = new Map<string, Held>()
  walk(after, (node, info) => {
    now.set(node.id, { node, parentId: info.parentId })
  })
  for (const { node, parentId } of locked) {
    const next = now.get(node.id)
    if (!next || next.parentId !== parentId) return node.id
    if (next.node !== node && heldValue(next.node) !== heldValue(node)) return node.id
    if (before.device_order !== after.device_order && heldOrder(before, node) !== heldOrder(after, node)) return node.id
  }
  return null
}

/** An edit of the whole page (translations, a motion theme) with the locked items put back as they were. */
export function keepLocked(before: BuilderContent, after: BuilderContent): BuilderContent {
  return lockedNodes(before).reduce((next, { node }) => setNode(next, node), after)
}
