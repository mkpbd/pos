import type { MenuItemNode, MenuItemType } from '@/features/storefront/api'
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
