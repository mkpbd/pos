import { MENU_LOCATIONS, type MenuItemNode, type MenuItemType, type MenuLocation } from '@/features/storefront/api'
import type { TranslationsMap } from '@/features/translations/translations'
import { translate } from '@/i18n/use-i18n'

/**
 * Pure operations for the menu tree editor. Nodes are addressed by their index path
 * from the root ([2, 0] = first child of the third top-level item). Every operation
 * returns a new tree. `key` identifies nodes for React only and is never sent.
 */
export const MAX_MENU_DEPTH = 3
export const MAX_MENU_ITEMS = 200
export const MENU_LABEL_MAX = 80

export type EditorNode = Omit<MenuItemNode, 'id' | 'type' | 'url' | 'target_id' | 'children' | 'translations'> & {
  key: string
  type: MenuItemType
  /** Bangla label (E12b); "" shows the English label. */
  bn_label: string
  /** The Bangla label as loaded, so clearing it is still sent. */
  bn_saved: string
  /** Custom links; kept while the item points at a page, category or brand so switching back loses nothing. */
  url: string
  target_id: string | null
  children: EditorNode[]
}
export type NodePath = number[]

let sequence = 0
const nextKey = () => `n${++sequence}`

export function emptyNode(): EditorNode {
  return { key: nextKey(), type: 'custom', label: '', bn_label: '', bn_saved: '', url: '', target_id: null, open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, children: [] }
}

function bnLabelOf(translations: TranslationsMap): string {
  const label = translations?.bn?.label
  return typeof label === 'string' ? label : ''
}

export function fromApi(items: MenuItemNode[]): EditorNode[] {
  return items.map((i) => ({
    key: nextKey(),
    type: i.type ?? 'custom',
    label: i.label,
    bn_label: bnLabelOf(i.translations as TranslationsMap),
    bn_saved: bnLabelOf(i.translations as TranslationsMap),
    url: i.url ?? '',
    target_id: i.target_id ?? null,
    open_in_new_tab: i.open_in_new_tab,
    is_visible: i.is_visible,
    is_mega: i.is_mega,
    mega_columns: i.mega_columns,
    image_media_id: i.image_media_id,
    children: fromApi(i.children),
  }))
}

/** The PUT payload: mega fields only on mega items, a URL or a page per type, trimmed text. */
export function toApi(nodes: EditorNode[]): MenuItemNode[] {
  return nodes.map((n) => ({
    type: n.type,
    label: n.label.trim(),
    url: n.type === 'custom' ? n.url.trim() : null,
    target_id: hasTarget(n.type) ? n.target_id : null,
    open_in_new_tab: n.open_in_new_tab,
    is_visible: n.is_visible,
    is_mega: n.is_mega,
    mega_columns: n.is_mega ? (n.mega_columns ?? 4) : null,
    image_media_id: n.is_mega ? n.image_media_id : null,
    ...(n.bn_label.trim() || n.bn_saved ? { translations: { bn: { label: n.bn_label.trim() } } } : {}),
    children: toApi(n.children),
  }))
}

export function countNodes(nodes: EditorNode[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countNodes(n.children), 0)
}

export function nodeAt(nodes: EditorNode[], path: NodePath): EditorNode | undefined {
  let current: EditorNode | undefined
  let level = nodes
  for (const index of path) {
    current = level[index]
    if (!current) return undefined
    level = current.children
  }
  return current
}

/** Applies `change` to the children list at `parentPath` ([] = top level). */
function withSiblings(nodes: EditorNode[], parentPath: NodePath, change: (siblings: EditorNode[]) => EditorNode[]): EditorNode[] {
  if (parentPath.length === 0) return change(nodes)
  const [head, ...rest] = parentPath
  return nodes.map((n, i) => (i === head ? { ...n, children: withSiblings(n.children, rest, change) } : n))
}

/** Appends a new item at the top level (parentPath = []) or under the item at parentPath. */
export function addNode(nodes: EditorNode[], parentPath: NodePath, node: EditorNode = emptyNode()): EditorNode[] {
  if (parentPath.length >= MAX_MENU_DEPTH) return nodes
  return withSiblings(nodes, parentPath, (siblings) => [...siblings, node])
}

export function removeNode(nodes: EditorNode[], path: NodePath): EditorNode[] {
  const index = path.at(-1) ?? 0
  return withSiblings(nodes, path.slice(0, -1), (siblings) => siblings.filter((_, i) => i !== index))
}

