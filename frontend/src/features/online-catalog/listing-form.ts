import type { UseFormSetError } from 'react-hook-form'
import { z } from 'zod'
import { SLUG_PATTERN } from '@/features/content/slug'
import {
  BADGE_TONES,
  type BadgeTone,
  type ListingBadge,
  type ListingBadgeInput,
  type ListingState,
  type ProductListingInput,
  type ProductListingResponse,
  type RelatedInput,
  type RelatedProduct,
} from '@/features/online-catalog/api'
import { fromLocalInput, toLocalInput } from '@/features/storefront/schedule'
import { readBn, toTranslationsInput, translationsSchema, type TranslationsMap } from '@/features/translations/translations'
import { ApiError } from '@/lib/api/client'
import { handleFormError } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { translate } from '@/i18n/use-i18n'
import { say } from '@/i18n/zod-messages'
import { compareDecimal, MONEY_PATTERN } from '@/lib/money'
import { parseVideoUrl, VIDEO_URL_MAX } from '@/storefront/builder/validate'

export const MAX_SPECIFICATIONS = 30
export const MAX_RELATED = 12
export const SEO_TITLE_MAX = 70
export const SEO_DESCRIPTION_MAX = 160
export const SHORT_DESCRIPTION_MAX = 500
export const SLUG_MAX = 120
/** The product name's limit (products module). */
export const PRODUCT_NAME_MAX = 255

/** Translatable listing fields (E12b) with the base fields' limits. */
export const LISTING_TRANSLATIONS = [
  { name: 'name', max: PRODUCT_NAME_MAX },
  { name: 'short_description', max: SHORT_DESCRIPTION_MAX },
  { name: 'description_html' },
  { name: 'seo_title', max: SEO_TITLE_MAX },
  { name: 'seo_description', max: SEO_DESCRIPTION_MAX },
] as const
const LISTING_TRANSLATION_NAMES = LISTING_TRANSLATIONS.map((f) => f.name)

const LISTING_STATE_VARIANT: Record<ListingState, 'soft' | 'info' | 'success' | 'warning'> = { draft: 'soft', scheduled: 'info', live: 'success', expired: 'warning' }

/** A listing's state as a badge, in the current language. */
export function listingState(state: ListingState): { label: string; variant: 'soft' | 'info' | 'success' | 'warning' } {
  return { label: translate(`onlineCatalog.state.${state}`), variant: LISTING_STATE_VARIANT[state] }
}

/** "At most N characters." in the language on screen when the form is checked. */
const maxChars = (max: number) => say('onlineCatalog.maxChars', { max: String(max) })

/** Optional web address: empty lets the server derive one from the name. */
export const optionalSlug = z.union([z.literal(''), z.string().max(SLUG_MAX, maxChars(SLUG_MAX)).regex(SLUG_PATTERN, say('onlineCatalog.slugInvalid'))])

const pickedProduct = z.object({ id: z.string(), name: z.string(), image_url: z.string().nullable(), sku: z.string().nullable() })

/** P1b: custom badges per product and the length of their text (English and Bangla). */
export const MAX_BADGES = 2
export const BADGE_TEXT_MAX = 24

const badgeSchema = z.object({
  text: z.string().trim().min(1, say('onlineCatalog.badgeTextRequired')).max(BADGE_TEXT_MAX, maxChars(BADGE_TEXT_MAX)),
  tone: z.enum(BADGE_TONES),
  translations: z.object({ bn: z.object({ text: z.string().trim().max(BADGE_TEXT_MAX, maxChars(BADGE_TEXT_MAX)) }) }),
})

export type BadgeFormValues = z.infer<typeof badgeSchema>

/** Tones offered to a new badge, best first: the automatic badges already say “Sale” and “New”. */
const NEW_BADGE_TONES: readonly BadgeTone[] = ['info', 'dark', 'sale', 'new']

/** A new, empty badge row in the first tone the product doesn't use yet. */
export function newBadge(used: readonly { tone: BadgeTone }[]): BadgeFormValues {
  const tone = NEW_BADGE_TONES.find((t) => !used.some((b) => b.tone === t)) ?? 'info'
  return { text: '', tone, translations: { bn: { text: '' } } }
}

function toBadgeValues(badge: ListingBadge): BadgeFormValues {
  return {
    text: badge.text,
    tone: (BADGE_TONES as readonly string[]).includes(badge.tone) ? badge.tone : 'info',
    translations: { bn: { text: readBn(badge.translations, ['text']).text ?? '' } },
  }
}

