/*
 * B19 editor model (pure): the scroll story and horizontal gallery elements — plain-words option
 * lists, friendly messages for their prop problems, and small list helpers (links that are null
 * when unset, switching the gallery between pictures and products, the product list, the tiring
 * pinned-scroll hint). Types, enums, limits and the rules themselves are the storefront's
 * (`@/storefront/builder/types`, `validate`). Missing pictures and alt texts are warnings (page
 * check SCROLL_STORY_MEDIA), not errors: a new story or a template saves without pictures and
 * shows placeholders until they are chosen.
 */

import { translate } from '@/i18n/use-i18n'
import { withLabels } from './b18-motion'
import type { HorizontalGalleryItem, HorizontalGalleryProps, ScrollStoryStep } from '@/storefront/builder/types'
import type { PropProblem } from '@/storefront/builder/prop-problems'
import { B19_LIMITS, B19_TEXT_LIMITS } from '@/storefront/builder/validate'
import type { Translations } from './bangla'

export const B19_TYPES: ReadonlySet<string> = new Set(['scroll_story', 'horizontal_gallery'])

/* ----------------------------------------------------------------------------------------------
 * Words
 * -------------------------------------------------------------------------------------------- */

export const MEDIA_SIDES = withLabels('builderForms.b19.side', 'value', [{ value: 'left' }, { value: 'right' }] as const)

export const MEDIA_RATIOS = withLabels('builderForms.b19.ratio', 'value', [{ value: 'portrait' }, { value: 'square' }, { value: 'landscape' }] as const)

export const STORY_TRANSITIONS = withLabels('builderForms.b19.transition', 'value', [{ value: 'fade' }, { value: 'slide' }, { value: 'zoom' }] as const)

export const GALLERY_SOURCES = withLabels('builderForms.b19.source', 'value', [{ value: 'images' }, { value: 'products' }] as const)

export const CARD_WIDTHS = withLabels('builderForms.b19.cardWidth', 'value', [{ value: 'small' }, { value: 'medium' }, { value: 'large' }] as const)

/* ----------------------------------------------------------------------------------------------
 * Helpers
 * -------------------------------------------------------------------------------------------- */

/** A new step, every key present (no picture yet: a placeholder until one is chosen). */
export function newStep(id: string, number: number): ScrollStoryStep {
  return { id, media_id: null, alt: '', kicker: `Step ${number}`, heading: 'A new chapter', text: 'Tell this part of the story in a sentence or two.', link: null }
}

/** A new gallery picture, every key present. */
export function newGalleryItem(id: string, mediaId: string | null = null, alt = ''): HorizontalGalleryItem {
  return { id, media_id: mediaId || null, alt, caption: '', link: null }
}

/** A step's link: a URL sets it (keeping its text), null removes it. */
export function withStepLink(step: ScrollStoryStep, url: string | null): ScrollStoryStep {
  if (url === null || url === '') return { ...step, link: null }
  return { ...step, link: { label: step.link?.label ?? 'Learn more', url } }
}

/** Translations without one key in every language (a removed step link takes its Bangla text along). */
export function withoutTranslation(translations: Translations, key: string): Translations {
  const out: Translations = {}
  for (const [locale, texts] of Object.entries(translations ?? {})) {
    const { [key]: _drop, ...rest } = texts
    if (Object.keys(rest).length > 0) out[locale] = rest
  }
  return out
}

/** A step's link text (only when the step has a link). */
export function withStepLinkLabel(step: ScrollStoryStep, label: string): ScrollStoryStep {
  return step.link ? { ...step, link: { ...step.link, label } } : step
}

/** A gallery picture's link: a URL sets it, null removes it. */
export function withItemLink(item: HorizontalGalleryItem, url: string | null): HorizontalGalleryItem {
  return { ...item, link: url === null || url === '' ? null : { url } }
}

/**
 * Switching between pictures and products: the other source's list is emptied (the server does
 * the same on save); `restore` brings back what that source had earlier in this session.
 */
export function withSource(props: HorizontalGalleryProps, source: HorizontalGalleryProps['source'], restore?: { items?: HorizontalGalleryItem[]; product_ids?: string[] }): HorizontalGalleryProps {
  if (source === props.source) return props
  return source === 'products'
    ? { ...props, source, items: [], product_ids: restore?.product_ids ?? [] }
    : { ...props, source, product_ids: [], items: restore?.items ?? [] }
}

/** The card title of a step. */
export function stepSummary(step: ScrollStoryStep, index: number): string {
  return step.heading.trim() || step.kicker.trim() || translate('builderForms.b19.step.n', { n: index + 1 })
}

/** How many cards the gallery shows (the list of its source). */
export function galleryCount(props: Pick<HorizontalGalleryProps, 'source' | 'items' | 'product_ids'>): number {
  return props.source === 'products' ? (props.product_ids ?? []).length : (props.items ?? []).length
}

