/*
 * Client checks of one builder node, mirroring the server (BuilderDocumentSchema::normalize,
 * SectionConfigRules, the homepage section rules). Paths are relative to the node, e.g.
 * `props.text`, `props.config.limit`, `props.items`, `translations.bn.title`, `schedule.ends_at`.
 * Document-wide rules (unique ids and anchors, limits) are the editor's and the server's job.
 */

import type { SectionConfigs, SectionType, SectionTypeInfo } from '@/features/storefront/api'
import { validateSectionDraft } from '@/features/storefront/components/section-draft'
import { APP_PART_HELP_MAX, APP_PART_LABEL_MAX, APP_PART_TYPE } from '@/storefront/builder/app/app-parts'
import { isWrappedSectionType, matchesTranslatable, NODE_ID } from '@/storefront/builder/registry'
import { CHECKOUT_PART_TEXT_LIMITS, isCheckoutPartType } from '@/storefront/builder/templates/checkout-parts'
import { CART_PART_TEXT_LIMITS, isCartPartType } from '@/storefront/builder/templates/cart-parts'
import { isOrderPartType, ORDER_PART_TEXT_LIMITS } from '@/storefront/builder/templates/order-parts'
import type { Column, DocumentContext, Element, Section, WrappedElement, WrappedSectionType } from '@/storefront/builder/types'
import { ICON_NAMES } from '@/storefront/builder/icons'
import { B8A_TYPES as B8A_TYPE_LIST } from '@/storefront/builder/elements/b8a-types'
import { b18PropProblems, b17PropProblems, b19PropProblems, b20PropProblems, b8bPropProblems, b6PropProblems, b8aPropProblems, orderFormPropProblems, type PropProblem } from '@/storefront/builder/prop-problems'
import {
  B14_TEXT_LIMITS,
  B18_ENUMS,
  B18_LIMITS,
  B4_ENUMS,
  B17_TEXT_LIMITS,
  B19_TEXT_LIMITS,
  B20_TEXT_LIMITS,
  B6_LIMITS,
  B6_TEXT_LIMITS,
  B8A_LIMITS,
  B8A_TEXT_LIMITS,
  B8B_LIMITS,
  B8B_TEXT_LIMITS,
  ENUMS,
  ORDER_FORM_LIMITS,
  ORDER_FORM_TEXT_LIMITS,
  isUuid,
  normalizeColor,
  normalizeSectionShape,
  normalizeWidthValue,
  parseVideoUrl,
  plainTextOf,
  safeUrl,
  BREAKPOINTS,
} from '@/storefront/builder/validate'
import type { AdminMessageKey } from '@/i18n/types'
import { translate } from '@/i18n/use-i18n'
import type { BuilderNode, Problem } from './types'
import { B17_TYPES, b17Message } from './b17-model'
import { B19_TYPES, b19Message } from './b19-model'
import { B20_TYPES, b20Message } from './b20-model'
import { kenBurnsProblems } from './b19-scroll'
import { B14_TYPES, b14Problems } from './b14-model'
import { CHECKOUT_TYPES, checkoutPartProblems } from './checkout-model'
import { CART_TYPES, cartPartProblems } from './cart-model'
import { LISTING_TYPES, listingPartProblems } from './listing-model'
import { PAGE_PART_TYPE_SET, pagePartProblems } from './page-parts-model'
import { isPagePartType, PAGE_PART_TEXT_LIMITS } from '@/storefront/builder/templates/page-parts'
import { ORDER_TYPES, orderPartProblems } from './order-model'
import type { StoreTemplateKey } from '@/storefront/builder/templates/types'
import { audienceProblems } from '../audience/words'

/** Text limits of the basic elements (backend ElementRegistry::TEXT_LIMITS). */
export const TEXT_LIMITS = { heading: 200, text: 20000, buttonLabel: 60, alt: 200 } as const
export const SECTION_TITLE_MAX = 120
export const SECTION_SUBTITLE_MAX = 255
export const DIVIDER_THICKNESS = { min: 1, max: 10 } as const
export const DIVIDER_WIDTH = { min: 10, max: 100 } as const
export const ANCHOR_PATTERN = /^[a-z][a-z0-9-]{0,59}$/
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/
const HEX6 = /^#[0-9a-f]{6}$/i

/** B4 element types (contract §2). */
export const B4_TYPES: ReadonlySet<string> = new Set([
  'video', 'icon', 'countdown', 'discount', 'cta', 'search_box', 'promo_card', 'logo', 'menu', 'account_link', 'wishlist_link', 'cart_icon',
  'language_switch', 'announcement', 'social_icons', 'payment_icons', 'contact_block', 'copyright', 'newsletter_form', 'faq_list', 'contact_form', 'custom_html',
])

/** B4 translatable props and their maximum length (backend ElementRegistry::TRANSLATABLE; the base prop has the same limit). */
export const B4_TEXT_LIMITS: Record<string, Record<string, number>> = {
  video: { title: 200 },
  icon: { label: 120 },
  countdown: { title: 120, expired_text: 200 },
  discount: { title: 120, text: 400, button_label: 60 },
  cta: { title: 120, text: 400, 'primary.label': 60, 'secondary.label': 60 },
  search_box: { placeholder: 80, button_label: 30 },
  promo_card: { badge: 24, title: 120, text: 200, button_label: 30 },
  copyright: { text: 200 },
  newsletter_form: { title: 120, text: 300, button_label: 40 },
  faq_list: { title: 120 },
  contact_form: { title: 120 },
}

/** Other B4 bounds (backend ElementRegistry). */
export const B4_BOUNDS = {
  videoUrl: 500,
  videoStart: { min: 0, max: 86_400 },
  iconSize: { min: 16, max: 128 },
  logoHeight: { min: 24, max: 160 },
  logoWidth: { min: 40, max: 600 },
  socialSize: { min: 16, max: 48 },
  paymentHeight: { min: 16, max: 48 },
  customHtml: 20_000,
} as const