/** Moves an item up (-1) or down (+1) among its siblings; no-op at the edges. */
export function moveNode(nodes: EditorNode[], path: NodePath, direction: -1 | 1): EditorNode[] {
  const index = path.at(-1) ?? 0
  return withSiblings(nodes, path.slice(0, -1), (siblings) => {
    const target = index + direction
    if (target < 0 || target >= siblings.length) return siblings
    const copy = [...siblings]
    const [moved] = copy.splice(index, 1)
    if (moved) copy.splice(target, 0, moved)
    return copy
  })
}

/** Why a move is refused: into itself or its own sub items, deeper than MAX_MENU_DEPTH, nowhere to go, or no change. */
export type MoveRefusal = 'self' | 'depth' | 'first' | 'top' | 'missing' | 'same'
export type MoveResult = { ok: true; nodes: EditorNode[]; megaCleared: boolean } | { ok: false; reason: MoveRefusal }
/** Where a node goes: `index` among the children of `parent`, both counted in the tree before the move. */
export type MoveTarget = { parent: NodePath; index: number }

/** Levels the node spans with its sub items (a leaf is 1). */
export function subtreeDepth(node: EditorNode): number {
  return 1 + Math.max(0, ...node.children.map(subtreeDepth))
}

const startsWith = (path: NodePath, prefix: NodePath) => prefix.length <= path.length && prefix.every((v, i) => path[i] === v)
const samePath = (a: NodePath, b: NodePath) => a.length === b.length && startsWith(a, b)

/**
 * Moves the node at `from` with its sub items. Refuses moves into itself, past MAX_MENU_DEPTH and
 * no-ops. A mega top-level item moved below the top level stops being mega (`megaCleared`).
 */
export function moveNodeTo(nodes: EditorNode[], from: NodePath, to: MoveTarget): MoveResult {
  const node = nodeAt(nodes, from)
  const siblings = to.parent.length === 0 ? nodes : nodeAt(nodes, to.parent)?.children
  if (!node || from.length === 0 || !siblings || to.index < 0 || to.index > siblings.length) return { ok: false, reason: 'missing' }
  if (startsWith(to.parent, from)) return { ok: false, reason: 'self' }
  const fromParent = from.slice(0, -1)
  const fromIndex = from[from.length - 1]!
  const sameParent = samePath(fromParent, to.parent)
  if (sameParent && (to.index === fromIndex || to.index === fromIndex + 1)) return { ok: false, reason: 'same' }
  if (to.parent.length + subtreeDepth(node) > MAX_MENU_DEPTH) return { ok: false, reason: 'depth' }

  // Paths after `from` is taken out: a later sibling of `from` (or one of its ancestors) moves up one.
  const level = fromParent.length
  const parent = to.parent.length > level && startsWith(to.parent, fromParent) && to.parent[level]! > fromIndex ? to.parent.map((v, i) => (i === level ? v - 1 : v)) : to.parent
  const index = sameParent && to.index > fromIndex ? to.index - 1 : to.index
  const megaCleared = node.is_mega && to.parent.length > 0
  const moved = megaCleared ? { ...node, is_mega: false, mega_columns: null, image_media_id: null } : node
  const result = withSiblings(removeNode(nodes, from), parent, (list) => [...list.slice(0, index), moved, ...list.slice(index)])
  return { ok: true, nodes: result, megaCleared }
}

/** Makes the node the last sub item of the item above it. */
export function indentNode(nodes: EditorNode[], path: NodePath): MoveResult {
  const index = path[path.length - 1] ?? 0
  if (index === 0) return { ok: false, reason: 'first' }
  const above = [...path.slice(0, -1), index - 1]
  return moveNodeTo(nodes, path, { parent: above, index: nodeAt(nodes, above)?.children.length ?? 0 })
}

/** Moves a sub item out, right after its parent. */
export function outdentNode(nodes: EditorNode[], path: NodePath): MoveResult {
  if (path.length < 2) return { ok: false, reason: 'top' }
  return moveNodeTo(nodes, path, { parent: path.slice(0, -2), index: path[path.length - 2]! + 1 })
}

/** The path of the node with this key, if it is in the tree. */
export function pathOf(nodes: EditorNode[], key: string, parent: NodePath = []): NodePath | null {
  for (const [i, n] of nodes.entries()) {
    if (n.key === key) return [...parent, i]
    const inner = pathOf(n.children, key, [...parent, i])
    if (inner) return inner
  }
  return null
}

