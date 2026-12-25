/*
 * The client mirror of the server's prop rules (backend ElementRegistry and the *ElementProps classes): every
 * problem with an element's, popup's or page's settings, for the editor's save check and page
 * check. Only the editor needs this; what the renderer itself trusts or drops is in ./validate.ts.
 */

import { CHECKOUT_FIELD_READ_ONLY_KINDS, CHECKOUT_OPTIONAL_FIELDS, CHECKOUT_PART_ENUMS, CHECKOUT_PART_TEXT, isCheckoutPartType, standardPartFields } from './templates/checkout-parts'
import { CART_PART_BOXES, CART_PART_DEFAULTS, CART_PART_TEXT_LIMITS, isCartPartType } from './templates/cart-parts'
import {
  isListingPartType,
  LISTING_PART_BOXES,
  LISTING_PART_COLUMNS,
  LISTING_PART_DESCRIPTIONS,
  LISTING_PART_FILTER_LAYOUTS,
  LISTING_PART_FILTERS,
  LISTING_PART_FLAGS,
  LISTING_PART_PAGINATIONS,
  LISTING_PART_PER_PAGE,
  LISTING_PART_SORTS,
  LISTING_PART_SUBCATEGORIES,
} from './templates/listing-parts'
import { isPagePartType, PAGE_PART_DEFAULTS, PAGE_PART_TEXT_LIMITS } from './templates/page-parts'
import { isOrderPartType, isStandardOrderField, ORDER_FIXED_FIELDS, ORDER_LINES_MAX, ORDER_PART_ENUMS, ORDER_PART_FIELDS, ORDER_PART_TEXT } from './templates/order-parts'
import { ICON_NAMES } from './icons'
import { fieldsFor, type StoreTemplateKey } from './templates/types'
import type { DocumentContext } from './types'
import {
  B14_ENUMS,
  B14_LIMITS,
  B14_TEXT_LIMITS,
  B17_ENUMS,
  B17_LIMITS,
  B17_TEXT_LIMITS,
  B18_ENUMS,
  B18_LIMITS,
  B19_ENUMS,
  B19_LIMITS,
  B19_TEXT_LIMITS,
  B20_ENUMS,
  B20_HEX_COLOR,
  B20_LIMITS,
  B20_TEXT_LIMITS,
  B6_ENUMS,
  B6_LIMITS,
  B6_TEXT_LIMITS,
  B8A_ENUMS,
  B8A_LIMITS,
  B8A_TEXT_LIMITS,
  B8B_ENUMS,
  B8B_LIMITS,
  B8B_TEXT_LIMITS,
  canonicalAddress,
  CYCLE_EFFECTS,
  FORM_OPTION_KINDS,
  hasOneDecimal,
  hasTwoDecimals,
  isEmailAddress,
  isInt,
  isMoneyString,
  isNumber,
  isObject,
  isoOrNull,
  isPopupPath,
  isStoreSource,
  isTime,
  isUuid,
  ITEM_ID,
  LANG,
  normalizeCardHover,
  normalizeColor,
  type Obj,
  oneOf,
  ORDER_FORM_ENUMS,
  ORDER_FORM_LIMITS,
  ORDER_FORM_TEXT_LIMITS,
  safeLink,
  safeUrl,
  SCROLL_PROGRESS_CONTEXTS,
  SEO_LIMITS,
  teamLinkUrl,
  textEffectSource,
} from './validate'

/** One problem with an element's props: the prop path (`items.2.title`) and a short code. */
export type PropProblem = { path: string; code: 'required' | 'invalid' | 'too_long' | 'too_few' | 'too_many' | 'out_of_range' | 'duplicate' }

type Problems = PropProblem[]

function text(problems: Problems, path: string, value: unknown, max: number, required = false) {
  if (typeof value !== 'string') problems.push({ path, code: 'invalid' })
  else if (value.length > max) problems.push({ path, code: 'too_long' })
  else if (required && value.trim() === '') problems.push({ path, code: 'required' })
}

function nullableText(problems: Problems, path: string, value: unknown, max: number) {
  if (value !== null) text(problems, path, value, max)
}

function enumOf(problems: Problems, path: string, value: unknown, options: readonly string[]) {
  if (!oneOf(value, options)) problems.push({ path, code: 'invalid' })
}

function flag(problems: Problems, path: string, value: unknown) {
  if (typeof value !== 'boolean') problems.push({ path, code: 'invalid' })
}

function int(problems: Problems, path: string, value: unknown, range: { min: number; max: number }) {
  if (!isInt(value, range.min, range.max)) problems.push({ path, code: isNumber(value) ? 'out_of_range' : 'invalid' })
}

function link(problems: Problems, path: string, value: unknown) {
  if (value !== null && !safeLink(value)) problems.push({ path, code: 'invalid' })
}

function icon(problems: Problems, path: string, value: unknown, nullable = false) {
  if (nullable && value === null) return
  if (!(ICON_NAMES as readonly unknown[]).includes(value)) problems.push({ path, code: 'invalid' })
}

function uuid(problems: Problems, path: string, value: unknown) {
  if (value === null || value === undefined || value === '') problems.push({ path, code: 'required' })
  else if (!isUuid(value)) problems.push({ path, code: 'invalid' })
}

/** Checks a list prop's shape and count, then each item with `each` (path `list.<index>`). */
function list(problems: Problems, path: string, value: unknown, range: { min: number; max: number }, each: (item: Obj, at: string) => void) {
  if (!Array.isArray(value)) {
    problems.push({ path, code: 'invalid' })
    return
  }
  if (value.length < range.min) problems.push({ path, code: 'too_few' })
  if (value.length > range.max) problems.push({ path, code: 'too_many' })
  const seen = new Set<string>()
  value.forEach((item, index) => {
    const at = `${path}.${index}`
    if (!isObject(item)) {
      problems.push({ path: at, code: 'invalid' })
      return
    }
    if (typeof item.id !== 'string' || !ITEM_ID.test(item.id)) problems.push({ path: `${at}.id`, code: 'invalid' })
    else if (seen.has(item.id)) problems.push({ path: `${at}.id`, code: 'duplicate' })
    else seen.add(item.id)
    each(item, at)
  })
}

/** Chart props: shape, counts, lengths and the pie / donut rules (contract §3). */
export function chartProblems(p: Obj): Problems {
  const problems: Problems = []
  const L = B6_TEXT_LIMITS.chart
  enumOf(problems, 'kind', p.kind, B6_ENUMS.chartKind)
  text(problems, 'title', p.title, L.title)
  text(problems, 'description', p.description, L.description)
  const labels = Array.isArray(p.labels) ? p.labels : null
  if (!labels) problems.push({ path: 'labels', code: 'invalid' })
  else {
    if (labels.length < B6_LIMITS.chartLabels.min) problems.push({ path: 'labels', code: 'too_few' })
    if (labels.length > B6_LIMITS.chartLabels.max) problems.push({ path: 'labels', code: 'too_many' })
    labels.forEach((label, i) => text(problems, `labels.${i}`, label, L['labels.*'], true))
  }
  list(problems, 'series', p.series, B6_LIMITS.chartSeries, (series, at) => {
    text(problems, `${at}.name`, series.name, L['series.*.name'])
    if (!Array.isArray(series.values)) problems.push({ path: `${at}.values`, code: 'invalid' })
    else {
      if (labels && series.values.length !== labels.length) problems.push({ path: `${at}.values`, code: 'invalid' })
      series.values.forEach((v, i) => {
        if (!isNumber(v) || Math.abs(v) > 1e12) problems.push({ path: `${at}.values.${i}`, code: 'invalid' })
      })
    }
  })
  const stacked = p.kind === 'stacked-column' || p.kind === 'stacked-bar'
  // B8a: a store source draws one series, so it is never stacked.
  if (stacked && isStoreSource(p.data_source)) problems.push({ path: 'kind', code: 'invalid' })
  if (stacked && !isStoreSource(p.data_source)) {
    // B8a: stacked kinds compare 2–6 parts of a whole; a negative part has no place in a stack.
    if (Array.isArray(p.series) && p.series.length < B8A_LIMITS.stackedSeries.min) problems.push({ path: 'series', code: 'too_few' })
    if (Array.isArray(p.series))
      p.series.forEach((series: unknown, s: number) => {
        if (isObject(series) && Array.isArray(series.values))
          series.values.forEach((v, i) => {
            if (isNumber(v) && v < 0) problems.push({ path: `series.${s}.values.${i}`, code: 'out_of_range' })
          })
      })
  }
  // B8a: absent on older documents (= manual).
  if (p.data_source !== undefined) enumOf(problems, 'data_source', p.data_source, B8A_ENUMS.chartDataSource)
  if (p.source_product_id !== undefined && p.source_product_id !== null) {
    // One product's reviews: a rating-breakdown chart only.
    if (!isUuid(p.source_product_id) || p.data_source !== 'store.rating_breakdown') problems.push({ path: 'source_product_id', code: 'invalid' })
  }
  if (p.kind === 'pie' || p.kind === 'donut') {
    if (Array.isArray(p.series) && p.series.length !== 1) problems.push({ path: 'series', code: 'too_many' })
    if (labels && labels.length > B6_LIMITS.chartPieLabels) problems.push({ path: 'labels', code: 'too_many' })
    if (Array.isArray(p.series))
      p.series.forEach((series: unknown, s: number) => {
        if (isObject(series) && Array.isArray(series.values))
          series.values.forEach((v, i) => {
            if (isNumber(v) && v < 0) problems.push({ path: `series.${s}.values.${i}`, code: 'out_of_range' })
          })
      })
  }
  text(problems, 'unit', p.unit, L.unit)
  enumOf(problems, 'unit_position', p.unit_position, B6_ENUMS.chartUnitPosition)
  flag(problems, 'y_starts_at_zero', p.y_starts_at_zero)
  enumOf(problems, 'show_values', p.show_values, B6_ENUMS.chartShowValues)
  flag(problems, 'show_legend', p.show_legend)
  flag(problems, 'show_table', p.show_table)
  int(problems, 'height', p.height, B6_LIMITS.chartHeight)
  return problems
}

