import type { WrappedSectionType } from './types'

/*
 * What the renderer needs to know of node ids and types without the element registry (its labels,
 * defaults and contexts are for the editor): ./registry.ts passes these on.
 */

/** `^[a-z][a-z0-9_-]{1,31}$`: safe inside a `[data-b="…"]` selector. */
export const NODE_ID = /^[a-z][a-z0-9_-]{1,31}$/

/** The homepage sections a builder page can hold as one element. */
export const WRAPPED_SECTION_TYPES = [
  'hero_slider',
  'banner_grid',
  'rich_text',
  'features_strip',
  'testimonials',
  'newsletter',
  'product_carousel',
  'product_grid',
  'product_tabs',
  'category_strip',
  'brand_strip',
  'hot_deals',
  'blog_posts',
] as const satisfies readonly WrappedSectionType[]

export function isWrappedSectionType(type: string): type is WrappedSectionType {
  return (WRAPPED_SECTION_TYPES as readonly string[]).includes(type)
}