/** B6 element types (contract §1). */
export const B6_TYPES: ReadonlySet<string> = new Set([
  'accordion', 'tabs', 'icon_box', 'icon_list', 'quote', 'notice', 'counter', 'steps', 'chart', 'gallery', 'image_carousel', 'logo_carousel', 'map',
  'category_card', 'product_spotlight', 'shop_the_look', 'trust_badges', 'recently_viewed', 'marquee',
])

/** B8a element types (contract §1). */
export const B8A_TYPES: ReadonlySet<string> = new Set(B8A_TYPE_LIST)

/** B8b element types (contract §2). */
export const B8B_TYPES: ReadonlySet<string> = new Set(['form'])

/** P2a element types: the one-product order form. */
export const P2A_TYPES: ReadonlySet<string> = new Set(['order_form'])

/** B6 / B8a props that are not translated although they have a text limit (a person's name isn't). */
const B6_NOT_TRANSLATED: Record<string, readonly string[]> = { counter: ['items.*.prefix'], chart: ['unit'], team: ['members.*.name'] }

const B6_TEXTS = { ...B6_TEXT_LIMITS, ...B8A_TEXT_LIMITS, form: B8B_TEXT_LIMITS.form, order_form: ORDER_FORM_TEXT_LIMITS, ...B17_TEXT_LIMITS, ...B19_TEXT_LIMITS, ...B20_TEXT_LIMITS } as Record<string, Record<string, number>>

/**
 * Translatable fields of an element type with their maximum length (backend ElementRegistry::translatable).
 * B6 list fields are patterns (`items.*.title`, `labels.*`); see `translationLimit`.
 */
export function translatableFields(type: string): Record<string, number> {
  const fields = ownTranslatableFields(type)
  // B18: the rotating words of a text effect.
  return (B18_ENUMS.textEffectElements as readonly string[]).includes(type) ? { ...fields, 'text_effect.words.*': B18_LIMITS.textEffectWordLength } : fields
}

function ownTranslatableFields(type: string): Record<string, number> {
  const b6 = B6_TEXTS[type]
  if (b6) return Object.fromEntries(Object.entries(b6).filter(([field]) => !(B6_NOT_TRANSLATED[type] ?? []).includes(field)))
  const b4 = B4_TEXT_LIMITS[type]
  if (b4) return b4
  // B14: live text (words before / after, text when empty) and the page-not-found message.
  const b14 = (B14_TEXT_LIMITS as Record<string, Record<string, number>>)[type]
  if (b14) return b14
  if (isCheckoutPartType(type)) return CHECKOUT_PART_TEXT_LIMITS[type]
  if (isOrderPartType(type)) return ORDER_PART_TEXT_LIMITS[type]
  if (isCartPartType(type)) return CART_PART_TEXT_LIMITS[type]
  if (isPagePartType(type)) return PAGE_PART_TEXT_LIMITS[type]
  if (type === APP_PART_TYPE) return { 'fields.*.label': APP_PART_LABEL_MAX, 'fields.*.help': APP_PART_HELP_MAX }
  switch (type) {
    case 'heading':
      return { text: TEXT_LIMITS.heading }
    case 'text':
      return { html: TEXT_LIMITS.text }
    case 'image':
      return { alt: TEXT_LIMITS.alt }
    case 'button':
      return { label: TEXT_LIMITS.buttonLabel }
  }
  if (!isWrappedSectionType(type)) return {}
  const fields: Record<string, number> = { title: SECTION_TITLE_MAX, subtitle: SECTION_SUBTITLE_MAX }
  if (type === 'rich_text') fields.body_html = 50000
  if (type === 'newsletter') Object.assign(fields, { text: 255, button_label: 30 })
  return fields
}

/** Banner placement and counts of the banner sections (backend SectionType::itemLimits). */
export const BANNER_SECTIONS: Partial<Record<WrappedSectionType, Pick<SectionTypeInfo, 'banner_placement' | 'items'>>> = {
  hero_slider: { banner_placement: 'hero_slider', items: { min: 1, max: 10 } },
  banner_grid: { banner_placement: 'home_promo', items: { min: 2, max: 8 } },
}

/** The homepage editor's description of a section type, enough for its shared forms and checks. */
export function sectionInfo(type: WrappedSectionType, label = '', defaults: SectionTypeInfo['defaults'] = {} as SectionTypeInfo['defaults']): SectionTypeInfo {
  const banners = BANNER_SECTIONS[type]
  return { type: type as SectionType, label, description: '', banner_placement: banners?.banner_placement ?? null, items: banners?.items ?? null, defaults }
}

/** Homepage form error key → node path. */
function wrappedPath(key: string): string {
  if (key === 'banner_ids' || key === 'item_ids') return 'props.items'
  if (key.startsWith('config.') || key === 'title' || key === 'subtitle') return `props.${key}`
  return key
}

function validateWrapped(node: WrappedElement, add: (path: string, message: string) => void) {
  const { title, subtitle, config, items } = node.props
  if (title !== null && title.length > SECTION_TITLE_MAX) add('props.title', translate('builderInspector.v.atMost', { max: String(SECTION_TITLE_MAX) }))
  if (subtitle !== null && subtitle.length > SECTION_SUBTITLE_MAX) add('props.subtitle', translate('builderInspector.v.atMost', { max: String(SECTION_SUBTITLE_MAX) }))

  const errors = validateSectionDraft(sectionInfo(node.type), {
    title: title ?? '',
    subtitle: subtitle ?? '',
    config: config as SectionTypeInfo['defaults'],
    bannerIds: items.map((i) => i.item_id),
    items: items.map((i) => ({ id: i.item_id, name: '' })),
    isEnabled: true,
    startsAt: '',
    endsAt: '',
    bn: {},
  })
  for (const [key, message] of Object.entries(errors)) add(wrappedPath(key), message)

  if (node.type === 'newsletter') {
    const c = config as SectionConfigs['newsletter']
    const label = typeof c.button_label === 'string' ? c.button_label.trim() : ''
    if (!label) add('props.config.button_label', translate('builderInspector.v.buttonLabel'))
    else if (label.length > 30) add('props.config.button_label', translate('builderInspector.v.atMost', { max: '30' }))
    if (!HEX6.test(String(c.background))) add('props.config.background', translate('builderInspector.v.colourExample', { example: '#c2410c' }))
    if (!HEX6.test(String(c.foreground))) add('props.config.foreground', translate('builderInspector.v.colourExample', { example: '#ffffff' }))
  }
  if (node.type === 'rich_text' || node.type === 'features_strip' || node.type === 'testimonials') {
    const background = (config as { background?: string | null }).background
    if (background != null && !HEX6.test(background)) add('props.config.background', translate('builderInspector.v.colourExample', { example: '#f3f7fa' }))
  }
}