/**
 * The client mirror of the server's B6 prop rules: every problem with an element's props (empty =
 * valid). The editor uses it for live validation; the server still decides on save. Types this
 * function does not know return [].
 */
export function b6PropProblems(type: string, props: unknown): PropProblem[] {
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const T = B6_TEXT_LIMITS
  switch (type) {
    case 'accordion':
      list(problems, 'items', p.items, B6_LIMITS.accordionItems, (item, at) => {
        text(problems, `${at}.title`, item.title, T.accordion['items.*.title'], true)
        text(problems, `${at}.html`, item.html, T.accordion['items.*.html'])
      })
      flag(problems, 'open_first', p.open_first)
      flag(problems, 'allow_multiple', p.allow_multiple)
      enumOf(problems, 'style', p.style, B6_ENUMS.accordionStyle)
      break
    case 'tabs':
      list(problems, 'items', p.items, B6_LIMITS.tabsItems, (item, at) => {
        text(problems, `${at}.title`, item.title, T.tabs['items.*.title'], true)
        text(problems, `${at}.html`, item.html, T.tabs['items.*.html'])
      })
      enumOf(problems, 'layout', p.layout, B6_ENUMS.tabsLayout)
      break
    case 'icon_box':
      icon(problems, 'icon', p.icon)
      text(problems, 'title', p.title, T.icon_box.title)
      text(problems, 'text', p.text, T.icon_box.text)
      link(problems, 'link', p.link)
      enumOf(problems, 'layout', p.layout, B6_ENUMS.iconBoxLayout)
      enumOf(problems, 'icon_style', p.icon_style, B6_ENUMS.iconStyle)
      break
    case 'icon_list':
      list(problems, 'items', p.items, B6_LIMITS.iconListItems, (item, at) => {
        icon(problems, `${at}.icon`, item.icon)
        text(problems, `${at}.text`, item.text, T.icon_list['items.*.text'], true)
        link(problems, `${at}.link`, item.link)
      })
      enumOf(problems, 'layout', p.layout, B6_ENUMS.iconListLayout)
      break
    case 'quote':
      text(problems, 'text', p.text, T.quote.text, true)
      text(problems, 'author', p.author, T.quote.author)
      text(problems, 'role', p.role, T.quote.role)
      enumOf(problems, 'style', p.style, B6_ENUMS.quoteStyle)
      break
    case 'notice':
      enumOf(problems, 'tone', p.tone, B6_ENUMS.noticeTone)
      text(problems, 'title', p.title, T.notice.title)
      text(problems, 'text', p.text, T.notice.text)
      flag(problems, 'show_icon', p.show_icon)
      break
    case 'counter':
      list(problems, 'items', p.items, B6_LIMITS.counterItems, (item, at) => {
        if (!hasTwoDecimals(item.value) || item.value < B6_LIMITS.counterValue.min || item.value > B6_LIMITS.counterValue.max)
          problems.push({ path: `${at}.value`, code: isNumber(item.value) ? 'out_of_range' : 'invalid' })
        text(problems, `${at}.prefix`, item.prefix, T.counter['items.*.prefix'])
        text(problems, `${at}.suffix`, item.suffix, T.counter['items.*.suffix'])
        text(problems, `${at}.label`, item.label, T.counter['items.*.label'])
      })
      flag(problems, 'animate', p.animate)
      break
    case 'steps':
      list(problems, 'items', p.items, B6_LIMITS.stepsItems, (item, at) => {
        text(problems, `${at}.title`, item.title, T.steps['items.*.title'], true)
        text(problems, `${at}.text`, item.text, T.steps['items.*.text'])
        icon(problems, `${at}.icon`, item.icon, true)
      })
      enumOf(problems, 'layout', p.layout, B6_ENUMS.stepsLayout)
      flag(problems, 'numbered', p.numbered)
      break
    case 'chart':
      return chartProblems(p)
    case 'gallery':
      list(problems, 'images', p.images, B6_LIMITS.galleryImages, (item, at) => {
        uuid(problems, `${at}.media_id`, item.media_id)
        text(problems, `${at}.alt`, item.alt, T.gallery['images.*.alt'])
        text(problems, `${at}.caption`, item.caption, T.gallery['images.*.caption'])
      })
      if (!isObject(p.columns) || !isInt(p.columns.base, B6_LIMITS.galleryColumns.min, B6_LIMITS.galleryColumns.max)) problems.push({ path: 'columns.base', code: 'invalid' })
      else {
        for (const device of ['tablet', 'mobile'] as const) {
          const v = p.columns[device]
          if (v !== undefined && !isInt(v, 1, B6_LIMITS.galleryColumns.max)) problems.push({ path: `columns.${device}`, code: 'invalid' })
        }
      }
      enumOf(problems, 'aspect', p.aspect, B6_ENUMS.galleryAspect)
      flag(problems, 'lightbox', p.lightbox)
      enumOf(problems, 'gap', p.gap, B6_ENUMS.galleryGap)
      break
    case 'image_carousel':
      list(problems, 'images', p.images, B6_LIMITS.carouselImages, (item, at) => {
        uuid(problems, `${at}.media_id`, item.media_id)
        text(problems, `${at}.alt`, item.alt, T.image_carousel['images.*.alt'])
        text(problems, `${at}.caption`, item.caption, T.image_carousel['images.*.caption'])
        link(problems, `${at}.link`, item.link)
      })
      int(problems, 'autoplay', p.autoplay, B6_LIMITS.carouselAutoplay)
      flag(problems, 'show_dots', p.show_dots)
      flag(problems, 'show_arrows', p.show_arrows)
      enumOf(problems, 'aspect', p.aspect, B6_ENUMS.galleryAspect)
      break
    case 'logo_carousel':
      list(problems, 'logos', p.logos, B6_LIMITS.logos, (item, at) => {
        uuid(problems, `${at}.media_id`, item.media_id)
        text(problems, `${at}.alt`, item.alt, T.logo_carousel['logos.*.alt'])
        link(problems, `${at}.link`, item.link)
      })
      flag(problems, 'grayscale', p.grayscale)
      enumOf(problems, 'speed', p.speed, B6_ENUMS.speed)
      break
    case 'map':
      text(problems, 'query', p.query, T.map.query, true)
      text(problems, 'title', p.title, T.map.title)
      int(problems, 'height', p.height, B6_LIMITS.mapHeight)
      int(problems, 'zoom', p.zoom, B6_LIMITS.mapZoom)
      break
    case 'category_card':
      uuid(problems, 'category_id', p.category_id)
      if (p.media_id !== null && !isUuid(p.media_id)) problems.push({ path: 'media_id', code: 'invalid' })
      nullableText(problems, 'title', p.title, T.category_card.title)
      text(problems, 'button_label', p.button_label, T.category_card.button_label)
      enumOf(problems, 'layout', p.layout, B6_ENUMS.categoryCardLayout)
      break
    case 'product_spotlight':
      uuid(problems, 'product_id', p.product_id)
      enumOf(problems, 'layout', p.layout, B6_ENUMS.spotlightLayout)
      flag(problems, 'show_description', p.show_description)
      text(problems, 'badge', p.badge, T.product_spotlight.badge)
      break
    case 'shop_the_look':
      uuid(problems, 'media_id', p.media_id)
      text(problems, 'alt', p.alt, T.shop_the_look.alt)
      text(problems, 'title', p.title, T.shop_the_look.title)
      list(problems, 'hotspots', p.hotspots, B6_LIMITS.hotspots, (item, at) => {
        for (const axis of ['x', 'y'] as const) {
          const v = item[axis]
          if (!hasTwoDecimals(v) || v < 0 || v > 100) problems.push({ path: `${at}.${axis}`, code: isNumber(v) ? 'out_of_range' : 'invalid' })
        }
        uuid(problems, `${at}.product_id`, item.product_id)
      })
      break
    case 'trust_badges':
      list(problems, 'items', p.items, B6_LIMITS.trustBadges, (item, at) => {
        icon(problems, `${at}.icon`, item.icon)
        text(problems, `${at}.title`, item.title, T.trust_badges['items.*.title'], true)
        text(problems, `${at}.text`, item.text, T.trust_badges['items.*.text'])
        // B17: optional; the key is absent when unset.
        if ('link' in item) link(problems, `${at}.link`, item.link)
      })
      enumOf(problems, 'style', p.style, B6_ENUMS.trustBadgesStyle)
      break
    case 'recently_viewed':
      text(problems, 'title', p.title, T.recently_viewed.title)
      int(problems, 'limit', p.limit, B6_LIMITS.recentlyViewed)
      break
    case 'marquee':
      list(problems, 'items', p.items, B6_LIMITS.marqueeItems, (item, at) => text(problems, `${at}.text`, item.text, T.marquee['items.*.text'], true))
      enumOf(problems, 'speed', p.speed, B6_ENUMS.speed)
      enumOf(problems, 'direction', p.direction, B6_ENUMS.marqueeDirection)
      enumOf(problems, 'separator', p.separator, B6_ENUMS.marqueeSeparator)
      break
    default:
      // B8a types (and [] for every other type), so callers of this function check them too.
      return b8aPropProblems(type, props)
  }
  return problems
}

