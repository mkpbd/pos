/*
 * B14 editor model (pure): plain words for the live text fields and the store page main parts
 * (product listing, blog post, order summary, page-not-found message), and friendly messages for
 * their problems. Keys, fields, enums and the prop rules are the storefront's
 * (`@/storefront/builder/templates/types`, `b14PropProblems` / `dynamicFieldAllowed` in validate.ts).
 */

import { fieldsFor, type CheckoutCardRadius, type CheckoutInputStyle, type CheckoutLabelStyle, type CheckoutOptionStyle, type CheckoutSectionStyle, type DynamicTextField, type DynamicTextFormat, type DynamicTextTag, type ProductListingFilters, type ProductListingScope, type StoreTemplateKey, type SummaryPosition } from '@/storefront/builder/templates/types'
import type { SortKey } from '@/storefront/types'
import { b14PropProblems, dynamicFieldAllowed, type PropProblem } from '@/storefront/builder/prop-problems'
import { B14_LIMITS, B14_TEXT_LIMITS } from '@/storefront/builder/validate'
import { translate } from '@/i18n/use-i18n'
import { translatedLabels, withLabels } from './b18-motion'

export const B14_TYPES: ReadonlySet<string> = new Set(['dynamic_text', 'product_listing', 'blog_post_body', 'order_summary', 'not_found_message', 'cart_body', 'checkout_body'])

/** The store pages whose main part is the product listing (its scope is "this page's products" there). */
export const LISTING_TEMPLATES: readonly StoreTemplateKey[] = ['shop', 'category', 'brand', 'search']

export const isListingTemplate = (template: StoreTemplateKey | null): boolean => template !== null && LISTING_TEMPLATES.includes(template)

/* ----------------------------------------------------------------------------------------------
 * Live text ("Text from this page")
 * -------------------------------------------------------------------------------------------- */

type Source = 'category' | 'brand' | 'search' | 'post' | 'order' | 'store'

/** The field picker's groups, in the order they are listed (the page's own source first, the store last). */
export const FIELD_SOURCES: { source: Source; label: string }[] = withLabels('builderForms.b14.source', 'source', [{ source: 'category' }, { source: 'brand' }, { source: 'search' }, { source: 'post' }, { source: 'order' }, { source: 'store' }] as const)

export const FIELD_LABELS: Record<DynamicTextField, string> = translatedLabels('builderForms.b14.field', ['store.name', 'store.phone', 'store.email', 'store.address', 'category.name', 'category.description', 'category.product_count', 'brand.name', 'brand.description', 'brand.product_count', 'search.query', 'search.result_count', 'post.title', 'post.excerpt', 'post.author', 'post.published_at', 'post.reading_time', 'post.category', 'order.number', 'order.status', 'order.total', 'order.placed_at', 'order.customer_first_name', 'order.payment_method', 'order.delivery_eta'])

export const fieldLabel = (field: string): string => FIELD_LABELS[field as DynamicTextField] ?? field

/** The fields a document may use, grouped for the picker (empty groups left out). */
export function fieldGroups(template: StoreTemplateKey | null): { source: Source; label: string; fields: { value: DynamicTextField; label: string }[] }[] {
  const fields = fieldsFor(template)
  return FIELD_SOURCES.map((group) => ({
    ...group,
    fields: fields.filter((f) => f.startsWith(`${group.source}.`)).map((value) => ({ value, label: FIELD_LABELS[value] ?? value })),
  })).filter((group) => group.fields.length > 0)
}

export const TAG_OPTIONS: { value: DynamicTextTag; label: string }[] = withLabels('builderForms.b14.tag', 'value', [{ value: 'p' }, { value: 'h1' }, { value: 'h2' }, { value: 'h3' }, { value: 'span' }] as const)

/** B23c: where the cart / checkout summary sits on wide screens. */
export const SUMMARY_POSITIONS: { value: SummaryPosition; label: string }[] = withLabels('builderForms.b14.summary', 'value', [{ value: 'right' }, { value: 'left' }] as const)