function validateLink(link: unknown, required: boolean, add: (path: string, message: string) => void) {
  if (link === null && !required) return
  const url = typeof link === 'object' && link !== null ? (link as { url?: unknown }).url : undefined
  if (required && (typeof url !== 'string' || url.trim() === '')) return add('props.link', translate('builderInspector.v.buttonLeads'))
  if (safeUrl(url) === null) add('props.link', translate('builderInspector.v.sitePath'))
}

function textRule(value: unknown, min: number, max: number, path: string, add: (path: string, message: string) => void, emptyMessage: string) {
  const text = typeof value === 'string' ? value : ''
  if (min > 0 && text.trim().length < min) add(path, emptyMessage)
  else if (text.length > max) add(path, translate('builderInspector.v.atMost', { max: String(max) }))
}

function enumRule(value: unknown, options: readonly string[], path: string, add: (path: string, message: string) => void) {
  if (typeof value !== 'string' || !options.includes(value)) add(path, translate('builderInspector.v.chooseOneOf', { options: options.join(', ') }))
}

function intRule(value: unknown, min: number, max: number, path: string, add: (path: string, message: string) => void) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) add(path, translate('builderInspector.v.wholeNumber', { min: String(min), max: String(max) }))
}

function linkRule(link: unknown, required: boolean, path: string, add: (path: string, message: string) => void, missing = translate('builderInspector.v.leads')) {
  if (link === null && !required) return
  const url = typeof link === 'object' && link !== null ? (link as { url?: unknown }).url : undefined
  if (required && (typeof url !== 'string' || url.trim() === '')) return add(path, missing)
  if (safeUrl(url) === null) add(path, translate('builderInspector.v.sitePath'))
}

function boolRule(value: unknown, path: string, add: (path: string, message: string) => void) {
  if (typeof value !== 'boolean') add(path, translate('builderInspector.v.onOff'))
}

function colorRule(value: unknown, path: string, add: (path: string, message: string) => void) {
  if (value !== null && normalizeColor(value) === undefined) add(path, translate('builderInspector.v.colourOrTheme', { example: '#1f2937' }))
}

function nullableText(value: unknown, max: number, path: string, add: (path: string, message: string) => void) {
  if (value !== null) textRule(value, 0, max, path, add, '')
}