function columnsProblems(problems: Problems, value: unknown, range: { min: number; max: number }) {
  if (!isObject(value) || !isInt(value.base, range.min, range.max)) {
    problems.push({ path: 'columns.base', code: isObject(value) && isNumber(value.base) ? 'out_of_range' : 'invalid' })
    return
  }
  for (const device of ['tablet', 'mobile'] as const) {
    const v = value[device]
    if (v !== undefined && !isInt(v, 1, range.max)) problems.push({ path: `columns.${device}`, code: 'invalid' })
  }
}

/** `null | {label, url}` with a safe url (B8a buttons). */
function button(problems: Problems, path: string, value: unknown, max: number) {
  if (value === null) return
  if (!isObject(value)) {
    problems.push({ path, code: 'invalid' })
    return
  }
  text(problems, `${path}.label`, value.label, max, true)
  if (!safeUrl(value.url)) problems.push({ path: `${path}.url`, code: 'invalid' })
}

function nullableUuid(problems: Problems, path: string, value: unknown) {
  if (value !== null && !isUuid(value)) problems.push({ path, code: 'invalid' })
}

const WEEK = B8A_ENUMS.weekDay

/**
 * The client mirror of the server's B8a prop rules (empty = valid). Types this function does not
 * know return []. `b6PropProblems` falls through to it, so existing callers check B8a types too.
 */
export function b8aPropProblems(type: string, props: unknown): PropProblem[] {
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const T = B8A_TEXT_LIMITS
  switch (type) {
    case 'pricing_table':
      list(problems, 'plans', p.plans, B8A_LIMITS.plans, (plan, at) => {
        const L = T.pricing_table
        text(problems, `${at}.name`, plan.name, L['plans.*.name'], true)
        if (plan.price !== null && !isMoneyString(plan.price)) problems.push({ path: `${at}.price`, code: 'invalid' })
        text(problems, `${at}.price_text`, plan.price_text, L['plans.*.price_text'])
        text(problems, `${at}.period`, plan.period, L['plans.*.period'])
        text(problems, `${at}.description`, plan.description, L['plans.*.description'])
        list(problems, `${at}.features`, plan.features, B8A_LIMITS.planFeatures, (feature, f) => {
          text(problems, `${f}.text`, feature.text, L['plans.*.features.*.text'], true)
          flag(problems, `${f}.included`, feature.included)
        })
        button(problems, `${at}.button`, plan.button, L['plans.*.button.label'])
        flag(problems, `${at}.highlighted`, plan.highlighted)
        text(problems, `${at}.badge`, plan.badge, L['plans.*.badge'])
      })
      break
    case 'before_after': {
      const L = T.before_after
      for (const side of ['before', 'after'] as const) {
        const image = p[side]
        if (!isObject(image)) problems.push({ path: side, code: 'invalid' })
        else {
          uuid(problems, `${side}.media_id`, image.media_id)
          text(problems, `${side}.alt`, image.alt, L[`${side}.alt`])
        }
      }
      text(problems, 'before_label', p.before_label, L.before_label)
      text(problems, 'after_label', p.after_label, L.after_label)
      int(problems, 'start', p.start, B8A_LIMITS.beforeAfterStart)
      enumOf(problems, 'orientation', p.orientation, B8A_ENUMS.beforeAfterOrientation)
      enumOf(problems, 'aspect', p.aspect, B8A_ENUMS.beforeAfterAspect)
      break
    }
    case 'comparison_table': {
      const L = T.comparison_table
      const columnIds: string[] = []
      list(problems, 'columns', p.columns, B8A_LIMITS.comparisonColumns, (column, at) => {
        if (typeof column.id === 'string') columnIds.push(column.id)
        text(problems, `${at}.title`, column.title, L['columns.*.title'], true)
        nullableUuid(problems, `${at}.product_id`, column.product_id)
        flag(problems, `${at}.highlighted`, column.highlighted)
      })
      list(problems, 'rows', p.rows, B8A_LIMITS.comparisonRows, (row, at) => {
        text(problems, `${at}.label`, row.label, L['rows.*.label'], true)
        if (!isObject(row.cells)) {
          problems.push({ path: `${at}.cells`, code: 'invalid' })
          return
        }
        const cells = row.cells
        for (const key of Object.keys(cells)) if (!columnIds.includes(key)) problems.push({ path: `${at}.cells.${key}`, code: 'invalid' })
        for (const id of columnIds) {
          const cell = cells[id]
          if (!isObject(cell)) {
            problems.push({ path: `${at}.cells.${id}`, code: 'required' })
            continue
          }
          enumOf(problems, `${at}.cells.${id}.kind`, cell.kind, B8A_ENUMS.comparisonCell)
          text(problems, `${at}.cells.${id}.text`, cell.text, L['rows.*.cells.*.text'])
        }
      })
      flag(problems, 'show_prices', p.show_prices)
      flag(problems, 'show_buttons', p.show_buttons)
      break
    }
    case 'flash_sale_bar':
      nullableUuid(problems, 'promotion_id', p.promotion_id)
      text(problems, 'title', p.title, T.flash_sale_bar.title)
      text(problems, 'text', p.text, T.flash_sale_bar.text)
      flag(problems, 'show_products', p.show_products)
      int(problems, 'product_limit', p.product_limit, B8A_LIMITS.flashSaleProducts)
      enumOf(problems, 'style', p.style, B8A_ENUMS.flashSaleStyle)
      button(problems, 'button', p.button, T.flash_sale_bar['button.label'])
      break
    case 'bundle': {
      const products = new Set<string>()
      list(problems, 'items', p.items, B8A_LIMITS.bundleItems, (item, at) => {
        uuid(problems, `${at}.product_id`, item.product_id)
        if (isUuid(item.product_id)) {
          if (products.has(item.product_id)) problems.push({ path: `${at}.product_id`, code: 'duplicate' })
          products.add(item.product_id)
        }
      })
      text(problems, 'title', p.title, T.bundle.title)
      text(problems, 'text', p.text, T.bundle.text)
      text(problems, 'button_label', p.button_label, T.bundle.button_label)
      break
    }
    case 'team':
      list(problems, 'members', p.members, B8A_LIMITS.teamMembers, (member, at) => {
        const L = T.team
        nullableUuid(problems, `${at}.media_id`, member.media_id)
        text(problems, `${at}.name`, member.name, L['members.*.name'], true)
        text(problems, `${at}.role`, member.role, L['members.*.role'])
        text(problems, `${at}.bio`, member.bio, L['members.*.bio'])
        list(problems, `${at}.links`, member.links, B8A_LIMITS.teamLinks, (item, l) => {
          enumOf(problems, `${l}.kind`, item.kind, B8A_ENUMS.teamLinkKind)
          if (oneOf(item.kind, B8A_ENUMS.teamLinkKind) && !teamLinkUrl(item.kind, item.url)) problems.push({ path: `${l}.url`, code: 'invalid' })
        })
      })
      columnsProblems(problems, p.columns, B8A_LIMITS.teamColumns)
      enumOf(problems, 'style', p.style, B8A_ENUMS.teamStyle)
      break
    case 'review_wall':
      enumOf(problems, 'source', p.source, B8A_ENUMS.reviewSource)
      if (p.source === 'product') uuid(problems, 'product_id', p.product_id)
      else nullableUuid(problems, 'product_id', p.product_id)
      int(problems, 'min_rating', p.min_rating, B8A_LIMITS.reviewMinRating)
      int(problems, 'limit', p.limit, B8A_LIMITS.reviewLimit)
      enumOf(problems, 'layout', p.layout, B8A_ENUMS.reviewLayout)
      flag(problems, 'show_product', p.show_product)
      flag(problems, 'show_summary', p.show_summary)
      text(problems, 'title', p.title, T.review_wall.title)
      break
    case 'photo_grid':
      list(problems, 'images', p.images, B8A_LIMITS.photoImages, (image, at) => {
        uuid(problems, `${at}.media_id`, image.media_id)
        text(problems, `${at}.alt`, image.alt, T.photo_grid['images.*.alt'])
        link(problems, `${at}.link`, image.link)
      })
      columnsProblems(problems, p.columns, B8A_LIMITS.photoColumns)
      enumOf(problems, 'gap', p.gap, B8A_ENUMS.photoGap)
      if (p.profile !== null) {
        if (!isObject(p.profile)) problems.push({ path: 'profile', code: 'invalid' })
        else {
          text(problems, 'profile.label', p.profile.label, T.photo_grid['profile.label'], true)
          if (!safeUrl(p.profile.url)) problems.push({ path: 'profile.url', code: 'invalid' })
        }
      }
      enumOf(problems, 'hover', p.hover, B8A_ENUMS.photoHover)
      break
    case 'store_hours':
      if (!Array.isArray(p.days)) problems.push({ path: 'days', code: 'invalid' })
      else if (p.days.length !== WEEK.length) problems.push({ path: 'days', code: p.days.length < WEEK.length ? 'too_few' : 'too_many' })
      else
        p.days.forEach((day: unknown, i: number) => {
          const at = `days.${i}`
          if (!isObject(day)) {
            problems.push({ path: at, code: 'invalid' })
            return
          }
          if (day.day !== WEEK[i]) problems.push({ path: `${at}.day`, code: 'invalid' })
          flag(problems, `${at}.closed`, day.closed)
          if (!isTime(day.open)) problems.push({ path: `${at}.open`, code: 'invalid' })
          if (!isTime(day.close)) problems.push({ path: `${at}.close`, code: 'invalid' })
        })
      text(problems, 'title', p.title, T.store_hours.title)
      text(problems, 'note', p.note, T.store_hours.note)
      flag(problems, 'show_open_now', p.show_open_now)
      flag(problems, 'highlight_today', p.highlight_today)
      enumOf(problems, 'week_starts', p.week_starts, B8A_ENUMS.weekStarts)
      break
    case 'progress_bars':
      list(problems, 'items', p.items, B8A_LIMITS.progressItems, (item, at) => {
        text(problems, `${at}.label`, item.label, T.progress_bars['items.*.label'], true)
        if (!hasOneDecimal(item.value) || item.value < B8A_LIMITS.progressValue.min || item.value > B8A_LIMITS.progressValue.max)
          problems.push({ path: `${at}.value`, code: isNumber(item.value) ? 'out_of_range' : 'invalid' })
      })
      enumOf(problems, 'style', p.style, B8A_ENUMS.progressStyle)
      flag(problems, 'show_value', p.show_value)
      flag(problems, 'animate', p.animate)
      break
    default:
      return []
  }
  return problems
}

