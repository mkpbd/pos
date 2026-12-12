import { z } from 'zod'
import {
  BODY_FONTS,
  BUTTON_STYLES,
  HEADING_FONTS,
  LAYOUT_OPTIONS,
  LAYOUT_VARIANT_KEYS,
  MAX_PALETTE_COLORS,
  SOCIAL_NETWORKS,
  THEME_COLORS,
  THEME_PRESETS,
  THEME_ROLE_COLORS,
  type LayoutVariants,
  type SocialNetwork,
  type ThemeColor,
  type ThemeDocument,
  type ThemePresetKey,
  type ThemeRoleColor,
  type ThemeTypeScale,
} from '@/features/storefront/api'
import { BANGLA_FONTS, BANGLA_TYPE_DEFAULTS, BANGLA_TYPE_LIMITS, isCustomFontKey } from '@/storefront/fonts'
import { DARK_MODES, type BanglaRoleFont, type BodyFont, type HeadingFont, type ThemeEffects } from '@/storefront/types'
import { B20_DEFAULTS, B20_ENUMS, LOGO_HEIGHT_LIMITS, normalizeThemeEffects, resolveLogoHeight } from '@/storefront/builder/validate'
import { isSafeLink } from '@/features/storefront/menu-tree'
import { fromLocalInput, toLocalInput } from '@/features/storefront/schedule'
import { normalizeProductLayout, productLayoutSchema } from '@/features/storefront/theme/product-layout'
import { readBn, toTranslationsInput, translationsSchema, type TranslationsMap } from '@/features/translations/translations'
import type { AdminMessageKey } from '@/i18n/types'
import { translate } from '@/i18n/use-i18n'
import { say } from '@/i18n/zod-messages'
import { resolveTypeScale, TYPE_LIMITS } from '@/storefront/type-scale'

export const ANNOUNCEMENT_TEXT_MAX = 200
/** The announcement's Bangla text (E12b) lives with it: `announcement.translations.bn.text`. */
const ANNOUNCEMENT_TRANSLATIONS = [{ name: 'text', max: ANNOUNCEMENT_TEXT_MAX }] as const
const ANNOUNCEMENT_TRANSLATION_NAMES = ANNOUNCEMENT_TRANSLATIONS.map((f) => f.name)

/**
 * The theme editor works on form values (empty strings for "not set", local datetimes)
 * and converts to and from the API's document at the edges.
 */
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, say('storeTheme.check.hex'))
const optional = (max: number) => z.string().trim().max(max)
const socialLink = z.union([z.url({ protocol: /^https$/, ...say('storeTheme.check.https') }), z.literal('')])
/** B10: a built-in font of the list, or an uploaded one (`custom:<uuid>`). */
const fontKey = <T extends string>(keys: readonly string[]) => z.custom<T>((v) => (typeof v === 'string' && keys.includes(v)) || isCustomFontKey(v), say('storeTheme.check.font'))
const banglaRanged = (key: keyof typeof BANGLA_TYPE_LIMITS) => z.number(say('storeTheme.check.number')).min(BANGLA_TYPE_LIMITS[key].min).max(BANGLA_TYPE_LIMITS[key].max)
const ranged = (key: keyof ThemeTypeScale) => z.number(say('storeTheme.check.number')).min(TYPE_LIMITS[key].min).max(TYPE_LIMITS[key].max)
const logoHeight = (device: keyof typeof LOGO_HEIGHT_LIMITS) => z.number(say('storeTheme.check.number')).int().min(LOGO_HEIGHT_LIMITS[device].min).max(LOGO_HEIGHT_LIMITS[device].max).nullable()

export const PALETTE_NAME_MAX = 40

/** B20: the store-wide add-to-cart animations (theme `effects.add_to_cart`). */
export const ADD_TO_CART_EFFECTS = B20_ENUMS.addToCartEffect
/** B20: the effects of a theme without the group (and the API's defaults). */
export const DEFAULT_THEME_EFFECTS: ThemeEffects = B20_DEFAULTS.effects