/** Every badge with its Bangla text ("" removes it), so a badge never keeps a stale translation. */
function toBadgeInput(badge: BadgeFormValues): ListingBadgeInput {
  return { text: badge.text.trim(), tone: badge.tone, translations: { bn: { text: badge.translations.bn.text.trim() } } }
}

export const listingFormSchema = z
  .object({
    is_published: z.boolean(),
    /** datetime-local values ("" = not set). */
    published_at: z.string(),
    unpublished_at: z.string(),
    slug: optionalSlug,
    is_featured: z.boolean(),
    /** yyyy-mm-dd or "". */
    is_new_until: z.string(),
    short_description: z.string().max(SHORT_DESCRIPTION_MAX, maxChars(SHORT_DESCRIPTION_MAX)),
    description_html: z.string(),
    specifications: z
      .array(z.object({ label: z.string().trim().min(1, say('onlineCatalog.specLabelRequired')).max(60, maxChars(60)), value: z.string().trim().min(1, say('onlineCatalog.specValueRequired')).max(200, maxChars(200)) }))
      .max(MAX_SPECIFICATIONS, say('onlineCatalog.maxRows', { max: MAX_SPECIFICATIONS })),
    seo_title: z.string().max(SEO_TITLE_MAX, maxChars(SEO_TITLE_MAX)),
    seo_description: z.string().max(SEO_DESCRIPTION_MAX, maxChars(SEO_DESCRIPTION_MAX)),
    sort_weight: z.string().trim().regex(/^-?\d{1,6}$/, say('onlineCatalog.wholeNumber')),
    variants: z.array(
      z.object({
        variant_id: z.string(),
        /** Read-only, for the compare-at check. */
        selling_price: z.string(),
        compare_at_price: z.union([z.literal(''), z.string().trim().regex(MONEY_PATTERN, say('onlineCatalog.amount'))]),
        image_id: z.string().nullable(),
      }),
    ),
    related: z.array(pickedProduct).max(MAX_RELATED, say('onlineCatalog.maxProducts', { max: MAX_RELATED })),
    frequently_bought: z.array(pickedProduct).max(MAX_RELATED, say('onlineCatalog.maxProducts', { max: MAX_RELATED })),
    translations: translationsSchema(LISTING_TRANSLATIONS),
    /** P1a: own size guide; null = from the category; undefined = not offered by the API. */
    size_guide_id: z.string().nullable().optional(),
    /** P1b: "" = no video; undefined = not offered by the API. */
    video_url: z
      .string()
      .trim()
      .max(VIDEO_URL_MAX, maxChars(VIDEO_URL_MAX))
      .refine((url) => url === '' || parseVideoUrl(url) !== null, say('onlineCatalog.videoInvalid'))
      .optional(),
    /** P1b: undefined = not offered by the API. */
    badges: z.array(badgeSchema).max(MAX_BADGES, say('onlineCatalog.maxBadges', { max: MAX_BADGES })).optional(),
  })
  .superRefine((form, ctx) => {
    if (form.published_at && form.unpublished_at && form.unpublished_at <= form.published_at) {
      ctx.addIssue({ code: 'custom', path: ['unpublished_at'], message: translate('onlineCatalog.endAfterStart') })
    }
    form.variants.forEach((v, i) => {
      const compare = v.compare_at_price.trim()
      if (compare && MONEY_PATTERN.test(compare) && compareDecimal(compare, v.selling_price) <= 0) {
        ctx.addIssue({ code: 'custom', path: ['variants', i, 'compare_at_price'], message: translate('onlineCatalog.aboveSellingPrice') })
      }
    })
  })

export type ListingFormValues = z.infer<typeof listingFormSchema>

const toPicked = (p: RelatedProduct) => ({ id: p.id, name: p.name, image_url: p.image_url ?? null, sku: p.sku ?? null })