/** Every problem with an element's props, B6, B8a and B8b rules (empty = valid; unknown types []). */
export function elementPropProblems(type: string, props: unknown): PropProblem[] {
  return [
    ...b18PropProblems(type, props),
    ...b6PropProblems(type, props),
    ...b8bPropProblems(type, props),
    ...(type === 'order_form' ? orderFormPropProblems(props) : []),
    ...b17PropProblems(type, props),
    ...b14PropProblems(type, props),
    ...checkoutPartPropProblems(type, props),
    ...orderPartPropProblems(type, props),
    ...cartPartPropProblems(type, props),
    ...listingPartPropProblems(type, props),
    ...pagePartPropProblems(type, props),
    ...b19PropProblems(type, props),
    ...b20PropProblems(type, props),
  ]
}

/** Every problem with a popup's settings (paths like `trigger.delay_seconds`, `pages.paths.2`); empty = valid. */
export function popupSettingsProblems(value: unknown): PropProblem[] {
  if (!isObject(value)) return [{ path: '', code: 'invalid' }]
  const problems: Problems = []
  const v = value
  const L = B8B_LIMITS
  enumOf(problems, 'layout', v.layout, B8B_ENUMS.popupLayout)
  enumOf(problems, 'position', v.position, B8B_ENUMS.popupPosition)
  enumOf(problems, 'width', v.width, B8B_ENUMS.popupWidth)
  flag(problems, 'overlay', v.overlay)
  flag(problems, 'close_on_overlay', v.close_on_overlay)
  if (!isObject(v.trigger)) problems.push({ path: 'trigger', code: 'invalid' })
  else {
    enumOf(problems, 'trigger.kind', v.trigger.kind, B8B_ENUMS.popupTrigger)
    int(problems, 'trigger.delay_seconds', v.trigger.delay_seconds, L.popupDelay)
    int(problems, 'trigger.scroll_percent', v.trigger.scroll_percent, L.popupScroll)
  }
  if (!isObject(v.frequency)) problems.push({ path: 'frequency', code: 'invalid' })
  else {
    enumOf(problems, 'frequency.kind', v.frequency.kind, B8B_ENUMS.popupFrequency)
    int(problems, 'frequency.days', v.frequency.days, L.popupDays)
  }
  flag(problems, 'stop_after_action', v.stop_after_action)
  if (!isObject(v.pages)) problems.push({ path: 'pages', code: 'invalid' })
  else {
    enumOf(problems, 'pages.kind', v.pages.kind, B8B_ENUMS.popupPages)
    const paths = v.pages.paths
    if (!Array.isArray(paths)) problems.push({ path: 'pages.paths', code: 'invalid' })
    else {
      if (paths.length > L.popupPaths.max) problems.push({ path: 'pages.paths', code: 'too_many' })
      if (v.pages.kind === 'paths' && paths.length === 0) problems.push({ path: 'pages.paths', code: 'too_few' })
      const seen = new Set<string>()
      paths.forEach((path, index) => {
        if (!isPopupPath(path)) problems.push({ path: `pages.paths.${index}`, code: typeof path === 'string' && path.length > L.popupPathLength ? 'too_long' : 'invalid' })
        else if (seen.has(path)) problems.push({ path: `pages.paths.${index}`, code: 'duplicate' })
        else seen.add(path)
      })
    }
  }
  enumOf(problems, 'devices', v.devices, B8B_ENUMS.popupDevices)
  enumOf(problems, 'audience', v.audience, B8B_ENUMS.popupAudience)
  int(problems, 'priority', v.priority, L.popupPriority)
  text(problems, 'label', v.label, B8B_TEXT_LIMITS.popup.label)
  if (v.translations !== undefined && !isObject(v.translations)) problems.push({ path: 'translations', code: 'invalid' })
  else if (isObject(v.translations)) {
    for (const [locale, entry] of Object.entries(v.translations)) {
      if (!isObject(entry)) problems.push({ path: `translations.${locale}`, code: 'invalid' })
      else if (entry.label !== undefined) text(problems, `translations.${locale}.label`, entry.label, B8B_TEXT_LIMITS.popup.label)
    }
  }
  for (const key of ['starts_at', 'ends_at'] as const) {
    if (v[key] !== null && v[key] !== undefined && isoOrNull(v[key]) === null) problems.push({ path: key, code: 'invalid' })
  }
  const starts = isoOrNull(v.starts_at)
  const ends = isoOrNull(v.ends_at)
  if (starts && ends && Date.parse(ends) <= Date.parse(starts)) problems.push({ path: 'ends_at', code: 'out_of_range' })
  return problems
}

function nullableNumber(problems: Problems, path: string, value: unknown) {
  if (value === null) return
  if (!isNumber(value)) problems.push({ path, code: 'invalid' })
  else if (value < B8B_LIMITS.formNumber.min || value > B8B_LIMITS.formNumber.max || !hasTwoDecimals(value)) problems.push({ path, code: 'out_of_range' })
}

/**
 * The client mirror of the server's B8b prop rules (empty = valid): the form element and a
 * button's optional `action` (`dismiss` only in context `popup`, checked when `context` is given).
 * Types this function does not know return [].
 */