/** B4 elements (contract §2), mirroring the backend normalizer and the reference checks that can be done offline. */
function validateB4(node: Element, add: (path: string, message: string) => void, icons: readonly string[]) {
  const p = node.props as Record<string, unknown>
  const limits = B4_TEXT_LIMITS[node.type] ?? {}
  const text = (field: string, min = 0, empty = '') => textRule(p[field] ?? '', min, limits[field] ?? 255, `props.${field}`, add, empty)
  switch (node.type) {
    case 'video': {
      const url = typeof p.url === 'string' ? p.url.trim() : ''
      if (!url) add('props.url', translate('builderInspector.v.videoUrl'))
      else if (url.length > B4_BOUNDS.videoUrl || !parseVideoUrl(url)) add('props.url', translate('builderInspector.v.videoFormat'))
      text('title', 1, translate('builderInspector.v.videoTitle'))
      enumRule(p.aspect, B4_ENUMS.videoAspect, 'props.aspect', add)
      boolRule(p.autoplay, 'props.autoplay', add)
      intRule(p.start, B4_BOUNDS.videoStart.min, B4_BOUNDS.videoStart.max, 'props.start', add)
      return
    }
    case 'icon':
      if (typeof p.name !== 'string' || !icons.includes(p.name)) add('props.name', translate('builderInspector.v.chooseIcon'))
      intRule(p.size, B4_BOUNDS.iconSize.min, B4_BOUNDS.iconSize.max, 'props.size', add)
      colorRule(p.color, 'props.color', add)
      text('label')
      linkRule(p.link, false, 'props.link', add)
      return
    case 'countdown':
      enumRule(p.source, B4_ENUMS.countdownSource, 'props.source', add)
      if (p.source === 'promotion') {
        if (typeof p.promotion_id !== 'string' || !isUuid(p.promotion_id)) add('props.promotion_id', translate('builderInspector.v.chooseSale'))
      } else if (typeof p.ends_at !== 'string' || !INSTANT.test(p.ends_at) || Number.isNaN(Date.parse(p.ends_at))) add('props.ends_at', translate('builderInspector.v.countdownEnd'))
      text('title')
      text('expired_text')
      enumRule(p.style, B4_ENUMS.countdownStyle, 'props.style', add)
      return
    case 'discount':
      if (typeof p.promotion_id !== 'string' || !isUuid(p.promotion_id)) add('props.promotion_id', translate('builderInspector.v.choosePromotion'))
      text('title')
      text('text')
      boolRule(p.show_code, 'props.show_code', add)
      text('button_label')
      linkRule(p.link, false, 'props.link', add)
      return
    case 'cta': {
      text('title', 1, translate('builderInspector.v.enterTitle'))
      text('text')
      const button = (key: 'primary' | 'secondary') => {
        const value = p[key] as { label?: unknown; link?: unknown } | null | undefined
        if (key === 'secondary' && value === null) return
        if (!value || typeof value !== 'object') return add(`props.${key}.label`, translate('builderInspector.v.enterButtonText'))
        textRule(value.label ?? '', 1, limits[`${key}.label`] ?? 60, `props.${key}.label`, add, translate('builderInspector.v.enterButtonText'))
        linkRule(value.link, true, `props.${key}.link`, add, translate('builderInspector.v.buttonLeads'))
      }
      button('primary')
      button('secondary')
      enumRule(p.align, B4_ENUMS.ctaAlign, 'props.align', add)
      return
    }
    case 'search_box':
      text('placeholder')
      text('button_label')
      return
    case 'promo_card':
      if (typeof p.product_id !== 'string' || !isUuid(p.product_id)) add('props.product_id', translate('builderInspector.v.promoProduct'))
      text('badge')
      nullableText(p.title, limits.title ?? 120, 'props.title', add)
      text('text')
      text('button_label')
      return
    case 'logo':
      intRule(p.height, B4_BOUNDS.logoHeight.min, B4_BOUNDS.logoHeight.max, 'props.height', add)
      if (p.width != null) intRule(p.width, B4_BOUNDS.logoWidth.min, B4_BOUNDS.logoWidth.max, 'props.width', add)
      linkRule(p.link, false, 'props.link', add)
      return
    case 'menu':
      if (typeof p.menu_id !== 'string' || !isUuid(p.menu_id)) add('props.menu_id', translate('builderInspector.v.chooseMenu'))
      enumRule(p.layout, B4_ENUMS.menuLayout, 'props.layout', add)
      enumRule(p.show_children, [...new Set<string>([...B4_ENUMS.menuChildrenHeader, ...B4_ENUMS.menuChildrenFooter])], 'props.show_children', add)
      return
    case 'account_link':
    case 'wishlist_link':
      boolRule(p.show_label, 'props.show_label', add)
      return
    case 'cart_icon':
      boolRule(p.show_count, 'props.show_count', add)
      boolRule(p.show_total, 'props.show_total', add)
      if (p.scheme_toggle !== undefined) boolRule(p.scheme_toggle, 'props.scheme_toggle', add)
      return
    case 'language_switch':
      enumRule(p.style, B4_ENUMS.languageStyle, 'props.style', add)
      if (p.scheme_toggle !== undefined) boolRule(p.scheme_toggle, 'props.scheme_toggle', add)
      return
    case 'social_icons':
      intRule(p.size, B4_BOUNDS.socialSize.min, B4_BOUNDS.socialSize.max, 'props.size', add)
      enumRule(p.style, B4_ENUMS.socialStyle, 'props.style', add)
      colorRule(p.color, 'props.color', add)
      return
    case 'payment_icons':
      intRule(p.height, B4_BOUNDS.paymentHeight.min, B4_BOUNDS.paymentHeight.max, 'props.height', add)
      return
    case 'contact_block':
      for (const key of ['show_phone', 'show_email', 'show_address']) boolRule(p[key], `props.${key}`, add)
      enumRule(p.layout, B4_ENUMS.blockLayout, 'props.layout', add)
      return
    case 'copyright':
      nullableText(p.text, limits.text ?? 200, 'props.text', add)
      return
    case 'newsletter_form':
      text('title')
      text('text')
      text('button_label', 1, translate('builderInspector.v.enterButtonText'))
      enumRule(p.layout, B4_ENUMS.blockLayout, 'props.layout', add)
      return
    case 'faq_list':
      nullableText(p.title, limits.title ?? 120, 'props.title', add)
      enumRule(p.style, B4_ENUMS.faqStyle, 'props.style', add)
      return
    case 'contact_form':
      nullableText(p.title, limits.title ?? 120, 'props.title', add)
      boolRule(p.show_details, 'props.show_details', add)
      return
    case 'custom_html':
      textRule(p.html ?? '', 0, B4_BOUNDS.customHtml, 'props.html', add, '')
      return
  }
}

/* ----------------------------------------------------------------------------------------------
 * B18: text effects and card hover (b18PropProblems) with messages
 * -------------------------------------------------------------------------------------------- */

function b18Message(problem: PropProblem): string {
  if (problem.path === 'card_hover') return translate('builderInspector.v.cardHover')
  if (problem.path === 'text_effect.type') return problem.code === 'too_long' ? translate('builderInspector.v.lettersLong', { max: String(B18_LIMITS.revealLettersMax) }) : translate('builderInspector.v.chooseEffect')
  if (problem.path === 'text_effect.words') return problem.code === 'too_many' ? translate('builderInspector.v.atMostWords', { max: String(B18_LIMITS.textEffectWords.max) }) : translate('builderInspector.v.addWord')
  if (problem.path.startsWith('text_effect.words.')) return problem.code === 'too_long' ? translate('builderInspector.v.atMost', { max: String(B18_LIMITS.textEffectWordLength) }) : translate('builderInspector.v.wordOrRemove')
  if (problem.path === 'text_effect.cycles') return translate('builderInspector.v.cycles', { max: String(B18_LIMITS.textEffectCycles.max) })
  return translate('builderInspector.v.chooseOption')
}

function validateB18(node: Element, add: (path: string, message: string) => void) {
  for (const problem of b18PropProblems(node.type, node.props)) add(`props.${problem.path}`, b18Message(problem))
  // Letter by letter: each translation of the text is short too (the server checks them as well).
  const effect = (node.props as { text_effect?: { type?: unknown } }).text_effect
  if (effect?.type !== 'reveal_letters') return
  const field = node.type === 'heading' ? 'text' : node.type === 'text' ? 'html' : node.type === 'cta' ? 'title' : null
  if (!field) return
  for (const [locale, texts] of Object.entries(node.translations ?? {})) {
    const text = texts?.[field]
    if (typeof text !== 'string' || text === '') continue
    const plain = node.type === 'text' ? plainTextOf(text) : text
    if (plain.length > B18_LIMITS.revealLettersMax) add(`translations.${locale}.${field}`, translate('builderInspector.v.lettersShort', { max: String(B18_LIMITS.revealLettersMax) }))
  }
}