/** How the checkout's delivery and payment choices, and the boxes around its parts, look. */
export const CHECKOUT_OPTION_STYLES: { value: CheckoutOptionStyle; label: string }[] = withLabels('builderForms.b14.optionStyle', 'value', [{ value: 'cards' }, { value: 'grid' }, { value: 'list' }] as const)
export const CHECKOUT_SECTION_STYLES: { value: CheckoutSectionStyle; label: string }[] = withLabels('builderForms.b14.sectionStyle', 'value', [{ value: 'filled' }, { value: 'outlined' }, { value: 'plain' }] as const)
/** CF3: the boxes' corners, the input boxes and where the field names go. */
export const CHECKOUT_CARD_RADII: { value: CheckoutCardRadius; label: string }[] = withLabels('builderForms.b14.cardRadius', 'value', [{ value: 'theme' }, { value: 'none' }, { value: 'small' }, { value: 'large' }] as const)
export const CHECKOUT_INPUT_STYLES: { value: CheckoutInputStyle; label: string }[] = withLabels('builderForms.b14.inputStyle', 'value', [{ value: 'outlined' }, { value: 'filled' }, { value: 'underline' }] as const)
export const CHECKOUT_LABEL_STYLES: { value: CheckoutLabelStyle; label: string }[] = withLabels('builderForms.b14.labelStyle', 'value', [{ value: 'above' }, { value: 'inside' }] as const)

export const FORMAT_OPTIONS: { value: DynamicTextFormat; label: string }[] = withLabels('builderForms.b14.format', 'value', [{ value: 'default' }, { value: 'money' }, { value: 'number' }, { value: 'date' }] as const)

/* ----------------------------------------------------------------------------------------------
 * Product listing
 * -------------------------------------------------------------------------------------------- */

/** The scopes a normal page chooses from (store page templates show "this page's products"). */
export const PAGE_SCOPES: { value: Exclude<ProductListingScope, 'current'>; label: string }[] = withLabels('builderForms.b14.scope', 'value', [{ value: 'all' }, { value: 'categories' }, { value: 'brands' }, { value: 'on_sale' }, { value: 'new_arrivals' }] as const)

/** What "this page's products" means on each listing template. */
export const CURRENT_SCOPE_TEXT: Partial<Record<StoreTemplateKey, string>> = translatedLabels('builderForms.b14.currentScope', ['shop', 'category', 'brand', 'search'])

export const FILTER_OPTIONS: { key: keyof ProductListingFilters; label: string }[] = withLabels('builderForms.b14.filter', 'key', [{ key: 'price' }, { key: 'category' }, { key: 'brand' }, { key: 'attributes' }, { key: 'availability' }, { key: 'on_sale' }] as const)

export const FILTER_LAYOUTS = withLabels('builderForms.b14.filterLayout', 'value', [{ value: 'sidebar' }, { value: 'top' }, { value: 'drawer' }] as const)

export const SORT_OPTIONS: { value: SortKey; label: string }[] = withLabels('builderForms.b14.sort', 'value', [{ value: 'featured' }, { value: 'popularity' }, { value: 'latest' }, { value: 'price_asc' }, { value: 'price_desc' }, { value: 'name' }, { value: 'rating' }] as const)

export const PAGINATION_OPTIONS = withLabels('builderForms.b14.pagination', 'value', [{ value: 'pages' }, { value: 'load_more' }] as const)

/** CAT1: the page's description and subcategories above a listing template's products. */
export const LISTING_DESCRIPTIONS = withLabels('builderForms.b14.listingDescription', 'value', [{ value: 'none' }, { value: 'short' }, { value: 'full' }] as const)

export const LISTING_SUBCATEGORIES = withLabels('builderForms.b14.listingSubcategories', 'value', [{ value: 'none' }, { value: 'chips' }, { value: 'tiles' }] as const)

export const PER_PAGE_OPTIONS = B14_LIMITS.perPage.map((n) => ({
  value: String(n),
  get label() {
    return translate('builderForms.b14.perPage', { n })
  },
}))