export function b8bPropProblems(type: string, props: unknown, context?: string): PropProblem[] {
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const T = B8B_TEXT_LIMITS.form
  switch (type) {
    case 'button':
      if (p.action !== undefined) enumOf(problems, 'action', p.action, B8B_ENUMS.buttonAction)
      if (p.action === 'dismiss' && context !== undefined && context !== 'popup') problems.push({ path: 'action', code: 'invalid' })
      break
    case 'form': {
      text(problems, 'title', p.title, T.title)
      text(problems, 'text', p.text, T.text)
      let replyTo = 0
      list(problems, 'fields', p.fields, B8B_LIMITS.formFields, (field, at) => {
        const kind = oneOf(field.kind, B8B_ENUMS.formFieldKind)
        if (!kind) problems.push({ path: `${at}.kind`, code: 'invalid' })
        text(problems, `${at}.label`, field.label, T['fields.*.label'], true)
        text(problems, `${at}.placeholder`, field.placeholder, T['fields.*.placeholder'])
        text(problems, `${at}.help`, field.help, T['fields.*.help'])
        flag(problems, `${at}.required`, field.required)
        if (kind && FORM_OPTION_KINDS.includes(kind)) {
          list(problems, `${at}.options`, field.options, B8B_LIMITS.formOptions, (option, o) => text(problems, `${o}.label`, option.label, T['fields.*.options.*.label'], true))
        } else if (!Array.isArray(field.options) || field.options.length > 0) problems.push({ path: `${at}.options`, code: 'invalid' })
        if (kind === 'number') {
          nullableNumber(problems, `${at}.min`, field.min)
          nullableNumber(problems, `${at}.max`, field.max)
          if (isNumber(field.min) && isNumber(field.max) && field.min > field.max) problems.push({ path: `${at}.max`, code: 'out_of_range' })
        } else {
          if (field.min !== null) problems.push({ path: `${at}.min`, code: 'invalid' })
          if (field.max !== null) problems.push({ path: `${at}.max`, code: 'invalid' })
        }
        if (kind === 'text' || kind === 'textarea') {
          if (field.max_length !== null) int(problems, `${at}.max_length`, field.max_length, B8B_LIMITS.formMaxLength)
        } else if (field.max_length !== null) problems.push({ path: `${at}.max_length`, code: 'invalid' })
        if (typeof field.reply_to !== 'boolean') problems.push({ path: `${at}.reply_to`, code: 'invalid' })
        else if (field.reply_to) {
          if (kind !== 'email') problems.push({ path: `${at}.reply_to`, code: 'invalid' })
          else if (++replyTo > 1) problems.push({ path: `${at}.reply_to`, code: 'duplicate' })
        }
      })
      text(problems, 'submit_label', p.submit_label, T.submit_label, true)
      text(problems, 'success_message', p.success_message, T.success_message, true)
      if (p.consent !== null) {
        if (!isObject(p.consent)) problems.push({ path: 'consent', code: 'invalid' })
        else {
          text(problems, 'consent.text', p.consent.text, T['consent.text'], true)
          link(problems, 'consent.link', p.consent.link)
        }
      }
      if (p.notify_email !== null && !isEmailAddress(p.notify_email)) problems.push({ path: 'notify_email', code: 'invalid' })
      enumOf(problems, 'layout', p.layout, B8B_ENUMS.formLayout)
      break
    }
  }
  return problems
}

/**
 * The client mirror of the server's order_form prop rules (empty = valid). `product_id` is
 * required (the element is invalid until a product is chosen); the add-on must be another product.
 */
export function orderFormPropProblems(props: unknown): PropProblem[] {
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const T = ORDER_FORM_TEXT_LIMITS
  uuid(problems, 'product_id', p.product_id)
  text(problems, 'title', p.title, T.title)
  text(problems, 'text', p.text, T.text)
  flag(problems, 'show_variants', p.show_variants)
  if (!isObject(p.quantity)) problems.push({ path: 'quantity', code: 'invalid' })
  else {
    int(problems, 'quantity.default', p.quantity.default, ORDER_FORM_LIMITS.quantityDefault)
    int(problems, 'quantity.max', p.quantity.max, ORDER_FORM_LIMITS.quantityMax)
    if (isNumber(p.quantity.default) && isNumber(p.quantity.max) && p.quantity.default > p.quantity.max) problems.push({ path: 'quantity.max', code: 'out_of_range' })
  }
  if (!isObject(p.fields)) problems.push({ path: 'fields', code: 'invalid' })
  else {
    enumOf(problems, 'fields.email', p.fields.email, ORDER_FORM_ENUMS.email)
    enumOf(problems, 'fields.note', p.fields.note, ORDER_FORM_ENUMS.note)
  }
  enumOf(problems, 'payment', p.payment, ORDER_FORM_ENUMS.payment)
  text(problems, 'button_label', p.button_label, T.button_label, true)
  text(problems, 'success_message', p.success_message, T.success_message, true)
  if (p.upsell !== null) {
    if (!isObject(p.upsell)) problems.push({ path: 'upsell', code: 'invalid' })
    else {
      uuid(problems, 'upsell.product_id', p.upsell.product_id)
      if (isUuid(p.upsell.product_id) && p.upsell.product_id === p.product_id) problems.push({ path: 'upsell.product_id', code: 'duplicate' })
      text(problems, 'upsell.label', p.upsell.label, T['upsell.label'], true)
    }
  }
  enumOf(problems, 'layout', p.layout, ORDER_FORM_ENUMS.layout)
  return problems
}

/** What the server would refuse in `seo` (paths relative to `seo`): too long, not text, a bad image, a non-boolean noindex. */
export function seoProblems(value: unknown): PropProblem[] {
  if (value === undefined || value === null) return []
  if (!isObject(value)) return [{ path: '', code: 'invalid' }]
  const problems: PropProblem[] = []
  const text = (path: string, raw: unknown, max: number) => {
    if (raw === undefined || raw === null) return
    if (typeof raw !== 'string') problems.push({ path, code: 'invalid' })
    else if (raw.length > max) problems.push({ path, code: 'too_long' })
  }
  text('title', value.title, SEO_LIMITS.title)
  text('description', value.description, SEO_LIMITS.description)
  if (value.image !== undefined && value.image !== null && !(isObject(value.image) && isUuid(value.image.media_id))) problems.push({ path: 'image', code: 'invalid' })
  if (value.noindex !== undefined && typeof value.noindex !== 'boolean') problems.push({ path: 'noindex', code: 'invalid' })
  if (value.nofollow !== undefined && typeof value.nofollow !== 'boolean') problems.push({ path: 'nofollow', code: 'invalid' })
  if (value.canonical !== undefined && value.canonical !== null && !(typeof value.canonical === 'string' && (value.canonical.trim() === '' || canonicalAddress(value.canonical.trim())))) problems.push({ path: 'canonical', code: 'invalid' })
  if (value.translations !== undefined) {
    if (!isObject(value.translations)) problems.push({ path: 'translations', code: 'invalid' })
    else
      for (const [lang, entry] of Object.entries(value.translations)) {
        if (!LANG.test(lang) || !isObject(entry)) {
          problems.push({ path: `translations.${lang}`, code: 'invalid' })
          continue
        }
        text(`translations.${lang}.title`, entry.title, SEO_LIMITS.title)
        text(`translations.${lang}.description`, entry.description, SEO_LIMITS.description)
      }
  }
  return problems
}

function color(problems: Problems, path: string, value: unknown, nullable = false) {
  if (nullable && value === null) return
  if (!normalizeColor(value)) problems.push({ path, code: value === null || value === undefined ? 'required' : 'invalid' })
}

/** A colour added after the element was first released: missing in older designs, null = none. */
function optionalColor(problems: Problems, path: string, value: unknown) {
  if (value !== undefined) color(problems, path, value, true)
}

/** The client mirror of the server's B17 prop rules (empty = valid; other types []). */
export function b17PropProblems(type: string, props: unknown): PropProblem[] {
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const E = B17_ENUMS
  switch (type) {
    case 'ornament':
      enumOf(problems, 'name', p.name, E.ornamentName)
      color(problems, 'color', p.color)
      color(problems, 'secondary_color', p.secondary_color, true)
      int(problems, 'size', p.size, B17_LIMITS.ornamentSize)
      enumOf(problems, 'align', p.align, E.align)
      enumOf(problems, 'flip', p.flip, E.ornamentFlip)
      int(problems, 'opacity', p.opacity, B17_LIMITS.ornamentOpacity)
      flag(problems, 'repeat', p.repeat)
      if (p.repeat === true && oneOf(p.name, E.ornamentName) && !oneOf(p.name, E.ornamentRepeatable)) problems.push({ path: 'repeat', code: 'invalid' })
      break
    case 'payment_badges': {
      text(problems, 'title', p.title, B17_TEXT_LIMITS.payment_badges.title)
      flag(problems, 'show_store_methods', p.show_store_methods)
      if (!Array.isArray(p.wallets)) problems.push({ path: 'wallets', code: 'invalid' })
      else {
        const seen = new Set<unknown>()
        p.wallets.forEach((wallet, i) => {
          if (!oneOf(wallet, E.paymentWallet)) problems.push({ path: `wallets.${i}`, code: 'invalid' })
          else if (seen.has(wallet)) problems.push({ path: `wallets.${i}`, code: 'duplicate' })
          seen.add(wallet)
        })
      }
      text(problems, 'note', p.note, B17_TEXT_LIMITS.payment_badges.note)
      enumOf(problems, 'style', p.style, E.paymentStyle)
      enumOf(problems, 'align', p.align, E.align)
      optionalColor(problems, 'accent_color', p.accent_color)
      break
    }
    case 'delivery_promise':
      text(problems, 'title', p.title, B17_TEXT_LIMITS.delivery_promise.title)
      if (p.zones !== 'all') {
        if (!Array.isArray(p.zones)) problems.push({ path: 'zones', code: 'invalid' })
        else {
          if (p.zones.length < B17_LIMITS.deliveryZones.min) problems.push({ path: 'zones', code: 'too_few' })
          if (p.zones.length > B17_LIMITS.deliveryZones.max) problems.push({ path: 'zones', code: 'too_many' })
          const seen = new Set<unknown>()
          p.zones.forEach((zone, i) => {
            if (!isUuid(zone)) problems.push({ path: `zones.${i}`, code: 'invalid' })
            else if (seen.has(zone)) problems.push({ path: `zones.${i}`, code: 'duplicate' })
            seen.add(zone)
          })
        }
      }
      flag(problems, 'show_price', p.show_price)
      flag(problems, 'show_cod', p.show_cod)
      flag(problems, 'show_free_over', p.show_free_over)
      enumOf(problems, 'layout', p.layout, E.deliveryLayout)
      optionalColor(problems, 'accent_color', p.accent_color)
      break
    case 'bangla_date':
      text(problems, 'prefix', p.prefix, B17_TEXT_LIMITS.bangla_date.prefix)
      flag(problems, 'show_gregorian', p.show_gregorian)
      flag(problems, 'show_hijri', p.show_hijri)
      enumOf(problems, 'style', p.style, E.banglaDateStyle)
      enumOf(problems, 'align', p.align, E.align)
      break
    default:
      return []
  }
  return problems
}