/** The maximum length of a stored translation key (`items.i_ab12cd.title` → the `items.*.title` limit); undefined = not translatable. */
export function translationLimit(type: string, key: string): number | undefined {
  for (const [pattern, max] of Object.entries(translatableFields(type))) if (matchesTranslatable(pattern, key)) return max
  return undefined
}

/* ----------------------------------------------------------------------------------------------
 * B6: the storefront's prop rules (b6PropProblems) with messages
 * -------------------------------------------------------------------------------------------- */

type Range = { min: number; max: number }

/** List props and their item counts. */
/** `noun`: a plural message ("panel" / "panels") picked by the count. */
const B6_LISTS: Record<string, Record<string, Range & { noun: AdminMessageKey }>> = {
  accordion: { items: { ...B6_LIMITS.accordionItems, noun: 'builderInspector.noun.panel' } },
  tabs: { items: { ...B6_LIMITS.tabsItems, noun: 'builderInspector.noun.tab' } },
  icon_list: { items: { ...B6_LIMITS.iconListItems, noun: 'builderInspector.noun.line' } },
  counter: { items: { ...B6_LIMITS.counterItems, noun: 'builderInspector.noun.number' } },
  steps: { items: { ...B6_LIMITS.stepsItems, noun: 'builderInspector.noun.step' } },
  chart: { labels: { ...B6_LIMITS.chartLabels, noun: 'builderInspector.noun.row' }, series: { ...B6_LIMITS.chartSeries, noun: 'builderInspector.noun.series' } },
  gallery: { images: { ...B6_LIMITS.galleryImages, noun: 'builderInspector.noun.image' } },
  image_carousel: { images: { ...B6_LIMITS.carouselImages, noun: 'builderInspector.noun.image' } },
  logo_carousel: { logos: { ...B6_LIMITS.logos, noun: 'builderInspector.noun.logo' } },
  shop_the_look: { hotspots: { ...B6_LIMITS.hotspots, noun: 'builderInspector.noun.hotspot' } },
  trust_badges: { items: { ...B6_LIMITS.trustBadges, noun: 'builderInspector.noun.badge' } },
  marquee: { items: { ...B6_LIMITS.marqueeItems, noun: 'builderInspector.noun.text' } },
  // B8a (nested lists by pattern: `plans.*.features`).
  pricing_table: { plans: { ...B8A_LIMITS.plans, noun: 'builderInspector.noun.plan' }, 'plans.*.features': { ...B8A_LIMITS.planFeatures, noun: 'builderInspector.noun.feature' } },
  comparison_table: { columns: { ...B8A_LIMITS.comparisonColumns, noun: 'builderInspector.noun.column' }, rows: { ...B8A_LIMITS.comparisonRows, noun: 'builderInspector.noun.row' } },
  bundle: { items: { ...B8A_LIMITS.bundleItems, noun: 'builderInspector.noun.product' } },
  team: { members: { ...B8A_LIMITS.teamMembers, noun: 'builderInspector.noun.person' }, 'members.*.links': { ...B8A_LIMITS.teamLinks, noun: 'builderInspector.noun.link' } },
  photo_grid: { images: { ...B8A_LIMITS.photoImages, noun: 'builderInspector.noun.photo' } },
  progress_bars: { items: { ...B8A_LIMITS.progressItems, noun: 'builderInspector.noun.bar' } },
  store_hours: { days: { min: 7, max: 7, noun: 'builderInspector.noun.day' } },
  // B8b
  form: { fields: { ...B8B_LIMITS.formFields, noun: 'builderInspector.noun.field' }, 'fields.*.options': { ...B8B_LIMITS.formOptions, noun: 'builderInspector.noun.choice' } },
}

/** Whole-number props and their ranges. */
const B6_NUMBERS: Record<string, Record<string, Range & { unit?: string }>> = {
  chart: { height: { ...B6_LIMITS.chartHeight, unit: 'px' } },
  map: { height: { ...B6_LIMITS.mapHeight, unit: 'px' }, zoom: B6_LIMITS.mapZoom },
  image_carousel: { autoplay: { ...B6_LIMITS.carouselAutoplay, unit: 's' } },
  recently_viewed: { limit: B6_LIMITS.recentlyViewed },
  gallery: { 'columns.base': B6_LIMITS.galleryColumns, 'columns.tablet': { min: 1, max: 6 }, 'columns.mobile': { min: 1, max: 6 } },
  before_after: { start: { ...B8A_LIMITS.beforeAfterStart, unit: '%' } },
  flash_sale_bar: { product_limit: B8A_LIMITS.flashSaleProducts },
  review_wall: { min_rating: B8A_LIMITS.reviewMinRating, limit: B8A_LIMITS.reviewLimit },
  team: { 'columns.base': B8A_LIMITS.teamColumns, 'columns.tablet': { min: 1, max: B8A_LIMITS.teamColumns.max }, 'columns.mobile': { min: 1, max: B8A_LIMITS.teamColumns.max } },
  photo_grid: { 'columns.base': B8A_LIMITS.photoColumns, 'columns.tablet': { min: 1, max: B8A_LIMITS.photoColumns.max }, 'columns.mobile': { min: 1, max: B8A_LIMITS.photoColumns.max } },
}

const REQUIRED_MESSAGES: Record<string, AdminMessageKey> = {
  media_id: 'builderInspector.v.chooseImage',
  product_id: 'builderInspector.v.chooseProduct',
  category_id: 'builderInspector.v.chooseCategory',
  query: 'builderInspector.v.enterAddress',
  title: 'builderInspector.v.enterATitle',
  text: 'builderInspector.v.enterText',
  labels: 'builderInspector.v.enterLabel',
  name: 'builderInspector.v.enterName',
  label: 'builderInspector.v.enterLabel',
}

/** `items.2.title` → `items.*.title`. */
const toPattern = (path: string) => path.replace(/\.\d+(?=\.|$)/g, '.*')