type Row = { path: NodePath; depth: number }
function flatten(nodes: EditorNode[], parent: NodePath = []): Row[] {
  return nodes.flatMap((n, i) => [{ path: [...parent, i], depth: parent.length }, ...flatten(n.children, [...parent, i])])
}

/**
 * Drag projection (like Layers): the dragged node goes before or after the item under the pointer,
 * at the depth the horizontal drag offset asks for (`depthDelta` levels), within what the items
 * around the gap allow. Returns the move target and the depth for the drop line.
 */
export function projectDrop(nodes: EditorNode[], from: NodePath, over: NodePath, after: boolean, depthDelta: number): (MoveTarget & { depth: number }) | null {
  const node = nodeAt(nodes, from)
  if (!node) return null
  const all = flatten(nodes)
  const rows = all.filter((r) => !startsWith(r.path, from))
  let gap: number
  if (startsWith(over, from)) gap = all.findIndex((r) => samePath(r.path, from))
  else {
    const i = rows.findIndex((r) => samePath(r.path, over))
    if (i < 0) return null
    gap = after ? i + 1 : i
  }
  const prev = rows[gap - 1]
  const next = rows[gap]
  const min = next ? next.depth : 0
  const max = Math.min(prev ? prev.depth + 1 : 0, MAX_MENU_DEPTH - subtreeDepth(node))
  const depth = Math.max(min, Math.min(Math.max(min, max), from.length - 1 + depthDelta))
  return placeAt(rows, gap, depth)
}

/** The move target of a gap among the drawn rows at a depth: the parent one level up and the index after the nearest sibling above. */
function placeAt(rows: Row[], gap: number, depth: number): MoveTarget & { depth: number } {
  let parent: NodePath = []
  let index = 0
  for (let i = gap - 1; i >= 0; i -= 1) {
    const row = rows[i]!
    if (row.depth === depth && index === 0) index = row.path[row.path.length - 1]! + 1
    if (row.depth < depth) {
      parent = row.path
      break
    }
  }
  return { parent, index, depth }
}

/**
 * MB: where a new item from the "Add to menu" palette goes: before or after the item under the
 * pointer (`over`; null = the empty menu), at its depth plus `depthDelta` levels, within what the
 * items around the gap allow. Unlike a move it is not held below the third level: asking for a
 * fourth level gives that depth, and `insertNode` refuses it (the drop line turns red and says why).
 */
export function projectInsert(nodes: EditorNode[], over: NodePath | null, after: boolean, depthDelta: number): (MoveTarget & { depth: number }) | null {
  if (over === null) return nodes.length === 0 ? { parent: [], index: 0, depth: 0 } : null
  const rows = flatten(nodes)
  const i = rows.findIndex((r) => samePath(r.path, over))
  if (i < 0) return null
  const gap = after ? i + 1 : i
  const prev = rows[gap - 1]
  const next = rows[gap]
  const min = next ? next.depth : 0
  const max = Math.max(min, prev ? prev.depth + 1 : 0)
  return placeAt(rows, gap, Math.max(min, Math.min(max, over.length - 1 + depthDelta)))
}

/** MB: puts a new node (with its sub items) at `to`; refuses a place past MAX_MENU_DEPTH or one that does not exist. */
export function insertNode(nodes: EditorNode[], to: MoveTarget, node: EditorNode): MoveResult {
  const siblings = to.parent.length === 0 ? nodes : nodeAt(nodes, to.parent)?.children
  if (!siblings || to.index < 0 || to.index > siblings.length) return { ok: false, reason: 'missing' }
  if (to.parent.length + subtreeDepth(node) > MAX_MENU_DEPTH) return { ok: false, reason: 'depth' }
  const placed = node.is_mega && to.parent.length > 0 ? { ...node, is_mega: false, mega_columns: null, image_media_id: null } : node
  return { ok: true, nodes: withSiblings(nodes, to.parent, (list) => [...list.slice(0, to.index), placed, ...list.slice(to.index)]), megaCleared: false }
}

/**
 * MB: an entry of the "Add to menu" palette: what a new item links to and its labels, as picking
 * that link in an item's link select sets it (pages, categories, brands and blog items keep their
 * record id; builder landing pages are site paths).
 */
export type MenuEntry = {
  /** Unique within the palette (`page:<id>`, `landing:<path>`, …). */
  key: string
  type: MenuItemType
  target_id: string | null
  url: string
  label: string
  /** Bangla label, when the record has one. */
  bn_label?: string
}