/** The client mirror of the server's B14 prop rules (empty = valid; other types []). Field-per-template checks: dynamicFieldAllowed. */
export function b14PropProblems(type: string, props: unknown): PropProblem[] {
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const E = B14_ENUMS
  switch (type) {
    case 'dynamic_text': {
      const L = B14_TEXT_LIMITS.dynamic_text
      enumOf(problems, 'field', p.field, E.dynamicField)
      enumOf(problems, 'tag', p.tag, E.dynamicTag)
      text(problems, 'prefix', p.prefix, L.prefix)
      text(problems, 'suffix', p.suffix, L.suffix)
      text(problems, 'fallback', p.fallback, L.fallback)
      enumOf(problems, 'format', p.format, E.dynamicFormat)
      break
    }
    case 'product_listing': {
      enumOf(problems, 'scope', p.scope, E.listingScope)
      for (const [key, wanted] of [['category_ids', 'categories'], ['brand_ids', 'brands']] as const) {
        const ids = p[key]
        if (!Array.isArray(ids)) {
          problems.push({ path: key, code: 'invalid' })
          continue
        }
        if (p.scope === wanted && ids.length < B14_LIMITS.scopeIds.min) problems.push({ path: key, code: 'too_few' })
        if (ids.length > B14_LIMITS.scopeIds.max) problems.push({ path: key, code: 'too_many' })
        const seen = new Set<unknown>()
        ids.forEach((id, i) => {
          if (!isUuid(id)) problems.push({ path: `${key}.${i}`, code: 'invalid' })
          else if (seen.has(id)) problems.push({ path: `${key}.${i}`, code: 'duplicate' })
          seen.add(id)
        })
      }
      if (!isObject(p.filters)) problems.push({ path: 'filters', code: 'invalid' })
      else for (const key of E.listingFilters) flag(problems, `filters.${key}`, p.filters[key])
      enumOf(problems, 'filter_layout', p.filter_layout, E.filterLayout)
      enumOf(problems, 'sort_default', p.sort_default, E.listingSort)
      if (!(B14_LIMITS.perPage as readonly unknown[]).includes(p.per_page)) problems.push({ path: 'per_page', code: isNumber(p.per_page) ? 'out_of_range' : 'invalid' })
      if (!isObject(p.columns)) problems.push({ path: 'columns', code: 'invalid' })
      else for (const device of ['desktop', 'tablet', 'mobile'] as const) int(problems, `columns.${device}`, p.columns[device], B14_LIMITS.columns[device])
      flag(problems, 'show_count', p.show_count)
      enumOf(problems, 'pagination', p.pagination, E.listingPagination)
      // CAT1: missing in designs made before these choices existed.
      for (const key of ['show_breadcrumbs', 'show_banner', 'show_heading', 'show_sort', 'show_per_page', 'show_view']) if (p[key] !== undefined) flag(problems, key, p[key])
      if (p.description !== undefined) enumOf(problems, 'description', p.description, E.listingDescription)
      if (p.subcategories !== undefined) enumOf(problems, 'subcategories', p.subcategories, E.listingSubcategories)
      break
    }
    case 'blog_post_body':
      for (const key of ['show_cover', 'show_meta', 'show_share', 'show_related']) flag(problems, key, p[key])
      break
    case 'order_summary':
      for (const key of ['show_timeline', 'show_items', 'show_address', 'show_delivery']) flag(problems, key, p[key])
      break
    case 'not_found_message':
      text(problems, 'heading', p.heading, B14_TEXT_LIMITS.not_found_message.heading)
      text(problems, 'text', p.text, B14_TEXT_LIMITS.not_found_message.text)
      flag(problems, 'show_search', p.show_search)
      flag(problems, 'show_links', p.show_links)
      break
    case 'cart_body':
    case 'checkout_body':
      enumOf(problems, 'summary_position', p.summary_position, E.summaryPosition)
      flag(problems, 'sticky_summary', p.sticky_summary)
      if (type === 'cart_body') for (const key of ['show_coupon', 'show_continue']) flag(problems, key, p[key])
      else {
        // Missing in designs made before these choices existed.
        for (const key of ['delivery_style', 'payment_style']) if (p[key] !== undefined) enumOf(problems, key, p[key], E.checkoutOptionStyle)
        if (p.section_style !== undefined) enumOf(problems, 'section_style', p.section_style, E.checkoutSectionStyle)
        if (p.show_icons !== undefined) flag(problems, 'show_icons', p.show_icons)
        optionalColor(problems, 'accent_color', p.accent_color)
        // CX2.
        for (const key of ['show_steps', 'show_coupon', 'show_edit_cart', 'show_trust', 'notes_open', 'mobile_bar']) if (p[key] !== undefined) flag(problems, key, p[key])
        if (p.trust_text !== undefined) text(problems, 'trust_text', p.trust_text, B14_TEXT_LIMITS.checkout_body.trust_text)
        // CF3.
        if (p.card_radius !== undefined) enumOf(problems, 'card_radius', p.card_radius, E.checkoutCardRadius)
        if (p.card_shadow !== undefined) flag(problems, 'card_shadow', p.card_shadow)
        optionalColor(problems, 'card_color', p.card_color)
        if (p.input_style !== undefined) enumOf(problems, 'input_style', p.input_style, E.checkoutInputStyle)
        if (p.label_style !== undefined) enumOf(problems, 'label_style', p.label_style, E.checkoutLabelStyle)
      }
      break
    default:
      return []
  }
  return problems
}