/** The registry's pin warning limit (`limits.horizontal_gallery_pin_warn`), else 8. */
export function pinWarnLimit(limits: Record<string, unknown> | undefined): number {
  const value = limits?.horizontal_gallery_pin_warn
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : B19_LIMITS.horizontalGalleryPinTiring
}

/** The tiring-scroll hint: a pinned gallery with more than `limit` (8) cards. */
export function pinIsLong(props: Pick<HorizontalGalleryProps, 'source' | 'items' | 'product_ids' | 'pin'>, limit: number = B19_LIMITS.horizontalGalleryPinTiring): boolean {
  return props.pin && galleryCount(props) > limit
}

/** What a step or picture still needs to look right (shown in its card; never blocks saving). */
export function pictureWarning(item: { media_id: string | null; alt: string }): string | null {
  if (!item.media_id) return translate('builderForms.b19.problem.noPicture')
  if (item.alt.trim() === '') return translate('builderForms.b19.problem.noAlt')
  return null
}

/* ----------------------------------------------------------------------------------------------
 * Messages
 * -------------------------------------------------------------------------------------------- */


/** A friendly message for a B19 prop problem (paths relative to `props`). */
export function b19Message(type: string, problem: PropProblem): string {
  const { path, code } = problem
  const parts = path.split('.')
  const isItem = parts.length > 2 && /^\d+$/.test(parts[1] ?? '')
  const list = parts[0] ?? ''
  const field = isItem ? parts.slice(2).join('.') : path
  if (code === 'too_long') {
    const max = (B19_TEXT_LIMITS as Record<string, Record<string, number>>)[type]?.[isItem ? `${list}.*.${field}` : path]
    return max ? translate('builderForms.b19.problem.max', { max }) : translate('builderForms.b19.problem.tooLong')
  }
  if (isItem) {
    switch (field) {
      case 'heading':
        return translate('builderForms.b19.problem.heading')
      case 'link.label':
        return translate('builderForms.b19.problem.linkLabel')
      case 'link':
      case 'link.url':
        return translate('builderForms.b19.problem.linkUrl')
      case 'media_id':
        return translate('builderForms.b19.problem.media')
      case 'id':
        return code === 'duplicate' ? translate('builderForms.b19.problem.duplicateId') : translate('builderForms.b19.problem.damaged')
      default:
        return translate('builderForms.b19.problem.invalid')
    }
  }
  const range = (r: { min: number; max: number }, list: 'steps' | 'pictures' | 'products') => (code === 'too_few' || code === 'too_many' ? translate(`builderForms.b19.problem.range.${list}`, { min: r.min, max: r.max }) : null)
  switch (`${type}.${list}`) {
    case 'scroll_story.steps':
      return range(B19_LIMITS.scrollStorySteps, 'steps') ?? translate('builderForms.b19.problem.steps')
    case 'horizontal_gallery.items':
      return range(B19_LIMITS.horizontalGalleryItems, 'pictures') ?? translate('builderForms.b19.problem.pictures')
    case 'horizontal_gallery.product_ids':
      if (code === 'duplicate') return translate('builderForms.b19.problem.productTwice')
      return range(B19_LIMITS.horizontalGalleryProducts, 'products') ?? translate('builderForms.b19.problem.products')
    case 'scroll_story.media_side':
      return translate('builderForms.b19.problem.side')
    case 'scroll_story.media_ratio':
      return translate('builderForms.b19.problem.ratio')
    case 'scroll_story.transition':
      return translate('builderForms.b19.problem.transition')
    case 'horizontal_gallery.source':
      return translate('builderForms.b19.problem.source')
    case 'horizontal_gallery.card_width':
      return translate('builderForms.b19.problem.cardWidth')
    default:
      return translate('builderForms.b19.problem.invalid')
  }
}

/* ----------------------------------------------------------------------------------------------
 * Inserting
 * -------------------------------------------------------------------------------------------- */

/**
 * Starting lists of a new element when the registry's defaults have none: a story with 3 steps,
 * a gallery with 2 pictures (no media yet — placeholders until chosen, which saves fine).
 */
export function b19StartingProps(type: string, props: Record<string, unknown>): Record<string, unknown> {
  if (type === 'scroll_story' && (!Array.isArray(props.steps) || props.steps.length === 0)) {
    return { steps: [1, 2, 3].map((n) => newStep(`s_${n}`, n)) }
  }
  if (type === 'horizontal_gallery' && props.source !== 'products' && (!Array.isArray(props.items) || props.items.length === 0)) {
    return { items: [1, 2].map((n) => newGalleryItem(`i_${n}`)) }
  }
  return {}
}