/** B20: a stored `effects` group with every key valid (absent / null / unknown keys as the defaults). */
export const effectsValues = normalizeThemeEffects

/** SG1: the size guide pop-up widths (first = today's look); the API checks the same list. */
export const SIZE_GUIDE_WIDTHS = ['standard', 'wide', 'full'] as const

export const themeSchema = z
  .object({
    colors: z.object({
      ...(Object.fromEntries(THEME_COLORS.map((c) => [c, hex])) as Record<ThemeColor, typeof hex>),
      // B3 roles: null follows another role (button → primary, link → secondary; hover → automatic).
      ...(Object.fromEntries(THEME_ROLE_COLORS.map((c) => [c, hex.nullable()])) as Record<ThemeRoleColor, z.ZodNullable<typeof hex>>),
    }),
    palette: z
      .array(z.object({ name: z.string().trim().min(1, say('storeTheme.check.colourName')).max(PALETTE_NAME_MAX), hex: z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/, say('storeTheme.check.hex')) }))
      .max(MAX_PALETTE_COLORS, say('storeTheme.check.paletteMax', { max: MAX_PALETTE_COLORS })),
    preset: z.enum(THEME_PRESETS),
    typography: z.object({
      heading_font: fontKey<HeadingFont>(HEADING_FONTS),
      body_font: fontKey<BodyFont>(BODY_FONTS),
      // B10: fonts for Bangla text (null = the default) and Bangla spacing.
      bangla_heading_font: fontKey<BanglaRoleFont>(BANGLA_FONTS).nullable(),
      bangla_body_font: fontKey<BanglaRoleFont>(BANGLA_FONTS).nullable(),
      bangla_line_height: banglaRanged('bangla_line_height'),
      bangla_scale: banglaRanged('bangla_scale'),
      body_size: ranged('body_size').int(),
      heading_scale: ranged('heading_scale'),
      line_height: ranged('line_height'),
      heading_weight: ranged('heading_weight').multipleOf(100),
      mobile_scale: ranged('mobile_scale'),
      letter_spacing: ranged('letter_spacing'),
    }),
    shape: z.object({ button_style: z.enum(BUTTON_STYLES), card_radius: z.number(say('storeTheme.check.number')).int().min(0).max(24) }),
    layout: z.object({
      container_width: z.number(say('storeTheme.check.number')).int().min(960).max(1440),
      sticky_header: z.boolean(),
      /** FW: the content spans the whole screen (container_width is then unused). */
      full_width: z.boolean(),
      /** SG1: the size guide pop-up's width on product pages. */
      size_guide_width: z.enum(SIZE_GUIDE_WIDTHS),
      header_style: z.enum(LAYOUT_OPTIONS.header_style),
      footer_style: z.enum(LAYOUT_OPTIONS.footer_style),
      card_style: z.enum(LAYOUT_OPTIONS.card_style),
      hero_style: z.enum(LAYOUT_OPTIONS.hero_style),
      heading_case: z.enum(LAYOUT_OPTIONS.heading_case),
      top_bar: z.enum(LAYOUT_OPTIONS.top_bar),
      /** P1b: the product page layout; undefined while the API doesn't send `layout.product`. */
      product: productLayoutSchema.optional(),
    }),
    logo_media_id: z.string().nullable(),
    /** L1: the header logo height in px (null = the header style's own size). */
    logo_height: z.object({ desktop: logoHeight('desktop'), mobile: logoHeight('mobile') }),
    /** D1: dark mode for shoppers. */
    dark_mode: z.enum(DARK_MODES),
    favicon_media_id: z.string().nullable(),
    announcement: z.object({
      enabled: z.boolean(),
      text: optional(ANNOUNCEMENT_TEXT_MAX),
      link: z.string().trim().refine((v) => v === '' || isSafeLink(v), say('storeTheme.check.link')),
      background: hex,
      foreground: hex,
      starts_at: z.string(),
      ends_at: z.string(),
      translations: translationsSchema(ANNOUNCEMENT_TRANSLATIONS),
    }),
    footer: z.object({
      about: optional(500),
      copyright: optional(200),
      contact: z.object({ email: z.union([z.email(say('storeTheme.check.email')), z.literal('')]), phone: optional(32), address: optional(255) }),
      social: z.object({ facebook: socialLink, instagram: socialLink, youtube: socialLink, tiktok: socialLink, x: socialLink, linkedin: socialLink }),
      payment_logo_media_ids: z.array(z.string()).max(10),
    }),
    /** B20: add-to-cart animation and the button's brief "Added" check. */
    effects: z.object({ add_to_cart: z.enum(ADD_TO_CART_EFFECTS, say('storeTheme.check.animation')), button_feedback: z.boolean() }),
  })
  .superRefine((v, ctx) => {
    if (v.announcement.enabled && !v.announcement.text) ctx.addIssue({ code: 'custom', path: ['announcement', 'text'], message: translate('storeTheme.check.announcementText') })
    if (v.announcement.starts_at && v.announcement.ends_at && v.announcement.ends_at <= v.announcement.starts_at) {
      ctx.addIssue({ code: 'custom', path: ['announcement', 'ends_at'], message: translate('storeTheme.check.afterStart') })
    }
  })