/** CB1–CB3: the client mirror of the server's rules for the checkout's parts and own inputs (empty = valid; other types []). */
export function checkoutPartPropProblems(type: string, props: unknown): PropProblem[] {
  if (!isCheckoutPartType(type)) return []
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const E = CHECKOUT_PART_ENUMS
  const T = CHECKOUT_PART_TEXT
  const inputs = () => {
    enumOf(problems, 'input_style', p.input_style, B14_ENUMS.checkoutInputStyle)
    enumOf(problems, 'label_style', p.label_style, B14_ENUMS.checkoutLabelStyle)
  }
  if (type !== 'checkout_field') enumOf(problems, 'box', p.box, E.box)
  if (type !== 'checkout_field' && type !== 'checkout_submit') {
    text(problems, 'title', p.title, T.title)
    flag(problems, 'show_title', p.show_title)
    if (type !== 'checkout_summary') flag(problems, 'show_number', p.show_number)
  }
  switch (type) {
    case 'checkout_contact':
    case 'checkout_address': {
      inputs()
      const known = standardPartFields(type).map((field) => field.id as string)
      const seen = new Set<unknown>()
      if (!Array.isArray(p.fields)) problems.push({ path: 'fields', code: 'invalid' })
      else
        p.fields.forEach((field: unknown, i) => {
          const at = `fields.${i}`
          if (!isObject(field) || !known.includes(String(field.id))) return void problems.push({ path: `${at}.id`, code: 'invalid' })
          if (seen.has(field.id)) problems.push({ path: `${at}.id`, code: 'duplicate' })
          seen.add(field.id)
          enumOf(problems, `${at}.width`, field.width, E.fieldWidth)
          enumOf(problems, `${at}.phone_width`, field.phone_width, E.fieldPhoneWidth)
          for (const key of ['label', 'placeholder', 'help'] as const) text(problems, `${at}.${key}`, field[key], T.part_field[key])
          flag(problems, `${at}.hidden`, field.hidden)
          if (field.hidden === true && !(CHECKOUT_OPTIONAL_FIELDS as readonly unknown[]).includes(field.id)) problems.push({ path: `${at}.hidden`, code: 'invalid' })
        })
      break
    }
    case 'checkout_delivery':
    case 'checkout_payment':
      enumOf(problems, 'option_style', p.option_style, B14_ENUMS.checkoutOptionStyle)
      flag(problems, 'show_icons', p.show_icons)
      optionalColor(problems, 'accent_color', p.accent_color)
      break
    case 'checkout_extra':
      inputs()
      break
    case 'checkout_notes':
      inputs()
      flag(problems, 'open', p.open)
      break
    case 'checkout_summary':
      for (const key of ['sticky', 'phone_first', 'show_coupon', 'show_edit_cart']) flag(problems, key, p[key])
      break
    case 'checkout_submit':
      text(problems, 'label', p.label, T.submit_label)
      enumOf(problems, 'button_size', p.button_size, E.buttonSize)
      enumOf(problems, 'button_align', p.button_align, E.buttonAlign)
      optionalColor(problems, 'button_color', p.button_color)
      optionalColor(problems, 'button_text_color', p.button_text_color)
      flag(problems, 'show_trust', p.show_trust)
      text(problems, 'trust_text', p.trust_text, T.trust_text)
      flag(problems, 'mobile_bar', p.mobile_bar)
      break
    case 'checkout_field': {
      inputs()
      const kind = oneOf(p.kind, E.fieldKind)
      if (!kind) problems.push({ path: 'kind', code: 'invalid' })
      // CB4: absent in a design made before (the server's defaults: by itself, whole row).
      if (p.place !== undefined && p.place !== '') enumOf(problems, 'place', p.place, E.fieldPlace)
      if (p.width !== undefined) enumOf(problems, 'width', p.width, E.fieldWidth)
      if (p.phone_width !== undefined) enumOf(problems, 'phone_width', p.phone_width, E.fieldPhoneWidth)
      text(problems, 'label', p.label, T.field.label, true)
      text(problems, 'placeholder', p.placeholder, T.field.placeholder)
      text(problems, 'help', p.help, T.field.help)
      for (const key of ['required', 'searchable', 'read_only']) flag(problems, key, p[key])
      if (kind && FORM_OPTION_KINDS.includes(kind)) list(problems, 'options', p.options, B8B_LIMITS.formOptions, (option, at) => text(problems, `${at}.label`, option.label, T.field.option, true))
      if (kind === 'number') {
        nullableNumber(problems, 'min', p.min)
        nullableNumber(problems, 'max', p.max)
        if (isNumber(p.min) && isNumber(p.max) && p.min > p.max) problems.push({ path: 'max', code: 'out_of_range' })
      }
      if (kind === 'text' || kind === 'textarea') {
        for (const key of ['min_length', 'max_length']) if (p[key] !== null) int(problems, key, p[key], B8B_LIMITS.formMaxLength)
        if (isNumber(p.min_length) && p.min_length > (isNumber(p.max_length) ? p.max_length : kind === 'text' ? 255 : 2000)) problems.push({ path: 'min_length', code: 'out_of_range' })
      }
      text(problems, 'default_value', p.default_value, T.field.default_value)
      const readOnly = p.read_only === true && (CHECKOUT_FIELD_READ_ONLY_KINDS as readonly unknown[]).includes(kind)
      const value = typeof p.default_value === 'string' ? p.default_value.trim() : ''
      if (value === '' && (kind === 'hidden' || readOnly)) problems.push({ path: 'default_value', code: 'required' })
      if (kind === 'number' && value !== '' && !/^-?\d{1,10}(\.\d{1,2})?$/.test(value)) problems.push({ path: 'default_value', code: 'invalid' })
      break
    }
  }
  return problems
}

/** CP1: the client mirror of the server's rules for the cart page's parts (empty = valid; other types []). */
export function cartPartPropProblems(type: string, props: unknown): PropProblem[] {
  if (!isCartPartType(type)) return []
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  if (type !== 'cart_items') enumOf(problems, 'box', p.box, CART_PART_BOXES)
  for (const [key, max] of Object.entries(CART_PART_TEXT_LIMITS[type])) text(problems, key, p[key], max)
  for (const key of Object.keys(CART_PART_DEFAULTS[type])) if (key.startsWith('show_')) flag(problems, key, p[key])
  return problems
}

/** PP1: the client mirror of the server's rules for the blog post page's and the "page not found" page's parts (empty = valid; other types []). */
export function pagePartPropProblems(type: string, props: unknown): PropProblem[] {
  if (!isPagePartType(type)) return []
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  for (const [key, max] of Object.entries(PAGE_PART_TEXT_LIMITS[type])) text(problems, key, p[key], max)
  for (const key of Object.keys(PAGE_PART_DEFAULTS[type])) if (key.startsWith('show_')) flag(problems, key, p[key])
  return problems
}

/** LP1: the client mirror of the server's rules for a listing page's parts (empty = valid; other types []). */
export function listingPartPropProblems(type: string, props: unknown): PropProblem[] {
  if (!isListingPartType(type)) return []
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  for (const key of LISTING_PART_FLAGS[type]) flag(problems, key, p[key])
  if (type === 'listing_header') {
    enumOf(problems, 'description', p.description, LISTING_PART_DESCRIPTIONS)
    enumOf(problems, 'subcategories', p.subcategories, LISTING_PART_SUBCATEGORIES)
  }
  if (type === 'listing_filters') {
    if (!isObject(p.filters)) problems.push({ path: 'filters', code: 'invalid' })
    else for (const key of LISTING_PART_FILTERS) if (p.filters[key] !== undefined) flag(problems, `filters.${key}`, p.filters[key])
    enumOf(problems, 'layout', p.layout, LISTING_PART_FILTER_LAYOUTS)
  }
  if (type === 'listing_filters' || type === 'listing_toolbar') enumOf(problems, 'box', p.box, LISTING_PART_BOXES)
  if (type === 'listing_products') {
    enumOf(problems, 'sort_default', p.sort_default, LISTING_PART_SORTS)
    if (!(LISTING_PART_PER_PAGE as readonly unknown[]).includes(p.per_page)) problems.push({ path: 'per_page', code: typeof p.per_page === 'number' ? 'out_of_range' : 'invalid' })
    if (!isObject(p.columns)) problems.push({ path: 'columns', code: 'invalid' })
    else {
      for (const device of ['desktop', 'tablet', 'mobile'] as const) {
        const value = p.columns[device]
        if (value !== undefined && !(LISTING_PART_COLUMNS[device] as readonly unknown[]).includes(value)) problems.push({ path: `columns.${device}`, code: typeof value === 'number' ? 'out_of_range' : 'invalid' })
      }
    }
    enumOf(problems, 'pagination', p.pagination, LISTING_PART_PAGINATIONS)
  }
  return problems
}

/** OP1: the client mirror of the server's rules for the order page's parts (empty = valid; other types []). */
export function orderPartPropProblems(type: string, props: unknown): PropProblem[] {
  if (!isOrderPartType(type)) return []
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const T = ORDER_PART_TEXT
  enumOf(problems, 'box', p.box, ORDER_PART_ENUMS.box)
  if (type === 'order_heading') {
    enumOf(problems, 'align', p.align, ORDER_PART_ENUMS.align)
    text(problems, 'later_title', p.later_title, T.later_title)
  } else {
    text(problems, 'title', p.title, T.title)
    flag(problems, 'show_title', p.show_title)
  }
  if (type === 'order_items') for (const key of ['show_image', 'show_variant', 'show_sku', 'show_quantity']) flag(problems, key, p[key])
  if (type === 'order_totals') for (const key of ['subtotal_label', 'tax_label', 'delivery_label', 'total_label']) text(problems, key, p[key], T.total_label)
  if (type === 'order_address') text(problems, 'pickup_title', p.pickup_title, T.title)
  if (type === 'order_timeline') {
    flag(problems, 'show_dates', p.show_dates)
    flag(problems, 'newest_first', p.newest_first)
    optionalColor(problems, 'accent_color', p.accent_color)
  }
  const standard = ORDER_PART_FIELDS[type].length
  list(problems, 'fields', p.fields, { min: 0, max: standard + ORDER_LINES_MAX }, (field, at) => {
    const known = typeof field.id === 'string' && isStandardOrderField(type, field.id)
    text(problems, `${at}.label`, field.label, T.field, !known)
    flag(problems, `${at}.hidden`, field.hidden)
    if (known && field.hidden === true && ORDER_FIXED_FIELDS.includes(String(field.id))) problems.push({ path: `${at}.hidden`, code: 'invalid' })
  })
  return problems
}

/** B14: whether a dynamic_text field may be used in a document of this template (null = a normal page: store fields only). */
export function dynamicFieldAllowed(field: unknown, template: StoreTemplateKey | null): boolean {
  return typeof field === 'string' && (fieldsFor(template) as readonly string[]).includes(field)
}

