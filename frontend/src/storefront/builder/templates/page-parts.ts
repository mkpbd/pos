/*
 * PP1: the blog post page's and the "page not found" page's own parts — each block of the
 * standard page as an element of its own (only in `template:blog_post` / `template:not_found`),
 * instead of the whole of it in one piece (`blog_post_body`, `not_found_message`), so a design
 * can move, style, reword and leave out each of them. One place for their shapes; the server
 * (ElementRegistry::POST, ::NOT_FOUND) defines the same.
 */

export const POST_PART_TYPES = ['post_header', 'post_cover', 'post_content', 'post_share', 'post_navigation', 'post_related'] as const
export type PostPartType = (typeof POST_PART_TYPES)[number]
/** The post's own text: a post page made of parts needs it. */
export const POST_REQUIRED_PARTS = ['post_content'] as const satisfies readonly PostPartType[]

export const NOT_FOUND_PART_TYPES = ['not_found_text', 'not_found_search', 'not_found_links'] as const
export type NotFoundPartType = (typeof NOT_FOUND_PART_TYPES)[number]
/** What says the page was not found (the page's main heading). */
export const NOT_FOUND_REQUIRED_PARTS = ['not_found_text'] as const satisfies readonly NotFoundPartType[]

export const PAGE_PART_TYPES = [...POST_PART_TYPES, ...NOT_FOUND_PART_TYPES] as const
export type PagePartType = (typeof PAGE_PART_TYPES)[number]

export function isPostPartType(type: unknown): type is PostPartType {
  return (POST_PART_TYPES as readonly unknown[]).includes(type)
}
export function isNotFoundPartType(type: unknown): type is NotFoundPartType {
  return (NOT_FOUND_PART_TYPES as readonly unknown[]).includes(type)
}
export function isPagePartType(type: unknown): type is PagePartType {
  return isPostPartType(type) || isNotFoundPartType(type)
}

/** The store page a part belongs to. */
export const pagePartTemplate = (type: PagePartType): 'blog_post' | 'not_found' => (isPostPartType(type) ? 'blog_post' : 'not_found')
/** The element group of a part (the Add panel's heading). */
export const pagePartGroup = (type: PagePartType): 'post' | 'not_found' => (isPostPartType(type) ? 'post' : 'not_found')

export type PostHeaderProps = { show_breadcrumbs: boolean; show_category: boolean; show_title: boolean; show_meta: boolean }
export type PostNavigationProps = { show_filed: boolean; show_adjacent: boolean }
/** title ✱ ≤ 80 ('' = the standard heading). */
export type PostRelatedProps = { title: string }
/** heading ✱ ≤ 120, text ✱ ≤ 400 ('' = the standard heading, no text). */
export type NotFoundTextProps = { show_code: boolean; heading: string; text: string }
/** shop_label, home_label ✱ ≤ 40 ('' = the standard words). */
export type NotFoundLinksProps = { show_shop: boolean; shop_label: string; show_home: boolean; home_label: string }
export type NoProps = Record<string, never>

/** The translatable texts of each part with their longest length. */
export const PAGE_PART_TEXT_LIMITS: Record<PagePartType, Record<string, number>> = {
  post_header: {},
  post_cover: {},
  post_content: {},
  post_share: {},
  post_navigation: {},
  post_related: { title: 80 },
  not_found_text: { heading: 120, text: 400 },
  not_found_search: {},
  not_found_links: { shop_label: 40, home_label: 40 },
}

/** Each part as a new design has it (the server's defaults). */
export const PAGE_PART_DEFAULTS: Record<PagePartType, Record<string, unknown>> = {
  post_header: { show_breadcrumbs: true, show_category: true, show_title: true, show_meta: true },
  post_cover: {},
  post_content: {},
  post_share: {},
  post_navigation: { show_filed: true, show_adjacent: true },
  post_related: { title: '' },
  not_found_text: { show_code: true, heading: '', text: '' },
  not_found_search: {},
  not_found_links: { show_shop: true, shop_label: '', show_home: true, home_label: '' },
}