export type ThemeFormValues = z.infer<typeof themeSchema>

export const THEME_FIELDS = ['colors', 'palette', 'preset', 'typography', 'shape', 'layout', 'logo_media_id', 'logo_height', 'dark_mode', 'favicon_media_id', 'announcement', 'footer', 'effects'] as const

/** Today's look: the layout variants of a document from before T1. */
export const DEFAULT_LAYOUT: LayoutVariants = Object.fromEntries(LAYOUT_VARIANT_KEYS.map((key) => [key, LAYOUT_OPTIONS[key][0]])) as LayoutVariants

/**
 * The layout keys this form edits, unknown or missing variants as today's look (the API fills them
 * the same way). `product` (P1b) only when the document has it.
 */
export function layoutValues(layout: ThemeDocument['layout']): ThemeFormValues['layout'] {
  const variants = Object.fromEntries(
    LAYOUT_VARIANT_KEYS.map((key) => {
      const value = layout[key]
      return [key, value !== undefined && (LAYOUT_OPTIONS[key] as readonly string[]).includes(value) ? value : DEFAULT_LAYOUT[key]]
    }),
  ) as LayoutVariants
  const product = (layout as { product?: unknown }).product
  const sizeGuide = (SIZE_GUIDE_WIDTHS as readonly unknown[]).includes(layout.size_guide_width) ? layout.size_guide_width! : SIZE_GUIDE_WIDTHS[0]
  return { container_width: layout.container_width, sticky_header: layout.sticky_header, full_width: layout.full_width === true, size_guide_width: sizeGuide, ...variants, ...(product !== undefined ? { product: normalizeProductLayout(product) } : {}) }
}

/**
 * The layout to save: the base document's layout with the form's keys over it, so keys this form
 * doesn't edit (e.g. `listing_columns`, set on the Page builder screen) go back unchanged — the API
 * resets a missing key to its default.
 */
function mergeLayout(base: ThemeDocument['layout'] | undefined, form: ThemeFormValues['layout']): ThemeDocument['layout'] {
  const layout: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(form)) {
    if (value !== undefined) layout[key] = value
  }
  return layout as ThemeDocument['layout']
}

/** The colours with every B3 role set (null = follows another role), as the editor holds them. */
export function colorValues(colors: ThemeDocument['colors']): ThemeFormValues['colors'] {
  const roles = Object.fromEntries(THEME_ROLE_COLORS.map((c) => [c, colors[c] ?? null])) as Record<ThemeRoleColor, string | null>
  const base = Object.fromEntries(THEME_COLORS.map((c) => [c, colors[c]])) as Record<ThemeColor, string>
  return { ...base, ...roles }
}

/** A stored spacing value inside its limits, else the default. */
function banglaValue(value: unknown, key: keyof typeof BANGLA_TYPE_LIMITS): number {
  const { min, max } = BANGLA_TYPE_LIMITS[key]
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : BANGLA_TYPE_DEFAULTS[key]
}