/** Problems with an element's B18 props (`text_effect`, `card_hover`); the server answers 422 for each. */
export function b18PropProblems(type: string, props: unknown): PropProblem[] {
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  if (Object.hasOwn(p, 'text_effect') && p.text_effect !== null) {
    const value = p.text_effect
    if (!(B18_ENUMS.textEffectElements as readonly string[]).includes(type) || !isObject(value)) problems.push({ path: 'text_effect', code: 'invalid' })
    else {
      const effectType = oneOf(value.type, B18_ENUMS.textEffect)
      if (!effectType) problems.push({ path: 'text_effect.type', code: 'invalid' })
      if (effectType === 'rotate_words') {
        if (!Array.isArray(value.words)) problems.push({ path: 'text_effect.words', code: value.words === undefined ? 'required' : 'invalid' })
        else {
          if (value.words.length < B18_LIMITS.textEffectWords.min) problems.push({ path: 'text_effect.words', code: 'too_few' })
          if (value.words.length > B18_LIMITS.textEffectWords.max) problems.push({ path: 'text_effect.words', code: 'too_many' })
          value.words.forEach((word: unknown, index) => {
            const at = `text_effect.words.${index}`
            if (typeof word !== 'string') problems.push({ path: at, code: 'invalid' })
            else if (word.trim() === '') problems.push({ path: at, code: 'required' })
            else if (word.trim().length > B18_LIMITS.textEffectWordLength) problems.push({ path: at, code: 'too_long' })
          })
        }
      } else if (value.words !== undefined) problems.push({ path: 'text_effect.words', code: 'invalid' })
      if (value.speed !== undefined) enumOf(problems, 'text_effect.speed', value.speed, B18_ENUMS.textEffectSpeed)
      if (value.color_role !== undefined) enumOf(problems, 'text_effect.color_role', value.color_role, B18_ENUMS.textEffectColorRole)
      if (value.cycles !== undefined) {
        if (!effectType || !CYCLE_EFFECTS.includes(effectType)) problems.push({ path: 'text_effect.cycles', code: 'invalid' })
        else if (value.cycles !== null) int(problems, 'text_effect.cycles', value.cycles, B18_LIMITS.textEffectCycles)
      }
      if (effectType === 'reveal_letters' && textEffectSource(type, p).length > B18_LIMITS.revealLettersMax) problems.push({ path: 'text_effect.type', code: 'too_long' })
    }
  }
  if (Object.hasOwn(p, 'card_hover') && p.card_hover !== null && p.card_hover !== 'none' && !normalizeCardHover(type, p.card_hover)) {
    problems.push({ path: 'card_hover', code: 'invalid' })
  }
  return problems
}

/** What the server would refuse in `scroll_progress` (paths relative to it); with `context`: 422 outside page / cms / template. */
export function scrollProgressProblems(value: unknown, context?: DocumentContext): PropProblem[] {
  if (value === undefined || value === null) return []
  if (!isObject(value) || (context !== undefined && !SCROLL_PROGRESS_CONTEXTS.includes(context))) return [{ path: '', code: 'invalid' }]
  const problems: Problems = []
  if (value.position !== undefined) enumOf(problems, 'position', value.position, B19_ENUMS.scrollProgressPosition)
  if (value.color_role !== undefined) enumOf(problems, 'color_role', value.color_role, B19_ENUMS.scrollProgressColorRole)
  if (value.thickness !== undefined) int(problems, 'thickness', value.thickness, B19_LIMITS.scrollProgressThickness)
  return problems
}

/** A step's link (`{label, url}`; null = none). */
function storyLink(problems: Problems, path: string, value: unknown) {
  if (value === undefined || value === null) return
  button(problems, path, value, B19_TEXT_LIMITS.scroll_story['steps.*.link.label'])
}

/** The client mirror of the server's B19 prop rules (empty = valid; other types []), including `ken_burns` on any type. */
export function b19PropProblems(type: string, props: unknown): PropProblem[] {
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const E = B19_ENUMS
  const kenBurnsType = (E.kenBurnsElements as readonly string[]).includes(type)
  for (const [key, options] of [
    ['ken_burns', E.kenBurns],
    ['ken_burns_direction', E.kenBurnsDirection],
  ] as const) {
    if (p[key] === undefined || p[key] === null) continue
    if (!kenBurnsType) problems.push({ path: key, code: 'invalid' })
    else enumOf(problems, key, p[key], options)
  }
  switch (type) {
    case 'scroll_story': {
      const L = B19_TEXT_LIMITS.scroll_story
      enumOf(problems, 'media_side', p.media_side, E.scrollStoryMediaSide)
      enumOf(problems, 'media_ratio', p.media_ratio, E.scrollStoryMediaRatio)
      enumOf(problems, 'transition', p.transition, E.scrollStoryTransition)
      list(problems, 'steps', p.steps, B19_LIMITS.scrollStorySteps, (step, at) => {
        nullableUuid(problems, `${at}.media_id`, step.media_id ?? null)
        text(problems, `${at}.alt`, step.alt, L['steps.*.alt'])
        text(problems, `${at}.kicker`, step.kicker, L['steps.*.kicker'])
        text(problems, `${at}.heading`, step.heading, L['steps.*.heading'], true)
        text(problems, `${at}.text`, step.text, L['steps.*.text'])
        storyLink(problems, `${at}.link`, step.link)
      })
      flag(problems, 'progress_dots', p.progress_dots)
      break
    }
    case 'horizontal_gallery': {
      const L = B19_TEXT_LIMITS.horizontal_gallery
      enumOf(problems, 'source', p.source, E.horizontalGallerySource)
      const images = p.source !== 'products'
      if (images)
        list(problems, 'items', p.items, B19_LIMITS.horizontalGalleryItems, (item, at) => {
          nullableUuid(problems, `${at}.media_id`, item.media_id ?? null)
          text(problems, `${at}.alt`, item.alt, L['items.*.alt'])
          text(problems, `${at}.caption`, item.caption, L['items.*.caption'])
          link(problems, `${at}.link`, item.link ?? null)
        })
      else if (p.items !== undefined && !Array.isArray(p.items)) problems.push({ path: 'items', code: 'invalid' })
      if (!Array.isArray(p.product_ids)) {
        if (!images || p.product_ids !== undefined) problems.push({ path: 'product_ids', code: 'invalid' })
      } else {
        const { min, max } = B19_LIMITS.horizontalGalleryProducts
        if (!images && p.product_ids.length < min) problems.push({ path: 'product_ids', code: 'too_few' })
        if (p.product_ids.length > max) problems.push({ path: 'product_ids', code: 'too_many' })
        const seen = new Set<unknown>()
        p.product_ids.forEach((id: unknown, i: number) => {
          if (!isUuid(id)) problems.push({ path: `product_ids.${i}`, code: 'invalid' })
          else if (seen.has(id)) problems.push({ path: `product_ids.${i}`, code: 'duplicate' })
          seen.add(id)
        })
      }
      enumOf(problems, 'card_width', p.card_width, E.horizontalGalleryCardWidth)
      flag(problems, 'pin', p.pin)
      flag(problems, 'show_progress', p.show_progress)
      break
    }
    default:
      break
  }
  return problems
}

/** The client mirror of the server's B20 prop rules (empty = valid; other types []). */
export function b20PropProblems(type: string, props: unknown): PropProblem[] {
  const p: Obj = isObject(props) ? props : {}
  const problems: Problems = []
  const E = B20_ENUMS
  switch (type) {
    case 'animated_icon':
      enumOf(problems, 'name', p.name, E.animatedIconName)
      enumOf(problems, 'animation', p.animation, E.animatedIconAnimation)
      enumOf(problems, 'trigger', p.trigger, E.animatedIconTrigger)
      int(problems, 'size', p.size, B20_LIMITS.iconSize)
      int(problems, 'stroke', p.stroke, B20_LIMITS.iconStroke)
      enumOf(problems, 'color_role', p.color_role, E.animatedIconColorRole)
      // `color` is required with custom; the server drops it silently otherwise.
      if (p.color_role === 'custom' && (typeof p.color !== 'string' || !B20_HEX_COLOR.test(p.color))) {
        problems.push({ path: 'color', code: p.color === undefined || p.color === null ? 'required' : 'invalid' })
      }
      enumOf(problems, 'background', p.background, E.animatedIconBackground)
      text(problems, 'label', p.label, B20_TEXT_LIMITS.animated_icon.label)
      break
    case 'illustration':
      enumOf(problems, 'name', p.name, E.illustrationName)
      enumOf(problems, 'play', p.play, E.illustrationPlay)
      enumOf(problems, 'size', p.size, E.illustrationSize)
      enumOf(problems, 'align', p.align, E.align)
      enumOf(problems, 'palette', p.palette, E.illustrationPalette)
      text(problems, 'alt', p.alt, B20_TEXT_LIMITS.illustration.alt)
      break
    default:
      break
  }
  return problems
}