/** A new menu item for a palette entry (labels cut to the label limit). */
export function nodeFromEntry(entry: MenuEntry): EditorNode {
  return {
    ...emptyNode(),
    type: entry.type,
    target_id: hasTarget(entry.type) ? entry.target_id : null,
    url: entry.type === 'custom' ? entry.url : '',
    label: entry.label.trim().slice(0, MENU_LABEL_MAX),
    bn_label: (entry.bn_label ?? '').trim().slice(0, MENU_LABEL_MAX),
  }
}

export function updateNode(nodes: EditorNode[], path: NodePath, patch: Partial<Omit<EditorNode, 'key' | 'children'>>): EditorNode[] {
  const index = path.at(-1) ?? 0
  return withSiblings(nodes, path.slice(0, -1), (siblings) => siblings.map((n, i) => (i === index ? { ...n, ...patch } : n)))
}

/** The API's error key prefix for a node: [1, 0] → "items.1.children.0". */
export function errorKey(path: NodePath): string {
  return `items.${path.join('.children.')}`
}

/** Mirrors the API's link rule: a site path "/sale" or an absolute http(s) URL. */
export function isSafeLink(link: string): boolean {
  const value = link.trim()
  if (!value || value.length > 255 || /\s/.test(value)) return false
  if (value.startsWith('/')) return !value.startsWith('//') && !value.includes('\\')
  return /^https?:\/\/[^/\s]+/i.test(value)
}

/**
 * Client-side checks before saving, keyed like the API's validation errors
 * ("items.0.children.1.url").
 */
export function validateTree(nodes: EditorNode[], allowsMega: boolean): Record<string, string> {
  const errors: Record<string, string> = {}
  const walk = (level: EditorNode[], parent: NodePath) =>
    level.forEach((n, i) => {
      const path = [...parent, i]
      const key = errorKey(path)
      if (!n.label.trim()) errors[`${key}.label`] = translate('storeAdmin.check.label')
      else if (n.label.trim().length > MENU_LABEL_MAX) errors[`${key}.label`] = translate('storeAdmin.check.maxChars', { max: MENU_LABEL_MAX })
      if (n.bn_label.trim().length > MENU_LABEL_MAX) errors[`${key}.translations.bn.label`] = translate('storeAdmin.check.maxChars', { max: MENU_LABEL_MAX })
      if (hasTarget(n.type)) {
        if (!n.target_id) errors[`${key}.target_id`] = translate(`storeAdmin.menuTree.check.${n.type}`)
      } else if (n.type === 'custom' && !isSafeLink(n.url)) errors[`${key}.url`] = translate('storeAdmin.check.linkSale')
      if (n.is_mega && (path.length > 1 || !allowsMega)) errors[`${key}.is_mega`] = translate('storeAdmin.menuTree.check.mega')
      walk(n.children, path)
    })
  walk(nodes, [])
  return errors
}

const TARGET_TYPES = ['page', 'category', 'brand', 'blog_category', 'blog_post'] as const
export type TargetType = (typeof TARGET_TYPES)[number]

/** "Choose a page" (a target type's picker placeholder) in the admin's language. */
export const chooseTarget = (type: TargetType) => translate(`storeAdmin.menuTree.choose.${type}`)

/** Link-type select value of the blog index item, which links no record. */
export const BLOG_INDEX = 'blog'

/** Whether items of this type link one record (`target_id`); custom links and the blog index do not. */
export function hasTarget(type: MenuItemType): type is TargetType {
  return (TARGET_TYPES as readonly string[]).includes(type)
}

/** Link-type select values encode the target kind with its id: "category:<uuid>". */
export function encodeTarget(type: TargetType, id: string): string {
  return `${type}:${id}`
}

export function decodeTarget(value: string): { type: TargetType; id: string } | null {
  const [type = '', ...rest] = value.split(':')
  const id = rest.join(':')
  return (TARGET_TYPES as readonly string[]).includes(type) && id ? { type: type as TargetType, id } : null
}

/** MB: the places a new menu may take (one menu each), the footer columns first when `footerFirst`. */
export function freeMenuLocations(used: readonly MenuLocation[], footerFirst: boolean): MenuLocation[] {
  const footers = MENU_LOCATIONS.filter((l) => l.startsWith('footer'))
  const others = MENU_LOCATIONS.filter((l) => !l.startsWith('footer'))
  return (footerFirst ? [...footers, ...others] : [...others, ...footers]).filter((l) => !used.includes(l))
}