export function toListingFormValues(data: ProductListingResponse): ListingFormValues {
  const { listing } = data
  const byVariant = new Map(data.variants.map((v) => [v.variant_id, v]))

  return {
    is_published: listing.is_published,
    published_at: toLocalInput(listing.published_at),
    unpublished_at: toLocalInput(listing.unpublished_at),
    slug: listing.slug,
    is_featured: listing.is_featured,
    is_new_until: listing.is_new_until?.slice(0, 10) ?? '',
    short_description: listing.short_description ?? '',
    description_html: listing.description_html ?? '',
    specifications: listing.specifications.map((s) => ({ label: s.label, value: s.value })),
    seo_title: listing.seo_title ?? '',
    seo_description: listing.seo_description ?? '',
    sort_weight: String(listing.sort_weight),
    variants: data.product.variants.map((v) => ({
      variant_id: v.id,
      selling_price: v.selling_price,
      compare_at_price: byVariant.get(v.id)?.compare_at_price ?? '',
      image_id: byVariant.get(v.id)?.image_id ?? null,
    })),
    related: data.related.related.map(toPicked),
    frequently_bought: data.related.frequently_bought.map(toPicked),
    translations: { bn: readBn(listing.translations, LISTING_TRANSLATION_NAMES) },
    ...(listing.size_guide_id !== undefined ? { size_guide_id: listing.size_guide_id } : {}),
    ...(listing.video_url !== undefined ? { video_url: listing.video_url ?? '' } : {}),
    ...(listing.badges !== undefined ? { badges: (listing.badges ?? []).map(toBadgeValues) } : {}),
  }
}

/** `before`: the listing's translations as loaded, so clearing them all is still sent. */
export function toListingInput(form: ListingFormValues, before?: TranslationsMap): { listing: ProductListingInput; related: RelatedInput } {
  const text = (v: string) => v.trim() || null
  return {
    listing: {
      ...(form.slug ? { slug: form.slug } : {}),
      is_published: form.is_published,
      published_at: fromLocalInput(form.published_at),
      unpublished_at: fromLocalInput(form.unpublished_at),
      is_featured: form.is_featured,
      is_new_until: form.is_new_until || null,
      short_description: text(form.short_description),
      description_html: form.description_html || null,
      specifications: form.specifications.map((s) => ({ label: s.label.trim(), value: s.value.trim() })),
      seo_title: text(form.seo_title),
      seo_description: text(form.seo_description),
      sort_weight: Number(form.sort_weight),
      variants: form.variants.map((v) => ({ variant_id: v.variant_id, compare_at_price: v.compare_at_price.trim() || null, image_id: v.image_id })),
      translations: toTranslationsInput(form.translations.bn, LISTING_TRANSLATION_NAMES, before),
      ...(form.size_guide_id !== undefined ? { size_guide_id: form.size_guide_id } : {}),
      ...(form.video_url !== undefined ? { video_url: form.video_url.trim() || null } : {}),
      ...(form.badges !== undefined ? { badges: form.badges.map(toBadgeInput) } : {}),
    },
    related: { related: form.related.map((p) => p.id), frequently_bought: form.frequently_bought.map((p) => p.id) },
  }
}

const LISTING_FIELDS = [
  'is_published', 'published_at', 'unpublished_at', 'slug', 'is_featured', 'is_new_until', 'short_description', 'description_html',
  'specifications', 'seo_title', 'seo_description', 'sort_weight', 'variants', 'related', 'frequently_bought', 'translations', 'size_guide_id',
  'video_url', 'badges',
] as const

/**
 * Puts a failed save on the right fields: validation details by their dotted keys, and the
 * listing's business rules (COMPARE_AT_NOT_ABOVE_PRICE on the variant named in the details,
 * PRODUCT_NOT_SELLABLE on the publish switch, SLUG_TAKEN on the address). Anything else is a toast.
 */
export function applyListingError(error: unknown, setError: UseFormSetError<ListingFormValues>, variantIds: string[]): void {
  if (error instanceof ApiError && error.code !== 'VALIDATION_FAILED') {
    if (error.code === 'COMPARE_AT_NOT_ABOVE_PRICE') {
      const variantId = typeof error.details.variant_id === 'string' ? error.details.variant_id : null
      const index = variantId ? variantIds.indexOf(variantId) : -1
      if (index >= 0) return setError(`variants.${index}.compare_at_price`, { type: 'server', message: errorMessage(error) })
    }
    if (error.code === 'PRODUCT_NOT_SELLABLE') return setError('is_published', { type: 'server', message: errorMessage(error) })
    if (error.code === 'SLUG_TAKEN') return setError('slug', { type: 'server', message: errorMessage(error) })
  }
  handleFormError(error, setError, LISTING_FIELDS, { nested: true })
}

/** "12/70" style counter text for a length-limited field. */
export function counter(value: string, max: number): string {
  return `${value.length}/${max}`
}