export const COLUMN_DEVICES = withLabels('builderForms.b14.device', 'device', [{ device: 'desktop' }, { device: 'tablet' }, { device: 'mobile' }] as const)

/** The products-per-row choices of a device (the theme's listing ranges). */
export function columnOptions(device: 'desktop' | 'tablet' | 'mobile'): { value: string; label: string }[] {
  const { min, max } = B14_LIMITS.columns[device]
  return Array.from({ length: max - min + 1 }, (_, i) => min + i).map((n) => ({ value: String(n), label: translate('builderForms.b14.perRow', { n }) }))
}

/** An id ticked or unticked in a scope list (kept in the order chosen, at most 20). */
export function toggleId(ids: readonly string[], id: string, on: boolean): string[] {
  const rest = ids.filter((x) => x !== id)
  return on ? [...rest, id].slice(0, B14_LIMITS.scopeIds.max) : rest
}

/* ----------------------------------------------------------------------------------------------
 * Problems
 * -------------------------------------------------------------------------------------------- */

const NAMES: Record<string, string> = translatedLabels('builderForms.b14.name', ['prefix', 'suffix', 'fallback', 'heading', 'text'])

/** A friendly message for a B14 prop problem. */
export function b14Message(type: string, problem: PropProblem): string {
  const field = problem.path.split('.')[0] ?? ''
  if (problem.code === 'too_long') {
    const max = (B14_TEXT_LIMITS as Record<string, Record<string, number>>)[type]?.[field]
    return max ? translate('builderForms.b14.problem.tooLongField', { name: NAMES[field] ?? translate('builderForms.b14.problem.this'), max }) : translate('builderForms.b14.problem.tooLong')
  }
  switch (`${type}.${field}`) {
    case 'dynamic_text.field':
      return translate('builderForms.b14.problem.chooseField')
    case 'product_listing.category_ids':
      if (problem.code === 'too_few') return translate('builderForms.b14.problem.categoryFew')
      if (problem.code === 'too_many') return translate('builderForms.b14.problem.categoryMany', { max: B14_LIMITS.scopeIds.max })
      return translate('builderForms.b14.problem.categoryGone')
    case 'product_listing.brand_ids':
      if (problem.code === 'too_few') return translate('builderForms.b14.problem.brandFew')
      if (problem.code === 'too_many') return translate('builderForms.b14.problem.brandMany', { max: B14_LIMITS.scopeIds.max })
      return translate('builderForms.b14.problem.brandGone')
    case 'product_listing.per_page':
      return translate('builderForms.b14.problem.perPage')
    case 'product_listing.columns':
      return translate('builderForms.b14.problem.columns')
  }
  return problem.code === 'invalid' && (field.startsWith('show_') || field === 'filters') ? translate('builderForms.b14.problem.onOff') : translate('builderForms.b14.problem.option')
}

/**
 * Every B14 problem of a node (props, the live text field of this page, the listing's scope):
 * `{path: 'props.<field>', message}`. `template` = the store page of the document (null: a normal page).
 */
export function b14Problems(type: string, props: unknown, template: StoreTemplateKey | null, isTemplate: boolean): { path: string; message: string }[] {
  const out = b14PropProblems(type, props).map((problem) => ({ path: `props.${problem.path}`, message: b14Message(type, problem) }))
  const p = (props ?? {}) as Record<string, unknown>
  if (type === 'dynamic_text' && !out.some((x) => x.path === 'props.field') && !dynamicFieldAllowed(p.field, template)) {
    out.push({ path: 'props.field', message: translate('builderForms.b14.problem.fieldMissing', { field: fieldLabel(String(p.field)) }) })
  }
  if (type === 'product_listing' && !out.some((x) => x.path === 'props.scope')) {
    if (isListingTemplate(template) && p.scope !== 'current') out.push({ path: 'props.scope', message: translate('builderForms.b14.problem.listingScope') })
    else if (!isListingTemplate(template) && p.scope === 'current') {
      out.push({ path: 'props.scope', message: isTemplate ? translate('builderForms.b14.problem.noCurrent') : translate('builderForms.b14.problem.chooseScope') })
    }
  }
  return out
}
