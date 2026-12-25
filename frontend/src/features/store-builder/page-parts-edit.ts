import { elementMeta } from '@/storefront/builder/registry'
import { isPagePartType, isPostPartType, NOT_FOUND_PART_TYPES, pagePartTemplate, POST_PART_TYPES, type PagePartType } from '@/storefront/builder/templates/page-parts'
import type { StoreTemplateKey } from '@/storefront/builder/templates/types'
import type { BuilderContent, Column, Element } from '@/storefront/builder/types'
import { elementOfType } from './checkout-fields-edit'
import { collectIds, findNode, newId, setNode, type DropTarget } from './tree'

/*
 * PP1 (pure): the blog post page's one post, and the "page not found" page's one message, taken
 * apart into their own parts, one under another as they were, so each can be moved, sized, styled,
 * reworded, removed and added back.
 */

/** The whole of each page and the part the editor lands on after taking it apart. */
const WHOLES: Partial<Record<StoreTemplateKey, { whole: string; main: PagePartType }>> = {
  blog_post: { whole: 'blog_post_body', main: 'post_content' },
  not_found: { whole: 'not_found_message', main: 'not_found_text' },
}

/**
 * The room the whole kept around and between its blocks, as each part's own spacing (the column
 * adds 16px between two parts), so the page looks as it did and every gap can now be changed.
 */
const ROOM_ABOVE: Record<PagePartType, number> = {
  post_header: 40,
  post_cover: 16,
  post_content: 16,
  post_share: 24,
  post_navigation: 24,
  post_related: 32,
  not_found_text: 48,
  not_found_search: 8,
  not_found_links: 8,
}
/** Below the last part of the page. */
const ROOM_BELOW = 48
const isEmpty = (value: unknown) => typeof value !== 'object' || value === null || Object.keys(value).length === 0
const isObj = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A part's look with that room: a look that sets its own padding keeps it. */
function withRoom(style: unknown, type: PagePartType, last: boolean): unknown {
  const padding = { top: `${ROOM_ABOVE[type]}px`, ...(last ? { bottom: `${ROOM_BELOW}px` } : {}) }
  const own = isObj(style) ? style : {}
  const base = isObj(own.base) ? own.base : {}
  const spacing = isObj(base.spacing) ? base.spacing : {}
  if (!isEmpty(spacing.padding)) return style
  return { ...own, base: { ...base, spacing: { ...spacing, padding } } }
}

/** The own words of the message that go to its heading part, with their Bangla. */
const MESSAGE_WORDS = ['heading', 'text'] as const

/**
 * The whole post or message `id` replaced by its parts; `id` of the result: the post's text or the
 * message's heading (null: nothing changed). What the whole leaves out (cover, share buttons,
 * related posts, search, buttons) stays out, except `include`. Its look goes to that main part; the
 * room it kept around its blocks becomes the parts' own spacing.
 */
export function splitPageWhole(content: BuilderContent, id: string, include: PagePartType | null = null): { content: BuilderContent; id: string | null } {
  const info = findNode(content, id)
  if (info?.kind !== 'element' || !info.parentId) return { content, id: null }
  const type = info.node.type as string
  if (type !== 'blog_post_body' && type !== 'not_found_message') return { content, id: null }
  const parent = findNode(content, info.parentId)
  if (parent?.kind !== 'column') return { content, id: null }
  const body = info.node as Element
  const column = parent.node as Column
  const p = body.props as Record<string, unknown>
  const taken = collectIds(content)
  // Who sees the whole and when stays with every part of it.
  const part = (partType: PagePartType, props: Record<string, unknown> = {}, extra: { style?: unknown; translations?: unknown } = {}): Element =>
    ({
      id: newId('e', taken),
      type: partType,
      props: { ...structuredClone(elementMeta(partType)!.props), ...props },
      style: extra.style ?? {},
      visibility: body.visibility ?? { desktop: true, tablet: true, mobile: true },
      hidden: body.hidden === true,
      schedule: body.schedule ?? null,
      translations: extra.translations ?? {},
    }) as unknown as Element
  const wanted = (partType: PagePartType, on: boolean) => on || include === partType

  let parts: Element[]
  let main: Element
  if (type === 'blog_post_body') {
    const meta = p.show_meta !== false
    main = part('post_content', {}, { style: body.style ?? {} })
    parts = [
      part('post_header', { show_category: meta, show_meta: meta }),
      ...(wanted('post_cover', p.show_cover !== false) ? [part('post_cover')] : []),
      main,
      ...(wanted('post_share', p.show_share !== false) ? [part('post_share')] : []),
      part('post_navigation'),
      ...(wanted('post_related', p.show_related !== false) ? [part('post_related')] : []),
    ]
  } else {
    const words = Object.fromEntries(MESSAGE_WORDS.map((key) => [key, typeof p[key] === 'string' ? p[key] : '']))
    const translations = Object.fromEntries(
      Object.entries((body.translations ?? {}) as Record<string, Record<string, string>>)
        .map(([locale, texts]) => [locale, Object.fromEntries(MESSAGE_WORDS.flatMap((key) => (typeof texts?.[key] === 'string' ? [[key, texts[key]]] : [])))] as const)
        .filter(([, texts]) => Object.keys(texts).length > 0),
    )
    main = part('not_found_text', words, { style: body.style ?? {}, translations })
    parts = [main, ...(wanted('not_found_search', p.show_search !== false) ? [part('not_found_search')] : []), ...(wanted('not_found_links', p.show_links !== false) ? [part('not_found_links')] : [])]
  }
  // The whole's own look stays on the main part; every part gets the room the whole kept (its own padding wins).
  const spaced = parts.map((element, index) => ({ ...element, style: withRoom(element.style, element.type as PagePartType, index === parts.length - 1) }) as Element)
  return { content: setNode(content, { ...column, elements: column.elements.flatMap((element) => (element.id === id ? spaced : [element])) }), id: main.id }
}

/** The page's one post or message as its parts, with the wanted one (added when the whole leaves it out). */
export function openPageParts(content: BuilderContent, template: StoreTemplateKey | null, item: string | null): { content: BuilderContent; id: string } | null {
  const page = template ? WHOLES[template] : undefined
  if (!page) return null
  const body = elementOfType(content, page.whole)
  const wanted = isPagePartType(item) && pagePartTemplate(item) === template ? item : null
  const split = body && splitPageWhole(content, body.id, wanted)
  if (!split?.id) return null
  return { content: split.content, id: (wanted && elementOfType(split.content, wanted)?.id) || split.id }
}

/**
 * Where a part missing from a page made of parts belongs (the page check's "Add it"): after the
 * nearest part that comes before it in the standard page, else before the nearest one after it
 * (null: no part to go by — the usual place).
 */
export function naturalPartTarget(content: BuilderContent, type: string): DropTarget | null {
  if (!isPagePartType(type)) return null
  const order: readonly PagePartType[] = isPostPartType(type) ? POST_PART_TYPES : NOT_FOUND_PART_TYPES
  const at = order.indexOf(type)
  const placeOf = (other: PagePartType) => {
    const element = elementOfType(content, other)
    const info = element ? findNode(content, element.id) : null
    return info?.kind === 'element' && info.parentId ? { columnId: info.parentId, index: info.index } : null
  }
  for (const before of order.slice(0, at).reverse()) {
    const place = placeOf(before)
    if (place) return { kind: 'column', columnId: place.columnId, index: place.index + 1 }
  }
  for (const after of order.slice(at + 1)) {
    const place = placeOf(after)
    if (place) return { kind: 'column', columnId: place.columnId, index: place.index }
  }
  return null
}