/** A friendly message for a B6 prop problem. */
export function b6Message(type: string, problem: PropProblem): string {
  const { path, code } = problem
  const parts = path.split('.')
  const last = parts[parts.length - 1] ?? ''
  const field = /^\d+$/.test(last) ? (parts[parts.length - 2] ?? '') : last
  const list = B6_LISTS[type]?.[toPattern(path)]
  switch (code) {
    case 'required':
      return translate(REQUIRED_MESSAGES[field] ?? 'builderInspector.v.notEmpty')
    case 'too_long': {
      const max = B6_TEXTS[type]?.[toPattern(path)]
      return max ? translate('builderInspector.v.atMost', { max: String(max) }) : translate('builderInspector.v.tooLong')
    }
    case 'too_few':
      if (type === 'chart' && path === 'series') return translate('builderInspector.v.stackedSeries')
      return list ? translate('builderInspector.v.addAtLeast', { count: String(list.min), noun: translate(list.noun, { count: list.min }) }) : translate('builderInspector.v.addMore')
    case 'too_many':
      if (type === 'chart' && path === 'series') return translate('builderInspector.v.pieSeries')
      if (type === 'chart' && path === 'labels') return translate('builderInspector.v.chartRows')
      // The plural form whatever the number ("At most 1 panels" before translation).
      return list ? translate('builderInspector.v.atMostItems', { max: String(list.max), noun: translate(list.noun, { count: 2 }) }) : translate('builderInspector.v.tooMany')
    case 'duplicate':
      if (field === 'product_id') return translate('builderInspector.v.dupProduct')
      return translate('builderInspector.v.dupId')
    case 'out_of_range': {
      if (type === 'counter' && field === 'value') return translate('builderInspector.v.counterValue')
      if (field === 'x' || field === 'y') return translate('builderInspector.v.position')
      if (type === 'progress_bars' && field === 'value') return translate('builderInspector.v.progressValue')
      if (type === 'chart' && field === 'values') return translate('builderInspector.v.negative')
      const range = B6_NUMBERS[type]?.[path]
      return range ? translate('builderInspector.v.useRange', { min: String(range.min), max: String(range.max), unit: range.unit ? ` ${range.unit}` : '' }) : translate('builderInspector.v.outOfRange')
    }
    default: {
      if (field === 'link') return translate('builderInspector.v.sitePath')
      // B8a
      if (field === 'price') return translate('builderInspector.v.price')
      if (type === 'team' && field === 'url') return translate('builderInspector.v.teamUrl')
      if (field === 'url') return translate('builderInspector.v.sitePath')
      if (field === 'open' || field === 'close') return translate('builderInspector.v.time')
      if (field === 'data_source') return translate('builderInspector.v.dataSource')
      if (field === 'source_product_id') return translate('builderInspector.v.sourceProduct')
      if (field === 'promotion_id') return translate('builderInspector.v.chooseASale')
      if (field === 'icon') return translate('builderInspector.v.chooseIcon')
      if (field === 'media_id') return translate('builderInspector.v.libraryImage')
      if (field === 'product_id') return translate('builderInspector.v.chooseProduct')
      if (field === 'category_id') return translate('builderInspector.v.chooseCategory')
      if (type === 'chart' && field === 'values') return /^\d+$/.test(last) ? translate('builderInspector.v.enterNumber') : translate('builderInspector.v.seriesNumbers')
      if (type === 'counter' && field === 'value') return translate('builderInspector.v.enterNumber')
      const range = B6_NUMBERS[type]?.[path]
      if (range) return translate('builderInspector.v.wholeNumber', { min: String(range.min), max: String(range.max) })
      return translate('builderInspector.v.chooseOffered')
    }
  }
}

function validateB6(node: Element, add: (path: string, message: string) => void) {
  if (node.type === 'chart') {
    // B8a: the server's extra chart rule (first, so its message wins for `kind`).
    const p = node.props
    const stacked = p.kind === 'stacked-column' || p.kind === 'stacked-bar'
    if (stacked && p.data_source !== undefined && p.data_source !== 'manual') add('props.kind', translate('builderInspector.v.stackedSource'))
  }
  for (const problem of b6PropProblems(node.type, node.props)) add(`props.${problem.path}`, b6Message(node.type, problem))
}

/** B8a: the storefront's prop rules plus the server's extra ones (contract §1, backend registry notes). */
function validateB8a(node: Element, add: (path: string, message: string) => void) {
  for (const problem of b8aPropProblems(node.type, node.props)) add(`props.${problem.path}`, b6Message(node.type, problem))
  const p = node.props as Record<string, unknown>
  if (node.type === 'pricing_table' && Array.isArray(p.plans)) {
    ;(p.plans as { price?: unknown; price_text?: unknown }[]).forEach((plan, i) => {
      if (plan && plan.price === null && (typeof plan.price_text !== 'string' || plan.price_text.trim() === '')) add(`props.plans.${i}.price_text`, translate('builderInspector.v.priceText'))
    })
  }
  if (node.type === 'comparison_table') {
    const seen = new Set<string>()
    ;((p.columns as { product_id?: unknown }[] | undefined) ?? []).forEach((column, i) => {
      const id = column?.product_id
      if (typeof id !== 'string') return
      if (seen.has(id)) add(`props.columns.${i}.product_id`, translate('builderInspector.v.dupColumn'))
      seen.add(id)
    })
    ;((p.rows as { cells?: Record<string, { kind?: unknown; text?: unknown }> }[] | undefined) ?? []).forEach((row, r) => {
      for (const [columnId, cell] of Object.entries(row?.cells ?? {})) {
        if (cell?.kind === 'text' && (typeof cell.text !== 'string' || cell.text.trim() === '')) add(`props.rows.${r}.cells.${columnId}.text`, translate('builderInspector.v.cellText'))
      }
    })
  }
}