/** Fonts plus every type scale key (themes from before B3 get the defaults, which look as before; before B10 the Bangla defaults). */
export function typographyValues(typography: ThemeDocument['typography']): ThemeFormValues['typography'] {
  return {
    heading_font: typography.heading_font,
    body_font: typography.body_font,
    ...resolveTypeScale(typography),
    bangla_heading_font: typography.bangla_heading_font ?? null,
    bangla_body_font: typography.bangla_body_font ?? null,
    bangla_line_height: banglaValue(typography.bangla_line_height, 'bangla_line_height'),
    bangla_scale: banglaValue(typography.bangla_scale, 'bangla_scale'),
  }
}

export function toFormValues(doc: ThemeDocument): ThemeFormValues {
  return {
    colors: colorValues(doc.colors),
    palette: (doc.palette ?? []).map((c) => ({ name: c.name, hex: c.hex })),
    preset: doc.preset && (THEME_PRESETS as readonly string[]).includes(doc.preset) ? doc.preset : ('default' satisfies ThemePresetKey),
    typography: typographyValues(doc.typography),
    shape: { ...doc.shape },
    layout: layoutValues(doc.layout),
    logo_media_id: doc.logo_media_id,
    logo_height: resolveLogoHeight(doc.logo_height),
    // DT: absent / unknown = the server default, the shopper's own switch.
    dark_mode: doc.dark_mode === 'auto' || doc.dark_mode === 'off' ? doc.dark_mode : 'toggle',
    favicon_media_id: doc.favicon_media_id,
    announcement: {
      enabled: doc.announcement.enabled,
      text: doc.announcement.text ?? '',
      link: doc.announcement.link ?? '',
      background: doc.announcement.background,
      foreground: doc.announcement.foreground,
      starts_at: toLocalInput(doc.announcement.starts_at),
      ends_at: toLocalInput(doc.announcement.ends_at),
      translations: { bn: readBn(doc.announcement.translations as TranslationsMap, ANNOUNCEMENT_TRANSLATION_NAMES) },
    },
    footer: {
      about: doc.footer.about ?? '',
      copyright: doc.footer.copyright ?? '',
      contact: { email: doc.footer.contact.email ?? '', phone: doc.footer.contact.phone ?? '', address: doc.footer.contact.address ?? '' },
      social: Object.fromEntries(SOCIAL_NETWORKS.map((n) => [n, doc.footer.social[n] ?? ''])) as Record<SocialNetwork, string>,
      payment_logo_media_ids: [...doc.footer.payment_logo_media_ids],
    },
    effects: effectsValues(doc.effects),
  }
}

/**
 * The complete document the API expects (PUT replaces the whole theme: a missing key falls back
 * to its default, so `preset` and every layout variant are always sent).
 * `before`: the announcement's translations as loaded, so clearing them is still sent.
 * `base`: the document being edited (the draft as loaded, or the latest one when keeping mine
 * after a conflict); its layout keys outside this form are kept.
 */
export function toDocument(v: ThemeFormValues, before?: TranslationsMap, base?: ThemeDocument): ThemeDocument {
  const blank = (s: string) => s.trim() || null

  return {
    // The API stores button, button text and link as colours: one left on "same as" takes its source's colour now.
    colors: { ...v.colors, button: effectiveColor(v.colors, 'button'), button_foreground: effectiveColor(v.colors, 'button_foreground'), link: effectiveColor(v.colors, 'link') },
    palette: v.palette.map((c) => ({ name: c.name.trim(), hex: c.hex })),
    preset: v.preset,
    typography: { ...v.typography },
    shape: { ...v.shape },
    layout: mergeLayout(base?.layout, v.layout),
    logo_media_id: v.logo_media_id,
    logo_height: { ...v.logo_height },
    dark_mode: v.dark_mode,
    favicon_media_id: v.favicon_media_id,
    announcement: {
      enabled: v.announcement.enabled,
      text: blank(v.announcement.text),
      link: blank(v.announcement.link),
      background: v.announcement.background,
      foreground: v.announcement.foreground,
      starts_at: fromLocalInput(v.announcement.starts_at),
      ends_at: fromLocalInput(v.announcement.ends_at),
      translations: toTranslationsInput(v.announcement.translations.bn, ANNOUNCEMENT_TRANSLATION_NAMES, before),
    },
    footer: {
      about: blank(v.footer.about),
      copyright: blank(v.footer.copyright),
      contact: { email: blank(v.footer.contact.email), phone: blank(v.footer.contact.phone), address: blank(v.footer.contact.address) },
      social: Object.fromEntries(SOCIAL_NETWORKS.map((n) => [n, blank(v.footer.social[n])])) as Record<SocialNetwork, string | null>,
      payment_logo_media_ids: [...v.footer.payment_logo_media_ids],
    },
    // B20: optional group — sent when the theme has it or the owner changed it from the defaults (null / absent = the defaults).
    ...(base?.effects || !sameEffects(v.effects, DEFAULT_THEME_EFFECTS) ? { effects: { ...v.effects } } : {}),
  }
}

function sameEffects(a: ThemeEffects, b: ThemeEffects): boolean {
  return a.add_to_cart === b.add_to_cart && a.button_feedback === b.button_feedback
}

/** The colour roles as the owner reads them (the API keeps `accent` / `canvas` / `surface`); message keys (BN3b). */
export const COLOR_LABELS: Record<ThemeColor | ThemeRoleColor, AdminMessageKey> = {
  primary: 'storeTheme.color.primary',
  primary_foreground: 'storeTheme.color.primary_foreground',
  accent: 'storeTheme.color.accent',
  accent_foreground: 'storeTheme.color.accent_foreground',
  highlight: 'storeTheme.color.highlight',
  sale: 'storeTheme.color.sale',
  heading: 'storeTheme.color.heading',
  text: 'storeTheme.color.text',
  canvas: 'storeTheme.color.canvas',
  surface: 'storeTheme.color.surface',
  border: 'storeTheme.color.border',
  button: 'storeTheme.color.button',
  button_foreground: 'storeTheme.color.button_foreground',
  button_hover: 'storeTheme.color.button_hover',
  link: 'storeTheme.color.link',
}

/** The colour a B3 role shows when it is not set. */
export function effectiveColor(colors: ThemeFormValues['colors'], role: ThemeColor | ThemeRoleColor): string {
  switch (role) {
    case 'button':
      return colors.button ?? colors.primary
    case 'button_foreground':
      return colors.button_foreground ?? colors.primary_foreground
    case 'button_hover':
      return colors.button_hover ?? colors.button ?? colors.primary
    case 'link':
      return colors.link ?? colors.accent
    default:
      return colors[role]
  }
}

type ContrastInput = { colors: ThemeFormValues['colors']; announcement?: { foreground: string; background: string } }

/** Text/background pairs checked against WCAG AA in the editor (labels in the admin's language). */
export function contrastPairs(v: ContrastInput): { label: string; foreground: string; background: string }[] {
  const c = v.colors
  const pairs = [
    { label: translate('storeTheme.pair.primary'), foreground: c.primary_foreground, background: c.primary },
    { label: translate('storeTheme.pair.secondary'), foreground: c.accent_foreground, background: c.accent },
    { label: translate('storeTheme.pair.button'), foreground: effectiveColor(c, 'button_foreground'), background: effectiveColor(c, 'button') },
    { label: translate('storeTheme.pair.body'), foreground: c.text, background: c.surface },
    { label: translate('storeTheme.pair.headings'), foreground: c.heading, background: c.surface },
    { label: translate('storeTheme.pair.links'), foreground: effectiveColor(c, 'link'), background: c.canvas },
  ]
  if (c.button_hover) pairs.splice(3, 0, { label: translate('storeTheme.pair.hover'), foreground: effectiveColor(c, 'button_foreground'), background: c.button_hover })
  if (v.announcement) pairs.push({ label: translate('storeTheme.pair.announcement'), foreground: v.announcement.foreground, background: v.announcement.background })
  return pairs
}