/** B8b messages the shared ones don't cover (the form and a button's action). */
function b8bMessage(type: string, problem: PropProblem): string {
  const { path, code } = problem
  const last = path.split('.').pop() ?? ''
  if (type === 'button' && path === 'action') return translate('builderInspector.v.popupOnly')
  if (last === 'reply_to') return code === 'duplicate' ? translate('builderInspector.v.replyToDup') : translate('builderInspector.v.replyToEmail')
  if (path === 'notify_email') return translate('builderInspector.v.notifyEmail')
  if (last === 'min' || last === 'max') return code === 'out_of_range' && last === 'max' ? translate('builderInspector.v.maxBelowMin') : translate('builderInspector.v.numberUpTo')
  if (last === 'max_length') return translate('builderInspector.v.maxLength', { min: String(B8B_LIMITS.formMaxLength.min), max: String(B8B_LIMITS.formMaxLength.max) })
  if (code === 'required') {
    if (path === 'submit_label') return translate('builderInspector.v.enterButtonText')
    if (path === 'success_message') return translate('builderInspector.v.thankYou')
    if (path === 'consent.text') return translate('builderInspector.v.consent')
  }
  if (path === 'consent.link') return translate('builderInspector.v.consentLink')
  return b6Message(type, problem)
}

function validateB8b(node: Element, add: (path: string, message: string) => void, context?: DocumentContext) {
  for (const problem of b8bPropProblems(node.type, node.props, context)) add(`props.${problem.path}`, b8bMessage(node.type, problem))
}

/** P2a: the order form's messages. */
export function orderFormMessage(problem: PropProblem): string {
  const { path, code } = problem
  const { quantityDefault, quantityMax } = ORDER_FORM_LIMITS
  switch (path) {
    case 'product_id':
      return translate('builderInspector.v.orderProduct')
    case 'quantity.default':
      return translate('builderInspector.v.orderDefault', { min: String(quantityDefault.min), max: String(quantityDefault.max) })
    case 'quantity.max':
      return translate('builderInspector.v.orderMax', { min: String(quantityMax.min), max: String(quantityMax.max) })
    case 'upsell.product_id':
      return code === 'duplicate' ? translate('builderInspector.v.upsellOther') : translate('builderInspector.v.upsellProduct')
  }
  if (code === 'required') {
    if (path === 'button_label') return translate('builderInspector.v.enterButtonText')
    if (path === 'success_message') return translate('builderInspector.v.thankYou')
    if (path === 'upsell.label') return translate('builderInspector.v.upsellLabel')
  }
  if (code === 'too_long') {
    const max = (ORDER_FORM_TEXT_LIMITS as Record<string, number>)[path]
    return max ? translate('builderInspector.v.atMost', { max: String(max) }) : translate('builderInspector.v.tooLong')
  }
  return translate('builderInspector.v.chooseOption')
}

function validateElement(node: Element, add: (path: string, message: string) => void, icons: readonly string[], context?: DocumentContext, template: StoreTemplateKey | null = null) {
  // B18: the text effect (heading, text, cta) and the card hover (product listings), whatever the type's own rules.
  validateB18(node, add)
  // B19: the slow zoom (Ken Burns) of pictures (the scroll story and gallery check theirs with their own rules).
  if (!B19_TYPES.has(node.type)) for (const problem of kenBurnsProblems(node.type, node.props)) add(problem.path, problem.message)
  if (B14_TYPES.has(node.type)) {
    // B14: live text and the store page main parts (the field and the listing scope depend on the page).
    for (const problem of b14Problems(node.type, node.props, template, context === 'template')) add(problem.path, problem.message)
    return
  }
  if (CHECKOUT_TYPES.has(node.type)) {
    // CB1–CB3: the checkout's own parts and the store's own inputs.
    for (const problem of checkoutPartProblems(node.type, node.props)) add(problem.path, problem.message)
    return
  }
  if (ORDER_TYPES.has(node.type)) {
    // OP1: the order page's own parts.
    for (const problem of orderPartProblems(node.type, node.props)) add(problem.path, problem.message)
    return
  }
  if (CART_TYPES.has(node.type)) {
    // CP1: the cart page's own parts.
    for (const problem of cartPartProblems(node.type, node.props)) add(problem.path, problem.message)
    return
  }
  if (PAGE_PART_TYPE_SET.has(node.type)) {
    // PP1: the blog post page's and the "page not found" page's own parts.
    for (const problem of pagePartProblems(node.type, node.props)) add(problem.path, problem.message)
    return
  }
  if (LISTING_TYPES.has(node.type)) {
    // LP1: a listing page's own parts.
    for (const problem of listingPartProblems(node.type, node.props)) add(problem.path, problem.message)
    return
  }
  if (P2A_TYPES.has(node.type)) {
    for (const problem of orderFormPropProblems(node.props)) add(`props.${problem.path}`, orderFormMessage(problem))
    return
  }
  if (B8B_TYPES.has(node.type)) return validateB8b(node, add, context)
  if (B17_TYPES.has(node.type)) {
    // B17: ornament, payment badges, delivery promise, Bangla date.
    for (const problem of b17PropProblems(node.type, node.props)) add(`props.${problem.path}`, b17Message(node.type, problem))
    return
  }
  if (B19_TYPES.has(node.type)) {
    // B19: scroll story and horizontal gallery (missing pictures are page check warnings, not problems).
    for (const problem of b19PropProblems(node.type, node.props)) add(`props.${problem.path}`, b19Message(node.type, problem))
    return
  }
  if (B20_TYPES.has(node.type)) {
    // B20: animated icon and illustration (an empty label / alt is a decorative graphic, not a problem).
    for (const problem of b20PropProblems(node.type, node.props)) add(`props.${problem.path}`, b20Message(node.type, problem))
    return
  }
  if (B4_TYPES.has(node.type)) return validateB4(node, add, icons)
  if (B6_TYPES.has(node.type)) return validateB6(node, add)
  if (B8A_TYPES.has(node.type)) return validateB8a(node, add)
  switch (node.type) {
    case 'heading':
      textRule(node.props.text, 1, TEXT_LIMITS.heading, 'props.text', add, translate('builderInspector.v.headingText'))
      intRule(node.props.level, 1, 6, 'props.level', add)
      validateLink(node.props.link, false, add)
      return
    case 'text':
      textRule(node.props.html ?? '', 0, TEXT_LIMITS.text, 'props.html', add, '')
      return
    case 'image':
      if (node.props.media_id !== null && !isUuid(node.props.media_id)) add('props.media_id', translate('builderInspector.v.libraryImage'))
      // RP: the optional phone picture (null / missing = the same picture on phones).
      if (node.props.mobile_media_id != null && !isUuid(node.props.mobile_media_id)) add('props.mobile_media_id', translate('builderInspector.v.libraryImage'))
      textRule(node.props.alt ?? '', 0, TEXT_LIMITS.alt, 'props.alt', add, '')
      validateLink(node.props.link, false, add)
      enumRule(node.props.aspect, ENUMS.imageAspect, 'props.aspect', add)
      enumRule(node.props.fit, ENUMS.imageFit, 'props.fit', add)
      return
    case 'button':
      textRule(node.props.label, 1, TEXT_LIMITS.buttonLabel, 'props.label', add, translate('builderInspector.v.enterButtonText'))
      validateLink(node.props.link, true, add)
      enumRule(node.props.variant, ENUMS.buttonVariant, 'props.variant', add)
      enumRule(node.props.size, ENUMS.buttonSize, 'props.size', add)
      if (typeof node.props.full_width !== 'boolean') add('props.full_width', translate('builderInspector.v.fullWidth'))
      validateB8b(node, add, context)
      return
    case 'divider':
      enumRule(node.props.line, ENUMS.dividerLine, 'props.line', add)
      intRule(node.props.thickness, DIVIDER_THICKNESS.min, DIVIDER_THICKNESS.max, 'props.thickness', add)
      intRule(node.props.width, DIVIDER_WIDTH.min, DIVIDER_WIDTH.max, 'props.width', add)
      if (normalizeColor(node.props.color) === undefined) add('props.color', translate('builderInspector.v.colourOrTheme', { example: '#e5e7eb' }))
      enumRule(node.props.align, ENUMS.dividerAlign, 'props.align', add)
      return
    case 'spacer':
      return
    case 'inner_row':
      if (node.columns.length < 1 || node.columns.length > 6) add('columns', translate('builderInspector.v.rowColumns'))
      return
    default:
      if (isWrappedSectionType(node.type)) validateWrapped(node as WrappedElement, add)
  }
}

function validateSchedule(node: Section | Element, add: (path: string, message: string) => void) {
  const schedule = node.schedule
  if (schedule === null) return
  const times: Partial<Record<'starts_at' | 'ends_at', number>> = {}
  for (const key of ['starts_at', 'ends_at'] as const) {
    const value = schedule[key]
    if (value === null) continue
    if (!INSTANT.test(value) || Number.isNaN(Date.parse(value))) add(`schedule.${key}`, translate('builderInspector.v.dateTime'))
    else times[key] = Date.parse(value)
  }
  if (times.starts_at !== undefined && times.ends_at !== undefined && times.ends_at <= times.starts_at) add('schedule.ends_at', translate('builderInspector.v.endAfterStart'))
}

function validateTranslations(node: Section | Element, add: (path: string, message: string) => void) {
  for (const [locale, texts] of Object.entries(node.translations ?? {})) {
    for (const [field, text] of Object.entries(texts ?? {})) {
      const max = translationLimit(node.type, field)
      if (max !== undefined && typeof text === 'string' && text.length > max) add(`translations.${locale}.${field}`, translate('builderInspector.v.atMost', { max: String(max) }))
    }
  }
}

function validateColumn(node: Column, add: (path: string, message: string) => void) {
  for (const device of BREAKPOINTS) {
    const width = node.width[device]
    if (width === undefined && device !== 'base') continue
    if (normalizeWidthValue(width) === undefined) add(`width.${device}`, translate('builderInspector.v.columnWidth'))
  }
}

/** Client-side checks of one node; empty = valid. `icons`: the icon names the server accepts (default: the storefront's). B8b `context`: a button's "close the popup" is for popups only. */
export function validateNode(node: BuilderNode, options: { icons?: readonly string[]; context?: DocumentContext; /** B14: the store page of a template document (null / absent: a normal page). */ template?: StoreTemplateKey | null } = {}): Problem[] {
  const problems: Problem[] = []
  const add = (path: string, message: string) => {
    if (!problems.some((p) => p.path === path)) problems.push({ path, message })
  }
  if (!NODE_ID.test(node.id)) add('id', translate('builderInspector.v.id'))

  if (node.type === 'column') {
    validateColumn(node, add)
    return problems
  }
  if (node.type === 'section') {
    enumRule(node.props.layout, ENUMS.layout, 'props.layout', add)
    if (node.props.anchor !== null && !ANCHOR_PATTERN.test(node.props.anchor)) add('props.anchor', translate('builderInspector.v.anchor'))
    if (node.columns.length < 1 || node.columns.length > 6) add('columns', translate('builderInspector.v.rowColumns'))
    // B6: sticky and the shape dividers.
    const { sticky } = node.props
    if (sticky !== undefined && typeof sticky !== 'boolean') add('props.sticky', translate('builderInspector.v.onOff'))
    for (const edge of ['shape_top', 'shape_bottom'] as const) {
      const shape = node.props[edge]
      if (shape != null && normalizeSectionShape(shape) === null) add(`props.${edge}`, translate('builderInspector.v.shape', { min: String(B6_LIMITS.shapeHeight.min), max: String(B6_LIMITS.shapeHeight.max) }))
    }
  } else {
    validateElement(node, add, options.icons ?? ICON_NAMES, options.context, options.template ?? null)
  }
  validateSchedule(node, add)
  // B13: who sees it (the server also checks that districts and campaigns exist).
  for (const problem of audienceProblems(node.audience)) add(problem.path, problem.message)
  validateTranslations(node, add)
  return problems
}
