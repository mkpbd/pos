/*
 * Value rules of the builder document (contract §1), mirroring the backend
 * BuilderDocumentSchema::normalize for styles, column widths and links. The server validates on
 * save; the storefront validates again before anything reaches CSS or an href (defence in depth):
 * invalid values are dropped, unknown keys are dropped, nothing is filled in.
 */

import type { AddToCartEffect, ListingColumns, LogoHeight, ThemeColors, ThemeEffects } from '../types'
import { ANIMATED_ICON_NAMES, ILLUSTRATION_NAMES } from './graphics/names'
import { STORE_FIELDS, TEMPLATE_FIELDS } from './templates/types'
import type {
  AnimatedIconAnimation,
  AnimatedIconBackground,
  AnimatedIconColorRole,
  AnimatedIconTrigger,
  Background,
  BackgroundFx,
  BackgroundFxColorRole,
  BackgroundFxDensity,
  BackgroundFxSpeed,
  BackgroundFxType,
  BackgroundVideo,
  Breakpoint,
  IllustrationPalette,
  IllustrationPlay,
  IllustrationSize,
  DocumentContext,
  GlobalContext,
  GlobalSectionNode,
  Gradient,
  CardHover,
  HoverStyle,
  GradientStop,
  MotionTheme,
  TextEffect,
  Length,
  Motion,
  PageSeo,
  PopupSettings,
  RenderUnavailableGlobal,
  StorePopupSettings,
  ResponsiveStyle,
  BackgroundScroll,
  KenBurns,
  KenBurnsDirection,
  ScrollEffect,
  ScrollIntensity,
  ScrollProgress,
  ScrollRange,
  ScrollStyle,
  SectionShape,
  Shadow,
  Sides,
  Style,
  Typography,
  VideoProvider,
} from './types'

export type Obj = Record<string, unknown>

export const THEME_COLOR_ROLES = [
  'primary',
  'primary_foreground',
  'accent',
  'accent_foreground',
  'highlight',
  'sale',
  'heading',
  'text',
  'canvas',
  'surface',
  'border',
] as const satisfies readonly (keyof ThemeColors)[]

export const ENUMS = {
  layout: ['boxed', 'full', 'full-bleed'],
  backgroundType: ['none', 'color', 'gradient', 'image'],
  gradientType: ['linear', 'radial'],
  gradientShape: ['circle', 'ellipse'],
  backgroundPosition: ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'],
  backgroundSize: ['cover', 'contain', 'auto'],
  font: ['theme:heading', 'theme:body'],
  textAlign: ['left', 'center', 'right', 'justify'],
  textTransform: ['none', 'uppercase', 'lowercase', 'capitalize'],
  align: ['start', 'center', 'end', 'stretch'],
  justify: ['start', 'center', 'end', 'between', 'around'],
  direction: ['column', 'row'],
  borderStyle: ['none', 'solid', 'dashed', 'dotted'],
  hoverTransform: ['none', 'lift', 'grow'],
  /** U3 */
  pressedTransform: ['none', 'down', 'shrink'],
  imageAspect: ['auto', '1:1', '4:3', '3:2', '16:9', '3:4'],
  imageFit: ['cover', 'contain'],
  buttonVariant: ['primary', 'accent', 'outline', 'link'],
  buttonSize: ['sm', 'md', 'lg'],
  dividerLine: ['solid', 'dashed', 'dotted'],
  dividerAlign: ['left', 'center', 'right'],
} as const

const HEX_COLOR = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const LENGTH = /^(-?)(\d{1,4}(?:\.\d{1,2})?)(px|rem|em|%|vh|vw)$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LENGTH_MAX: Record<string, number> = { px: 2000, rem: 100, em: 100, '%': 100, vh: 100, vw: 100 }

export function isObject(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function inRange(value: unknown, min: number, max: number): value is number {
  return isNumber(value) && value >= min && value <= max
}

export function oneOf<const T extends readonly string[]>(value: unknown, options: T): T[number] | undefined {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T[number]) : undefined
}

/** Removes undefined entries; undefined when nothing is left (empty groups are dropped). */
function compact<T extends Obj>(value: T): T | undefined {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined)
  return entries.length > 0 ? (Object.fromEntries(entries) as T) : undefined
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** `#rrggbb` / `#rrggbbaa` (lower-cased) or `theme:<role>`; anything else is invalid. */
export function normalizeColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (HEX_COLOR.test(value)) return value.toLowerCase()
  if (value.startsWith('theme:') && (THEME_COLOR_ROLES as readonly string[]).includes(value.slice(6))) return value
  return undefined
}

type LengthRules = { auto?: boolean; nonNegative?: boolean; units?: readonly string[]; max?: number }

/** A bounded CSS length (`12px`, `1.5rem`, `-8px`, `50%`, …); `auto` only where allowed. */
export function normalizeLength(value: unknown, rules: LengthRules = {}): Length | undefined {
  if (typeof value !== 'string') return undefined
  if (value === 'auto') return rules.auto ? value : undefined
  const match = LENGTH.exec(value)
  if (!match) return undefined
  const [, sign, digits, unit] = match as unknown as [string, string, string, string]
  const amount = Number(digits)
  if (rules.units && !rules.units.includes(unit)) return undefined
  if (amount > (LENGTH_MAX[unit] ?? 0)) return undefined
  if (rules.max !== undefined && amount > rules.max) return undefined
  if (sign === '-' && rules.nonNegative && amount !== 0) return undefined
  return value
}

export function normalizeGradient(value: unknown): Gradient | undefined {
  if (!isObject(value)) return undefined
  const type = oneOf(value.type, ENUMS.gradientType)
  if (!type || !Array.isArray(value.stops) || value.stops.length < 2 || value.stops.length > 5) return undefined
  const stops: GradientStop[] = []
  for (const stop of value.stops) {
    const color = isObject(stop) ? normalizeColor(stop.color) : undefined
    if (!color || !isObject(stop) || !inRange(stop.position, 0, 100)) return undefined
    stops.push({ color, position: stop.position })
  }
  const gradient: Gradient = { type, stops }
  if (type === 'linear' && inRange(value.angle, 0, 360)) gradient.angle = value.angle
  if (type === 'radial') {
    const shape = oneOf(value.shape, ENUMS.gradientShape)
    if (shape) gradient.shape = shape
  }
  return gradient
}

function normalizeBackground(value: unknown): Background | undefined {
  if (!isObject(value)) return undefined
  const type = oneOf(value.type, ENUMS.backgroundType)
  if (!type) return undefined
  let image: Background['image']
  if (isObject(value.image)) {
    const { media_id, position, size, repeat } = value.image
    // Like the server: the media id is required; position, size and repeat are kept when valid (B9 fixture: no `repeat`).
    if (isUuid(media_id))
      image = compact({
        media_id,
        position: oneOf(position, ENUMS.backgroundPosition),
        size: oneOf(size, ENUMS.backgroundSize),
        repeat: typeof repeat === 'boolean' ? repeat : undefined,
      }) as Background['image']
  }
  const overlay = typeof value.overlay === 'string' ? normalizeColor(value.overlay) : normalizeGradient(value.overlay)
  return compact({
    type,
    color: normalizeColor(value.color),
    gradient: normalizeGradient(value.gradient),
    image,
    overlay,
    video: normalizeBackgroundVideo(value.video),
    parallax: oneOf(value.parallax, B9_ENUMS.parallax),
  })
}

/**
 * B6 `background.video`: a URL the video element accepts (provider and id are derived from it, as
 * the server does) and an optional poster image. Anything else is dropped.
 */
export function normalizeBackgroundVideo(value: unknown): BackgroundVideo | undefined {
  if (!isObject(value)) return undefined
  const parsed = parseVideoUrl(value.url)
  if (!parsed) return undefined
  const video: BackgroundVideo = { url: value.url as string, provider: parsed.provider, video_id: parsed.video_id }
  // Absent when none was chosen (the server omits it too).
  if (isObject(value.poster) && isUuid(value.poster.media_id)) video.poster = { media_id: value.poster.media_id }
  return video
}

/** B6 `motion`: entrance plus bounded duration / delay (ms, whole numbers); `none` keeps the group. */
export function normalizeMotion(value: unknown): Motion | undefined {
  if (!isObject(value)) return undefined
  const entrance = oneOf(value.entrance, B6_ENUMS.motionEntrance)
  if (!entrance) return undefined
  const motion: Motion = { entrance }
  if (isInt(value.duration, B6_LIMITS.motionDuration.min, B6_LIMITS.motionDuration.max)) motion.duration = value.duration
  if (isInt(value.delay, B6_LIMITS.motionDelay.min, B6_LIMITS.motionDelay.max)) motion.delay = value.delay
  // B9 (sparse: kept only when valid; the defaults are never filled in).
  const repeat = oneOf(value.repeat, B9_ENUMS.motionRepeat)
  if (repeat) motion.repeat = repeat
  if (isInt(value.stagger_children, B9_LIMITS.staggerChildren.min, B9_LIMITS.staggerChildren.max)) motion.stagger_children = value.stagger_children
  const loop = oneOf(value.loop, B9_ENUMS.motionLoop)
  if (loop) motion.loop = loop
  if (typeof value.loop_forever === 'boolean') motion.loop_forever = value.loop_forever
  // B18: kept whenever valid, also with `entrance: 'none'`.
  const easing = oneOf(value.easing, B18_ENUMS.motionEasing)
  if (easing) motion.easing = easing
  return motion
}

/** B9 style group `hover`: an effect plus a bounded duration (ms, whole number). */
export function normalizeHover(value: unknown): HoverStyle | undefined {
  if (!isObject(value)) return undefined
  const effect = oneOf(value.effect, B9_ENUMS.hoverEffect)
  if (!effect) return undefined
  const hover: HoverStyle = { effect }
  if (isInt(value.duration, B9_LIMITS.hoverDuration.min, B9_LIMITS.hoverDuration.max)) hover.duration = value.duration
  return hover
}

export function isInt(value: unknown, min: number, max: number): value is number {
  return inRange(value, min, max) && Number.isInteger(value)
}

function normalizeTypography(value: unknown): Typography | undefined {
  if (!isObject(value)) return undefined
  const weight = isNumber(value.weight) && Number.isInteger(value.weight) && value.weight >= 100 && value.weight <= 900 && value.weight % 100 === 0 ? value.weight : undefined
  return compact({
    font: oneOf(value.font, ENUMS.font),
    size: normalizeLength(value.size, { nonNegative: true }),
    weight,
    line_height: inRange(value.line_height, 0.8, 3) ? value.line_height : undefined,
    letter_spacing: normalizeLength(value.letter_spacing, { units: ['em', 'px'] }),
    align: oneOf(value.align, ENUMS.textAlign),
    transform: oneOf(value.transform, ENUMS.textTransform),
  })
}

function normalizeSides(value: unknown, rules: LengthRules): Sides | undefined {
  if (!isObject(value)) return undefined
  return compact({
    top: normalizeLength(value.top, rules),
    right: normalizeLength(value.right, rules),
    bottom: normalizeLength(value.bottom, rules),
    left: normalizeLength(value.left, rules),
  })
}

export function normalizeShadow(value: unknown): Shadow | undefined {
  if (!isObject(value)) return undefined
  const color = normalizeColor(value.color)
  const { x, y, blur, spread, inset } = value
  if (!color || !inRange(x, -100, 100) || !inRange(y, -100, 100) || !inRange(blur, 0, 200) || !inRange(spread, -100, 100) || typeof inset !== 'boolean') return undefined
  return { x, y, blur, spread, color, inset }
}

function normalizeShadows(value: unknown, max: number): Shadow[] | undefined {
  if (!Array.isArray(value) || value.length > max) return undefined
  const shadows = value.map(normalizeShadow).filter((shadow): shadow is Shadow => shadow !== undefined)
  // `[]` (no shadow) is a value; a list whose every layer was invalid is dropped.
  return shadows.length === 0 && value.length > 0 ? undefined : shadows
}

const NON_NEGATIVE: LengthRules = { nonNegative: true }

/** One breakpoint's style: known groups only, each value valid. */
export function normalizeStyleValue(value: unknown): Style | undefined {
  if (!isObject(value)) return undefined
  const spacing = isObject(value.spacing)
    ? compact({ margin: normalizeSides(value.spacing.margin, { auto: true }), padding: normalizeSides(value.spacing.padding, NON_NEGATIVE) })
    : undefined
  const size = isObject(value.size)
    ? compact({
        // B22a: `auto` turns off a width ("Fill the column width") inherited from a wider device.
        width: normalizeLength(value.size.width, { ...NON_NEGATIVE, auto: true }),
        height: normalizeLength(value.size.height, NON_NEGATIVE),
        min_height: normalizeLength(value.size.min_height, NON_NEGATIVE),
        max_width: normalizeLength(value.size.max_width, NON_NEGATIVE),
      })
    : undefined
  const layout = isObject(value.layout)
    ? compact({
        gap: normalizeLength(value.layout.gap, NON_NEGATIVE),
        row_gap: normalizeLength(value.layout.row_gap, NON_NEGATIVE),
        align: oneOf(value.layout.align, ENUMS.align),
        justify: oneOf(value.layout.justify, ENUMS.justify),
        wrap: typeof value.layout.wrap === 'boolean' ? value.layout.wrap : undefined,
        direction: oneOf(value.layout.direction, ENUMS.direction),
      })
    : undefined
  let border: Style['border']
  if (isObject(value.border)) {
    const radius = isObject(value.border.radius)
      ? compact({
          tl: normalizeLength(value.border.radius.tl, NON_NEGATIVE),
          tr: normalizeLength(value.border.radius.tr, NON_NEGATIVE),
          br: normalizeLength(value.border.radius.br, NON_NEGATIVE),
          bl: normalizeLength(value.border.radius.bl, NON_NEGATIVE),
        })
      : undefined
    border = compact({
      width: normalizeLength(value.border.width, { units: ['px'], nonNegative: true, max: 20 }),
      style: oneOf(value.border.style, ENUMS.borderStyle),
      color: normalizeColor(value.border.color),
      radius,
    })
  }
  let effects: Style['effects']
  if (isObject(value.effects)) {
    const hover = isObject(value.effects.hover)
      ? compact({
          color: normalizeColor(value.effects.hover.color),
          background_color: normalizeColor(value.effects.hover.background_color),
          shadow: normalizeShadows(value.effects.hover.shadow, 3),
          transform: oneOf(value.effects.hover.transform, ENUMS.hoverTransform),
        })
      : undefined
    const pressed = isObject(value.effects.pressed)
      ? compact({
          color: normalizeColor(value.effects.pressed.color),
          background_color: normalizeColor(value.effects.pressed.background_color),
          transform: oneOf(value.effects.pressed.transform, ENUMS.pressedTransform),
        })
      : undefined
    const disabled = isObject(value.effects.disabled)
      ? compact({
          color: normalizeColor(value.effects.disabled.color),
          background_color: normalizeColor(value.effects.disabled.background_color),
          opacity: inRange(value.effects.disabled.opacity, 0, 1) ? value.effects.disabled.opacity : undefined,
        })
      : undefined
    effects = compact({
      shadow: normalizeShadows(value.effects.shadow, 3),
      text_shadow: normalizeShadows(value.effects.text_shadow, 2),
      opacity: inRange(value.effects.opacity, 0, 1) ? value.effects.opacity : undefined,
      hover,
      pressed,
      disabled,
    })
  }
  return compact({
    background: normalizeBackground(value.background),
    color: normalizeColor(value.color),
    typography: normalizeTypography(value.typography),
    spacing,
    size,
    layout,
    border,
    effects,
    motion: normalizeMotion(value.motion),
    hover: normalizeHover(value.hover),
    scroll: normalizeScroll(value.scroll),
    background_fx: normalizeBackgroundFx(value.background_fx),
  })
}

/** Every width a style or a column width can be set for, widest first (as StyleSchema::BREAKPOINTS). */
export const BREAKPOINTS = ['base', 'laptop', 'tablet', 'mobile'] as const satisfies readonly Breakpoint[]

/**
 * `{base?, laptop?, tablet?, mobile?}`; anything else (or invalid) is dropped. Always an object. B6: `motion`
 * and `background.video` are kept on `base` only; B9: so are `hover` and `background.parallax`;
 * B19: and `scroll`; B20: and `background_fx`.
 */
export function normalizeStyle(value: unknown): ResponsiveStyle {
  if (!isObject(value)) return {}
  const style: ResponsiveStyle = {}
  for (const breakpoint of BREAKPOINTS) {
    let normalized = normalizeStyleValue(value[breakpoint])
    if (normalized && breakpoint !== 'base' && (normalized.motion || normalized.hover || normalized.scroll || normalized.background_fx || normalized.background?.video || normalized.background?.parallax)) {
      const { motion, hover, scroll, background_fx, background, ...rest } = normalized
      void motion
      void hover
      void scroll
      void background_fx
      let kept: Background | undefined = background
      if (background?.video || background?.parallax) {
        const { video, parallax, ...other } = background
        void video
        void parallax
        kept = compact(other)
      }
      normalized = compact({ ...rest, background: kept })
    }
    if (normalized) style[breakpoint] = normalized
  }
  return style
}

/** A column width in percent: 5–100 with at most two decimals. */
export function normalizeWidthValue(value: unknown): number | undefined {
  return inRange(value, 5, 100) && Math.abs(Math.round(value * 100) - value * 100) < 1e-6 ? value : undefined
}

export function normalizeWidth(value: unknown): { base: number; laptop?: number; tablet?: number; mobile?: number } {
  const width = isObject(value) ? value : {}
  const result: { base: number; laptop?: number; tablet?: number; mobile?: number } = { base: normalizeWidthValue(width.base) ?? 100 }
  const laptop = normalizeWidthValue(width.laptop)
  const tablet = normalizeWidthValue(width.tablet)
  const mobile = normalizeWidthValue(width.mobile)
  if (laptop !== undefined) result.laptop = laptop
  if (tablet !== undefined) result.tablet = tablet
  if (mobile !== undefined) result.mobile = mobile
  return result
}

/**
 * A link target the storefront may follow: a site-relative path (`/shop`, not `//host` or `/\host`)
 * or an absolute http(s) URL, without whitespace. `javascript:`, `data:` and the like are refused.
 * B24a (builder element links, as the server's LinkTarget::isSafeElementLink): also a phone call
 * (`tel:+8801712345678`, 3–20 digits with spaces or dashes) and a section of the same page
 * (`#order`, a section anchor).
 */
export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) return null
  if (value.startsWith('#')) return /^#[a-z][a-z0-9-]{0,59}$/.test(value) ? value : null
  if (/^tel:/i.test(value)) {
    const digits = value.replace(/\D/g, '').length
    return value.length <= 40 && /^tel:\+?[0-9][0-9 -]*$/.test(value) && digits >= 3 && digits <= 20 ? value : null
  }
  if (/[\s\\<>"]/.test(value)) return null
  if (/^\/(?![/\\])/.test(value) || value === '/') return value
  if (/^https?:\/\/[^/]/i.test(value)) return value
  return null
}

/** `{url}` with a safe url, else null. */
export function safeLink(value: unknown): string | null {
  return isObject(value) ? safeUrl(value.url) : null
}

/* ----------------------------------------------------------------------------------------------
 * B4 elements (contract §2)
 * -------------------------------------------------------------------------------------------- */

export const B4_ENUMS = {
  videoProvider: ['youtube', 'vimeo'],
  videoAspect: ['16:9', '4:3', '1:1', '9:16'],
  countdownSource: ['date', 'promotion'],
  countdownStyle: ['boxes', 'inline'],
  ctaAlign: ['left', 'center', 'right'],
  menuLayout: ['horizontal', 'vertical'],
  /** Header menus: none | dropdown | mega; footer menus: none | list. */
  menuChildrenHeader: ['none', 'dropdown', 'mega'],
  menuChildrenFooter: ['none', 'list'],
  languageStyle: ['links', 'select'],
  socialStyle: ['plain', 'circle', 'square'],
  blockLayout: ['stacked', 'inline'],
  faqStyle: ['accordion', 'list'],
} as const

/** Bounds of the B4 numeric and text props. */
export const B4_LIMITS = {
  videoStart: { min: 0, max: 86_400 },
  iconSize: { min: 16, max: 128 },
  socialSize: { min: 16, max: 48 },
  paymentHeight: { min: 16, max: 48 },
  logoHeight: { min: 24, max: 160 },
  logoWidth: { min: 40, max: 600 },
  ctaTitle: 120,
  ctaText: 400,
  promoBadge: 24,
  customHtml: 20_000,
} as const

/** Maximum length of each translatable B4 text prop (backend ElementRegistry::TRANSLATABLE; nested props with a dot). */
export const B4_TEXT_LIMITS = {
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
} as const

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,20}$/
const VIMEO_ID = /^\d{1,20}$/

/** Longest video URL normalize accepts (backend ElementRegistry::VIDEO_URL_MAX). */
export const VIDEO_URL_MAX = 500

const VIDEO_PATTERNS: [VideoProvider, RegExp][] = [
  ['youtube', /^https?:\/\/(?:www\.|m\.)?youtube\.com\/watch\?(?:[^\s#]*&)?v=([A-Za-z0-9_-]{6,20})(?:[&#][^\s]*)?$/],
  ['youtube', /^https?:\/\/youtu\.be\/([A-Za-z0-9_-]{6,20})(?:[?#][^\s]*)?$/],
  ['youtube', /^https?:\/\/(?:www\.|m\.)?youtube\.com\/shorts\/([A-Za-z0-9_-]{6,20})(?:[?#][^\s]*)?$/],
  ['vimeo', /^https?:\/\/(?:www\.)?vimeo\.com\/(\d{1,20})(?:[/?#][^\s]*)?$/],
]

/**
 * A video URL the builder accepts → provider and id (the backend's ElementRegistry::parseVideoUrl
 * patterns): YouTube `youtube.com/watch?v=<id>`, `youtu.be/<id>`, `youtube.com/shorts/<id>`
 * (id 6–20 of `[A-Za-z0-9_-]`); Vimeo `vimeo.com/<digits>`. Anything else is null.
 */
export function parseVideoUrl(value: unknown): { provider: VideoProvider; video_id: string } | null {
  if (typeof value !== 'string' || value.length > VIDEO_URL_MAX) return null
  for (const [provider, pattern] of VIDEO_PATTERNS) {
    const match = pattern.exec(value)
    if (match?.[1]) return { provider, video_id: match[1] }
  }
  return null
}

/** The privacy-enhanced player URL of a video (no cookies before play; Vimeo `dnt=1`). Null for an invalid id. */
export function videoEmbedUrl(provider: unknown, videoId: unknown, options: { autoplay?: boolean; start?: number } = {}): string | null {
  const start = typeof options.start === 'number' && Number.isInteger(options.start) && options.start > 0 ? options.start : 0
  if (provider === 'youtube' && typeof videoId === 'string' && YOUTUBE_ID.test(videoId)) {
    const query = new URLSearchParams({ rel: '0' })
    // The visitor clicked play: start playing (muted when the owner asked for autoplay).
    query.set('autoplay', '1')
    if (options.autoplay) query.set('mute', '1')
    if (start) query.set('start', String(start))
    return `https://www.youtube-nocookie.com/embed/${videoId}?${query.toString()}`
  }
  if (provider === 'vimeo' && typeof videoId === 'string' && VIMEO_ID.test(videoId)) {
    const query = new URLSearchParams({ dnt: '1', autoplay: '1' })
    if (options.autoplay) query.set('muted', '1')
    return `https://player.vimeo.com/video/${videoId}?${query.toString()}${start ? `#t=${start}s` : ''}`
  }
  return null
}

/**
 * B6 section background video: the privacy-enhanced player muted, autoplaying, looping, without
 * controls and inline on phones (YouTube `playlist=<id>` makes `loop` work; Vimeo `background=1`).
 */
export function backgroundVideoEmbedUrl(provider: unknown, videoId: unknown): string | null {
  if (provider === 'youtube' && typeof videoId === 'string' && YOUTUBE_ID.test(videoId)) {
    const query = new URLSearchParams({ autoplay: '1', mute: '1', loop: '1', playlist: videoId, controls: '0', playsinline: '1', rel: '0', disablekb: '1', modestbranding: '1' })
    return `https://www.youtube-nocookie.com/embed/${videoId}?${query.toString()}`
  }
  if (provider === 'vimeo' && typeof videoId === 'string' && VIMEO_ID.test(videoId)) {
    const query = new URLSearchParams({ background: '1', dnt: '1', autoplay: '1', muted: '1', loop: '1', playsinline: '1' })
    return `https://player.vimeo.com/video/${videoId}?${query.toString()}`
  }
  return null
}

/** An integer in [min, max], else the fallback. */
export function boundedInt(value: unknown, min: number, max: number, fallback: number): number {
  return isNumber(value) && Number.isInteger(value) && value >= min && value <= max ? value : fallback
}

/* ----------------------------------------------------------------------------------------------
 * B4 theme `layout.listing_columns`
 * -------------------------------------------------------------------------------------------- */

export const LISTING_COLUMN_OPTIONS = { desktop: [3, 4, 5], tablet: [2, 3, 4], mobile: [1, 2] } as const

/** Today's listing grid (`grid-cols-2 md:grid-cols-3`): 3 per row from 768 px, 2 below. */
export const DEFAULT_LISTING_COLUMNS = { desktop: 3, tablet: 3, mobile: 2 } as const satisfies ListingColumns

/** The theme's products per row with every device set; missing or invalid values take today's grid. */
export function normalizeListingColumns(value: unknown): ListingColumns {
  const source = isObject(value) ? value : {}
  const pick = <K extends keyof ListingColumns>(key: K): ListingColumns[K] =>
    ((LISTING_COLUMN_OPTIONS[key] as readonly number[]).includes(source[key] as number) ? source[key] : DEFAULT_LISTING_COLUMNS[key]) as ListingColumns[K]
  return { desktop: pick('desktop'), tablet: pick('tablet'), mobile: pick('mobile') }
}

/* ----------------------------------------------------------------------------------------------
 * B6 elements, motion, section shapes (contract §1)
 * -------------------------------------------------------------------------------------------- */

export const B6_ENUMS = {
  /** B9 adds flip-up, flip-left, bounce-in, blur-in and rotate-in; B18 mask-up, mask-left, drop-in, swing and scale-down. */
  motionEntrance: ['none', 'fade', 'slide-up', 'slide-down', 'slide-left', 'slide-right', 'zoom', 'flip-up', 'flip-left', 'bounce-in', 'blur-in', 'rotate-in', 'mask-up', 'mask-left', 'drop-in', 'swing', 'scale-down'],
  /** B18 adds layered_waves and blob. */
  shape: ['wave', 'curve', 'tilt', 'triangle', 'zigzag', 'layered_waves', 'blob'],
  accordionStyle: ['plain', 'boxed'],
  tabsLayout: ['horizontal', 'vertical'],
  iconBoxLayout: ['top', 'left'],
  iconStyle: ['plain', 'circle', 'square'],
  iconListLayout: ['vertical', 'inline'],
  quoteStyle: ['plain', 'card', 'large'],
  noticeTone: ['info', 'success', 'warning', 'promo'],
  stepsLayout: ['horizontal', 'vertical'],
  /** B8a adds the stacked kinds. */
  chartKind: ['bar', 'column', 'line', 'area', 'pie', 'donut', 'stacked-column', 'stacked-bar'],
  chartUnitPosition: ['before', 'after'],
  chartShowValues: ['none', 'last', 'all-small'],
  galleryAspect: ['square', '4:3', '3:4', '16:9', 'auto'],
  galleryGap: ['sm', 'md', 'lg'],
  speed: ['slow', 'normal', 'fast'],
  marqueeDirection: ['left', 'right'],
  marqueeSeparator: ['dot', 'star', 'leaf', 'none'],
  categoryCardLayout: ['overlay', 'below'],
  spotlightLayout: ['image-left', 'image-right'],
  trustBadgesStyle: ['row', 'grid'],
} as const

/** Item counts and numeric bounds of the B6 props (min / max inclusive). */
export const B6_LIMITS = {
  motionDuration: { min: 200, max: 2000 },
  motionDelay: { min: 0, max: 2000 },
  shapeHeight: { min: 16, max: 200 },
  accordionItems: { min: 1, max: 20 },
  tabsItems: { min: 2, max: 8 },
  iconListItems: { min: 1, max: 20 },
  counterItems: { min: 1, max: 6 },
  counterValue: { min: 0, max: 1_000_000_000 },
  stepsItems: { min: 2, max: 8 },
  galleryImages: { min: 1, max: 30 },
  galleryColumns: { min: 2, max: 6 },
  carouselImages: { min: 1, max: 20 },
  carouselAutoplay: { min: 0, max: 15 },
  logos: { min: 2, max: 24 },
  mapHeight: { min: 200, max: 600 },
  mapZoom: { min: 3, max: 20 },
  hotspots: { min: 1, max: 8 },
  /** B17: up to 8 (was 6). */
  trustBadges: { min: 1, max: 8 },
  recentlyViewed: { min: 4, max: 12 },
  marqueeItems: { min: 1, max: 10 },
  chartLabels: { min: 1, max: 24 },
  chartSeries: { min: 1, max: 6 },
  chartPieLabels: 8,
  chartHeight: { min: 200, max: 600 },
  counterPrefix: 4,
} as const

/**
 * Maximum length of each B6 text prop (✱ = translatable). Item fields are named `<list>.*.<field>`,
 * chart labels `labels.*`. `counter` `items.*.prefix` and `chart` `unit` are not translated.
 */
export const B6_TEXT_LIMITS = {
  accordion: { 'items.*.title': 120, 'items.*.html': 5000 },
  tabs: { 'items.*.title': 60, 'items.*.html': 8000 },
  icon_box: { title: 120, text: 400 },
  icon_list: { 'items.*.text': 160 },
  quote: { text: 600, author: 80, role: 80 },
  notice: { title: 120, text: 400 },
  counter: { 'items.*.prefix': 4, 'items.*.suffix': 8, 'items.*.label': 60 },
  steps: { 'items.*.title': 80, 'items.*.text': 300 },
  chart: { title: 120, description: 300, 'labels.*': 40, 'series.*.name': 40, unit: 8 },
  gallery: { 'images.*.alt': 200, 'images.*.caption': 200 },
  image_carousel: { 'images.*.alt': 200, 'images.*.caption': 200 },
  logo_carousel: { 'logos.*.alt': 200 },
  map: { query: 200, title: 120 },
  category_card: { title: 120, button_label: 30 },
  product_spotlight: { badge: 24 },
  shop_the_look: { alt: 200, title: 120 },
  trust_badges: { 'items.*.title': 60, 'items.*.text': 120 },
  recently_viewed: { title: 120 },
  marquee: { 'items.*.text': 120 },
} as const

/** A list item's id: like a node id (`^[a-z][a-z0-9_-]{1,31}$`), unique within its list. */
export const ITEM_ID = /^[a-z][a-z0-9_-]{1,31}$/

/** A finite number with at most two decimals. */
export function hasTwoDecimals(value: unknown): value is number {
  return isNumber(value) && Math.abs(Math.round(value * 100) - value * 100) < 1e-6
}

/** B6 section `shape_top` / `shape_bottom`: null, or a valid shape (anything else is dropped to null). */
export function normalizeSectionShape(value: unknown): SectionShape | null {
  if (!isObject(value)) return null
  const shape = oneOf(value.shape, B6_ENUMS.shape)
  const color = normalizeColor(value.color)
  if (!shape || !color || !isInt(value.height, B6_LIMITS.shapeHeight.min, B6_LIMITS.shapeHeight.max)) return null
  const out: SectionShape = { shape, color, height: value.height, flip: value.flip === true }
  // B18: kept only when it moves.
  const animate = oneOf(value.animate, B18_ENUMS.shapeAnimate)
  if (animate && animate !== 'none') out.animate = animate
  return out
}

/** Gallery `columns`: base 2–6 (default 3); tablet / mobile only when valid. */
export function normalizeGalleryColumns(value: unknown): { base: number; tablet?: number; mobile?: number } {
  const source = isObject(value) ? value : {}
  const { min, max } = B6_LIMITS.galleryColumns
  const out: { base: number; tablet?: number; mobile?: number } = { base: isInt(source.base, min, max) ? source.base : 3 }
  // Phones may show one column per row.
  if (isInt(source.tablet, 1, max)) out.tablet = source.tablet
  if (isInt(source.mobile, 1, max)) out.mobile = source.mobile
  return out
}

/** The items of a list prop that have a valid id (unique), in order; non-objects are skipped. */
export function listItems(value: unknown, max: number): Obj[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: Obj[] = []
  for (const item of value) {
    if (!isObject(item) || typeof item.id !== 'string' || !ITEM_ID.test(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    out.push(item)
    if (out.length >= max) break
  }
  return out
}

/* ----------------------------------------------------------------------------------------------
 * B8a elements (contract §1): selling blocks, trust & people, progress bars, chart additions
 * -------------------------------------------------------------------------------------------- */

export const B8A_ENUMS = {
  chartDataSource: ['manual', 'store.products_per_category', 'store.rating_breakdown'],
  beforeAfterOrientation: ['horizontal', 'vertical'],
  beforeAfterAspect: ['1:1', '4:3', '3:2', '16:9'],
  comparisonCell: ['yes', 'no', 'text'],
  flashSaleStyle: ['bar', 'card'],
  teamLinkKind: ['facebook', 'instagram', 'linkedin', 'x', 'youtube', 'tiktok', 'website', 'email'],
  teamStyle: ['card', 'plain', 'circle'],
  reviewSource: ['latest', 'top_rated', 'product'],
  reviewLayout: ['grid', 'carousel'],
  photoGap: ['none', 'sm', 'md'],
  photoHover: ['none', 'zoom', 'overlay'],
  weekDay: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
  weekStarts: ['sat', 'sun', 'mon'],
  progressStyle: ['bar', 'ring'],
} as const

/** Item counts and numeric bounds of the B8a props (min / max inclusive). */
export const B8A_LIMITS = {
  plans: { min: 1, max: 4 },
  planFeatures: { min: 0, max: 12 },
  beforeAfterStart: { min: 0, max: 100 },
  comparisonColumns: { min: 2, max: 4 },
  comparisonRows: { min: 1, max: 20 },
  flashSaleProducts: { min: 2, max: 8 },
  bundleItems: { min: 2, max: 4 },
  teamMembers: { min: 1, max: 12 },
  teamLinks: { min: 0, max: 5 },
  teamColumns: { min: 2, max: 4 },
  reviewMinRating: { min: 1, max: 5 },
  reviewLimit: { min: 3, max: 12 },
  photoImages: { min: 3, max: 24 },
  photoColumns: { min: 3, max: 6 },
  progressItems: { min: 1, max: 10 },
  progressValue: { min: 0, max: 100 },
  stackedSeries: { min: 2, max: 6 },
  /** Store-source charts: at most this many categories. */
  storeChartLabels: 12,
} as const

/** Maximum length of each B8a text prop (✱ = translatable; nested list fields with `*`). Team `members.*.name` is not translated. */
export const B8A_TEXT_LIMITS = {
  pricing_table: {
    'plans.*.name': 60,
    'plans.*.price_text': 24,
    'plans.*.period': 24,
    'plans.*.description': 200,
    'plans.*.features.*.text': 120,
    'plans.*.button.label': 30,
    'plans.*.badge': 24,
  },
  before_after: { 'before.alt': 200, 'after.alt': 200, before_label: 24, after_label: 24 },
  comparison_table: { 'columns.*.title': 60, 'rows.*.label': 80, 'rows.*.cells.*.text': 60 },
  flash_sale_bar: { title: 80, text: 160, 'button.label': 30 },
  bundle: { title: 80, text: 200, button_label: 30 },
  team: { 'members.*.name': 80, 'members.*.role': 80, 'members.*.bio': 300 },
  review_wall: { title: 120 },
  photo_grid: { 'images.*.alt': 200, 'profile.label': 60 },
  store_hours: { title: 80, note: 200 },
  progress_bars: { 'items.*.label': 60 },
} as const

/** A NUMERIC money string: ≥ 0, at most two decimals ("0", "1250", "99.5", "99.50"). */
const MONEY = /^\d{1,12}(\.\d{1,2})?$/

export function isMoneyString(value: unknown): value is string {
  return typeof value === 'string' && MONEY.test(value)
}

/** "HH:MM", 00:00–23:59. */
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isTime(value: unknown): value is string {
  return typeof value === 'string' && TIME.test(value)
}

/** Minutes since midnight of a valid "HH:MM", else null. */
export function timeMinutes(value: unknown): number | null {
  if (!isTime(value)) return null
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5))
}

const EMAIL_LINK = /^mailto:[^\s@<>"'\\/?#]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/
const HTTPS_URL = /^https:\/\/[^/\s\\<>"]/
const HTTP_URL = /^https?:\/\/[^/\s\\<>"]/i

/** Longest team link (backend rule). */
export const TEAM_LINK_MAX = 255

/**
 * A team member's link by kind: `email` → `mailto:<address>` (a plain address, no query),
 * `website` an absolute http(s) URL, the social kinds https only; at most 255 characters.
 * Anything else is null.
 */
export function teamLinkUrl(kind: unknown, url: unknown): string | null {
  if (typeof url !== 'string' || url.length > TEAM_LINK_MAX || /[\s<>"\\]/.test(url)) return null
  if (kind === 'email') return EMAIL_LINK.test(url) ? url : null
  if (kind === 'website') return HTTP_URL.test(url) ? url : null
  if (!oneOf(kind, B8A_ENUMS.teamLinkKind)) return null
  return HTTPS_URL.test(url) ? url : null
}

/** Whether a chart's `data_source` is one of the store counts (resolved into `data[id]`). */
export function isStoreSource(value: unknown): value is 'store.products_per_category' | 'store.rating_breakdown' {
  return value === 'store.products_per_category' || value === 'store.rating_breakdown'
}

/** A number with at most one decimal (progress values). */
export function hasOneDecimal(value: unknown): value is number {
  return isNumber(value) && Math.abs(Math.round(value * 10) - value * 10) < 1e-6
}

/** `columns` of team (base 2–4) and photo grid (base 3–6): base in range (else `fallback`); tablet / mobile 1…max when valid. */
export function normalizeColumns(value: unknown, range: { min: number; max: number }, fallback: number): { base: number; tablet?: number; mobile?: number } {
  const source = isObject(value) ? value : {}
  const out: { base: number; tablet?: number; mobile?: number } = { base: isInt(source.base, range.min, range.max) ? source.base : fallback }
  if (isInt(source.tablet, 1, range.max)) out.tablet = source.tablet
  if (isInt(source.mobile, 1, range.max)) out.mobile = source.mobile
  return out
}

/* ----------------------------------------------------------------------------------------------
 * B8b: popup settings, the form element and the button `action` (contract §1, §2)
 * -------------------------------------------------------------------------------------------- */

export const B8B_ENUMS = {
  popupLayout: ['modal', 'slide_in', 'bar_top', 'bar_bottom', 'fullscreen'],
  popupPosition: ['bottom_left', 'bottom_right'],
  popupWidth: ['sm', 'md', 'lg', 'full'],
  popupTrigger: ['on_load', 'on_scroll', 'on_exit'],
  popupFrequency: ['every_page_view', 'once_per_session', 'once_every_days', 'once_forever'],
  popupPages: ['all', 'home', 'shop', 'paths'],
  popupDevices: ['all', 'desktop', 'mobile'],
  popupAudience: ['all', 'guests', 'signed_in'],
  buttonAction: ['link', 'dismiss'],
  formFieldKind: ['text', 'email', 'phone', 'textarea', 'number', 'select', 'radio', 'checkbox', 'checkboxes', 'date'],
  formLayout: ['stacked', 'two_columns'],
} as const

/** Numeric bounds and counts of B8b (min / max inclusive). */
export const B8B_LIMITS = {
  popupDelay: { min: 0, max: 120 },
  popupScroll: { min: 10, max: 90 },
  popupDays: { min: 1, max: 365 },
  popupPriority: { min: 0, max: 100 },
  popupPaths: { min: 0, max: 20 },
  /** Characters of one `pages.paths` entry. */
  popupPathLength: 120,
  formFields: { min: 1, max: 20 },
  formOptions: { min: 2, max: 20 },
  formMaxLength: { min: 1, max: 2000 },
  /** Bounds of a number field's min / max. */
  formNumber: { min: -1_000_000_000, max: 1_000_000_000 },
} as const

/** Maximum length of each B8b text (✱ translatable). */
export const B8B_TEXT_LIMITS = {
  popup: { label: 120 },
  form: {
    title: 120,
    text: 400,
    submit_label: 30,
    success_message: 300,
    'consent.text': 300,
    'fields.*.label': 80,
    'fields.*.placeholder': 80,
    'fields.*.help': 160,
    'fields.*.options.*.label': 60,
  },
} as const

/** What popup settings normalize fills in (a partial or older document still gets every key). */
export const POPUP_DEFAULTS: PopupSettings = {
  layout: 'modal',
  position: 'bottom_right',
  width: 'md',
  overlay: true,
  close_on_overlay: true,
  trigger: { kind: 'on_load', delay_seconds: 5, scroll_percent: 50 },
  frequency: { kind: 'once_per_session', days: 7 },
  stop_after_action: true,
  pages: { kind: 'all', paths: [] },
  devices: 'all',
  audience: 'all',
  priority: 50,
  label: '',
  starts_at: null,
  ends_at: null,
  translations: {},
}

/** on_exit's delay on touch devices (no pointer to leave the page) when `delay_seconds` is 0 (templates set 20). */
export const POPUP_EXIT_FALLBACK_SECONDS = 20

/** Path prefixes no popup covers (the server's `never_on`; it refuses them in `pages.paths` as POPUP_PAGE_FORBIDDEN). */
export const POPUP_NEVER_ON = ['/checkout', '/cart', '/account', '/order'] as const

/** A site path prefix of `pages.paths` (lower case, like `/p/eid-sale`). */
const POPUP_PATH = /^\/[a-z0-9][a-z0-9/_.~-]{0,119}$/

/** Whether a path lies under one of the prefixes (`/order` covers `/order/123`, like the contract's `/account*`). */
export function isUnderPrefix(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => typeof prefix === 'string' && prefix.startsWith('/') && pathname.startsWith(prefix))
}

export function isPopupPath(value: unknown): value is string {
  return typeof value === 'string' && POPUP_PATH.test(value) && !isUnderPrefix(value, POPUP_NEVER_ON)
}

/** Pages a popup never covers (buying and account tasks), whatever its settings say; `neverOn` adds the server's list. */
export function isPopupBlockedPathname(pathname: string, neverOn: readonly string[] = []): boolean {
  return isUnderPrefix(pathname.toLowerCase(), [...POPUP_NEVER_ON, ...neverOn])
}

/** An ISO-8601 date-time the browser can read, else null. */
export function isoOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)) ? value : null
}

/**
 * Popup settings with every key valid: invalid or missing values take POPUP_DEFAULTS (the storefront
 * draws whatever arrives safely; the server refuses invalid settings on save).
 */
export function normalizePopupSettings(value: unknown): PopupSettings {
  const v: Obj = isObject(value) ? value : {}
  const d = POPUP_DEFAULTS
  const trigger: Obj = isObject(v.trigger) ? v.trigger : {}
  const frequency: Obj = isObject(v.frequency) ? v.frequency : {}
  const pages: Obj = isObject(v.pages) ? v.pages : {}
  const L = B8B_LIMITS
  return {
    layout: oneOf(v.layout, B8B_ENUMS.popupLayout) ?? d.layout,
    position: oneOf(v.position, B8B_ENUMS.popupPosition) ?? d.position,
    width: oneOf(v.width, B8B_ENUMS.popupWidth) ?? d.width,
    overlay: typeof v.overlay === 'boolean' ? v.overlay : d.overlay,
    close_on_overlay: typeof v.close_on_overlay === 'boolean' ? v.close_on_overlay : d.close_on_overlay,
    trigger: {
      kind: oneOf(trigger.kind, B8B_ENUMS.popupTrigger) ?? d.trigger.kind,
      delay_seconds: isInt(trigger.delay_seconds, L.popupDelay.min, L.popupDelay.max) ? trigger.delay_seconds : d.trigger.delay_seconds,
      scroll_percent: isInt(trigger.scroll_percent, L.popupScroll.min, L.popupScroll.max) ? trigger.scroll_percent : d.trigger.scroll_percent,
    },
    frequency: {
      kind: oneOf(frequency.kind, B8B_ENUMS.popupFrequency) ?? d.frequency.kind,
      days: isInt(frequency.days, L.popupDays.min, L.popupDays.max) ? frequency.days : d.frequency.days,
    },
    stop_after_action: typeof v.stop_after_action === 'boolean' ? v.stop_after_action : d.stop_after_action,
    pages: {
      kind: oneOf(pages.kind, B8B_ENUMS.popupPages) ?? d.pages.kind,
      paths: Array.isArray(pages.paths) ? pages.paths.filter(isPopupPath).slice(0, L.popupPaths.max) : [],
    },
    devices: oneOf(v.devices, B8B_ENUMS.popupDevices) ?? d.devices,
    audience: oneOf(v.audience, B8B_ENUMS.popupAudience) ?? d.audience,
    priority: isInt(v.priority, L.popupPriority.min, L.popupPriority.max) ? v.priority : d.priority,
    label: typeof v.label === 'string' ? v.label.slice(0, B8B_TEXT_LIMITS.popup.label) : '',
    starts_at: isoOrNull(v.starts_at),
    ends_at: isoOrNull(v.ends_at),
    translations: normalizePopupTranslations(v.translations),
  }
}

function normalizePopupTranslations(value: unknown): Record<string, { label?: string }> {
  if (!isObject(value)) return {}
  const out: Record<string, { label?: string }> = {}
  for (const [locale, entry] of Object.entries(value)) {
    if (/^[a-z]{2}$/.test(locale) && isObject(entry) && typeof entry.label === 'string') out[locale] = { label: entry.label.slice(0, B8B_TEXT_LIMITS.popup.label) }
  }
  return out
}

/** Popup settings as served publicly (no schedule or translations), every key valid. */
export function normalizeStorePopupSettings(value: unknown): StorePopupSettings {
  const settings: Partial<PopupSettings> = normalizePopupSettings(value)
  delete settings.starts_at
  delete settings.ends_at
  delete settings.translations
  return settings as StorePopupSettings
}

/** A plain e-mail address (≤ 254 characters). */
const EMAIL = /^[^\s@<>"'\\(),;:]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/

export function isEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && EMAIL.test(value)
}

/** Kinds of form field that hold options (2–20). */
export const FORM_OPTION_KINDS: readonly string[] = ['select', 'radio', 'checkboxes']

/** A button's action as stored: 'dismiss', or undefined for a link (the server drops `link`). */
export function buttonAction(props: unknown): 'dismiss' | undefined {
  return isObject(props) && props.action === 'dismiss' ? 'dismiss' : undefined
}

/* ----------------------------------------------------------------------------------------------
 * P2a: the one-product order form (`order_form`)
 * -------------------------------------------------------------------------------------------- */

export const ORDER_FORM_ENUMS = {
  email: ['hidden', 'optional', 'required'],
  note: ['hidden', 'optional'],
  payment: ['cod_only', 'store_methods'],
  layout: ['stacked', 'two_columns'],
} as const

/** Quantity bounds (min / max inclusive): the starting quantity and the most one order may take. */
export const ORDER_FORM_LIMITS = {
  quantityDefault: { min: 1, max: 10 },
  quantityMax: { min: 1, max: 20 },
} as const

/** Maximum length of each order form text (✱ translatable). */
export const ORDER_FORM_TEXT_LIMITS = {
  title: 120,
  text: 400,
  button_label: 60,
  success_message: 400,
  'upsell.label': 120,
} as const

/* ----------------------------------------------------------------------------------------------
 * B9: more motion, hover effects, parallax, page SEO and global sections (contract §1, §4, §5)
 * -------------------------------------------------------------------------------------------- */

export const B9_ENUMS = {
  motionRepeat: ['once', 'every_time'],
  /** B18 adds wiggle, heartbeat, breathe, shine and spin-slow. */
  motionLoop: ['none', 'pulse', 'float', 'shake', 'glow', 'wiggle', 'heartbeat', 'breathe', 'shine', 'spin-slow'],
  /** B18 adds tilt-3d, zoom-image, glare, pop, lift-shadow and shine. */
  hoverEffect: ['none', 'lift', 'grow', 'shrink', 'tilt', 'glow', 'underline', 'tilt-3d', 'zoom-image', 'glare', 'pop', 'lift-shadow', 'shine'],
  parallax: ['none', 'slow', 'medium'],
  globalContext: ['page', 'header', 'footer'],
} as const

/** Numeric bounds of B9 (min / max inclusive, ms). */
export const B9_LIMITS = {
  staggerChildren: { min: 0, max: 500 },
  hoverDuration: { min: 100, max: 600 },
  /** An attention loop plays this many cycles, then stops (unless `loop_forever`). */
  loopCycles: 3,
} as const

/** What an absent B9 key means (normalize never fills these in). */
export const B9_DEFAULTS = {
  motionRepeat: 'once',
  staggerChildren: 0,
  motionLoop: 'none',
  loopForever: false,
  hoverDuration: 250,
} as const

/** Maximum length of the page SEO texts (✱ translatable: `seo.translations.<lang>.title|description`). */
export const SEO_LIMITS = { title: 70, description: 160 } as const

/** PB5: the longest preferred address (backend SEO_CANONICAL_MAX). */
export const CANONICAL_MAX = 2048

/** PB5: an http(s) URL or a path on the store (`/…`, not `//…`), as the server accepts. */
export function canonicalAddress(value: unknown): value is string {
  // eslint-disable-next-line no-control-regex
  if (typeof value !== 'string' || value.length === 0 || value.length > CANONICAL_MAX || /[\s\u0000-\u001f\u007f]/.test(value)) return false
  if (value.startsWith('/')) return !value.startsWith('//') && !value.startsWith('/\\')
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.host !== ''
  } catch {
    return false
  }
}

/** Documents that carry `seo` (page and cms contexts). */
export const SEO_CONTEXTS: readonly DocumentContext[] = ['page', 'cms']

export const LANG = /^[a-z]{2}$/

/**
 * B9 page SEO with every key valid (the server's shape): blank texts → null, texts cut to their
 * limits (the server refuses longer ones on save), an image only with a valid media id,
 * translations (always an object) only for title / description. Null when the value is not an
 * object (no SEO set).
 */
export function normalizeSeo(value: unknown): PageSeo | null {
  if (!isObject(value)) return null
  const text = (raw: unknown, max: number) => (typeof raw === 'string' && raw.trim() !== '' ? raw.slice(0, max) : null)
  const image = isObject(value.image) && isUuid(value.image.media_id) ? { media_id: value.image.media_id } : null
  const translations: PageSeo['translations'] = {}
  if (isObject(value.translations)) {
    for (const [lang, entry] of Object.entries(value.translations)) {
      if (!LANG.test(lang) || !isObject(entry)) continue
      const out: { title?: string; description?: string } = {}
      const title = text(entry.title, SEO_LIMITS.title)
      const description = text(entry.description, SEO_LIMITS.description)
      if (title !== null) out.title = title
      if (description !== null) out.description = description
      if (Object.keys(out).length > 0) translations[lang] = out
    }
  }
  const canonical = typeof value.canonical === 'string' ? value.canonical.trim() : ''
  return {
    title: text(value.title, SEO_LIMITS.title),
    description: text(value.description, SEO_LIMITS.description),
    image,
    noindex: value.noindex === true,
    // PB5: only when set (as the server keeps them).
    ...(value.nofollow === true ? { nofollow: true as const } : {}),
    ...(canonicalAddress(canonical) ? { canonical } : {}),
    translations,
  }
}

/** A global section reference (`{id, type: 'global_section', ref: <uuid>, hidden, schedule}`) in a document's `sections[]`. */
export function isGlobalSectionNode(value: unknown): value is GlobalSectionNode {
  return isObject(value) && value.type === 'global_section' && typeof value.id === 'string' && isUuid(value.ref)
}

/** A draft payload's unavailable global reference (`type: 'global_section'`, `state: 'unavailable'`, no columns). */
export function isUnavailableGlobal(value: unknown): value is RenderUnavailableGlobal {
  return isObject(value) && value.type === 'global_section' && value.state === 'unavailable' && typeof value.id === 'string'
}

/** Which document contexts a global of each context may be referenced from (never from a global or a popup). */
export const GLOBAL_CONTEXT_USES: Record<GlobalContext, readonly DocumentContext[]> = {
  // B14: page globals also in store page templates.
  page: ['page', 'cms', 'zone', 'template', 'product'],
  header: ['header'],
  footer: ['footer'],
}

/** Whether a global of context `global` may be placed in a document of `context`. */
export function globalFitsContext(global: unknown, context: DocumentContext): boolean {
  const kind = oneOf(global, B9_ENUMS.globalContext)
  return kind ? GLOBAL_CONTEXT_USES[kind].includes(context) : false
}

/* ----------------------------------------------------------------------------------------------
 * B17: ornament, payment badges, delivery promise, Bangla date (contract §1)
 * -------------------------------------------------------------------------------------------- */

export const B17_ENUMS = {
  ornamentName: [
    'crescent_star',
    'lantern',
    'mosque_dome',
    'alpona_border',
    'alpona_round',
    'kash_flower',
    'dhak',
    'diya',
    'shapla',
    'flag_ribbon',
    'shaheed_minar',
    'snowflake',
    'gift_box',
    'confetti',
    'sparkle',
    'sale_tag',
  ],
  /** Only border drawings repeat across the width. */
  ornamentRepeatable: ['alpona_border', 'flag_ribbon'],
  ornamentFlip: ['none', 'horizontal', 'vertical', 'both'],
  align: ['left', 'center', 'right'],
  paymentWallet: ['bkash', 'nagad', 'rocket', 'upay'],
  paymentStyle: ['chips', 'list', 'cards'],
  deliveryLayout: ['cards', 'list', 'bar'],
  banglaDateStyle: ['plain', 'badge', 'card'],
} as const

export const B17_LIMITS = {
  ornamentSize: { min: 16, max: 480 },
  ornamentOpacity: { min: 10, max: 100 },
  deliveryZones: { min: 1, max: 12 },
} as const

/** Maximum length of each B17 text prop (✱ translatable). */
export const B17_TEXT_LIMITS = {
  payment_badges: { title: 80, note: 200 },
  delivery_promise: { title: 80 },
  bangla_date: { prefix: 60 },
} as const

/* ----------------------------------------------------------------------------------------------
 * B14: live text and the store page templates' main parts (contract §2, §3)
 * -------------------------------------------------------------------------------------------- */

export const B14_ENUMS = {
  dynamicTag: ['p', 'h1', 'h2', 'h3', 'span'],
  dynamicFormat: ['default', 'money', 'number', 'date'],
  dynamicField: [...STORE_FIELDS, ...Object.values(TEMPLATE_FIELDS).flat()],
  listingScope: ['current', 'all', 'categories', 'brands', 'on_sale', 'new_arrivals'],
  filterLayout: ['sidebar', 'top', 'drawer'],
  listingSort: ['featured', 'popularity', 'latest', 'price_asc', 'price_desc', 'name', 'rating'],
  listingPagination: ['pages', 'load_more'],
  listingFilters: ['price', 'brand', 'category', 'attributes', 'availability', 'on_sale'],
  /** CAT1: the page's description and subcategories above a listing template's products. */
  listingDescription: ['none', 'short', 'full'],
  listingSubcategories: ['none', 'chips', 'tiles'],
  /** B23c: cart / checkout summary side. */
  summaryPosition: ['right', 'left'],
  checkoutOptionStyle: ['cards', 'grid', 'list'],
  checkoutSectionStyle: ['filled', 'outlined', 'plain'],
  /** CF3. */
  checkoutCardRadius: ['theme', 'none', 'small', 'large'],
  checkoutInputStyle: ['outlined', 'filled', 'underline'],
  checkoutLabelStyle: ['above', 'inside'],
} as const

export const B14_LIMITS = {
  perPage: [12, 24, 36, 48],
  scopeIds: { min: 1, max: 20 },
  columns: { desktop: { min: 3, max: 5 }, tablet: { min: 2, max: 4 }, mobile: { min: 1, max: 2 } },
} as const

/** Maximum length of each B14 text prop (✱ translatable). */
export const B14_TEXT_LIMITS = {
  dynamic_text: { prefix: 80, suffix: 80, fallback: 200 },
  not_found_message: { heading: 120, text: 400 },
  checkout_body: { trust_text: 160 },
} as const

/* ----------------------------------------------------------------------------------------------
 * B18: Motion studio — easing, text effects, card hover, animated dividers, motion theme marker
 * (contract §1, the backend's B18 contract). All keys optional, kept only when set.
 * -------------------------------------------------------------------------------------------- */

export const B18_ENUMS = {
  motionEasing: ['smooth', 'snappy', 'gentle', 'spring', 'bounce', 'linear'],
  textEffect: ['none', 'typewriter', 'rotate_words', 'reveal_words', 'reveal_letters', 'gradient_shimmer', 'highlight_draw', 'underline_draw'],
  textEffectSpeed: ['slow', 'normal', 'fast'],
  textEffectColorRole: ['primary', 'accent', 'secondary'],
  cardHover: ['none', 'lift', 'zoom_image', 'tilt_3d', 'glare', 'second_image'],
  shapeAnimate: ['none', 'flow', 'drift', 'pulse'],
  motionTheme: ['calm', 'lively', 'festive', 'premium', 'minimal'],
  /** Elements that take `props.text_effect` (cta: on its title). */
  textEffectElements: ['heading', 'text', 'cta'],
  /** Elements that take `props.card_hover` (wrapped sections: at props top level). */
  cardHoverElements: ['product_grid', 'product_carousel', 'product_tabs', 'product_listing', 'listing_products', 'category_card', 'product_spotlight', 'shop_the_look'],
  /** Elements whose cards have a second image (`card_hover: second_image`). */
  cardHoverSecondImageElements: ['product_grid', 'product_carousel', 'product_tabs', 'product_listing', 'listing_products'],
} as const

/** Bounds of B18 (min / max inclusive). */
export const B18_LIMITS = {
  textEffectWords: { min: 1, max: 6 },
  /** Characters per rotating word (trimmed). */
  textEffectWordLength: 40,
  textEffectCycles: { min: 1, max: 5 },
  /** reveal_letters only for texts up to this many characters. */
  revealLettersMax: 80,
} as const

/** Effects that take `cycles`. */
export const CYCLE_EFFECTS: readonly string[] = ['typewriter', 'rotate_words']

/**
 * B18 `props.text_effect` with every key valid, or undefined (absent, `type: none` or not an
 * object). Words only for rotate_words (trimmed, 1–40 chars, at most 6; none left = no effect);
 * cycles only for typewriter / rotate_words (1–5, or explicit null = until paused; absent = default).
 */
export function normalizeTextEffect(value: unknown): TextEffect | undefined {
  if (!isObject(value)) return undefined
  const type = oneOf(value.type, B18_ENUMS.textEffect)
  if (!type || type === 'none') return undefined
  const effect: TextEffect = { type }
  if (type === 'rotate_words') {
    const words = Array.isArray(value.words)
      ? value.words
          .filter((word): word is string => typeof word === 'string')
          .map((word) => word.trim())
          .filter((word) => word.length > 0 && word.length <= B18_LIMITS.textEffectWordLength)
          .slice(0, B18_LIMITS.textEffectWords.max)
      : []
    if (words.length === 0) return undefined
    effect.words = words
  }
  const speed = oneOf(value.speed, B18_ENUMS.textEffectSpeed)
  if (speed) effect.speed = speed
  const role = oneOf(value.color_role, B18_ENUMS.textEffectColorRole)
  if (role) effect.color_role = role
  if (CYCLE_EFFECTS.includes(type) && Object.hasOwn(value, 'cycles')) {
    if (value.cycles === null) effect.cycles = null
    else if (isInt(value.cycles, B18_LIMITS.textEffectCycles.min, B18_LIMITS.textEffectCycles.max)) effect.cycles = value.cycles
  }
  return effect
}

/** B18 `props.card_hover` of an element type, or undefined (none, invalid, or second_image where cards have none). */
export function normalizeCardHover(type: unknown, value: unknown): CardHover | undefined {
  if (!(B18_ENUMS.cardHoverElements as readonly unknown[]).includes(type)) return undefined
  const hover = oneOf(value, B18_ENUMS.cardHover)
  if (!hover || hover === 'none') return undefined
  if (hover === 'second_image' && !(B18_ENUMS.cardHoverSecondImageElements as readonly unknown[]).includes(type)) return undefined
  return hover
}

/** B18 document top-level `motion_theme`, or undefined. */
export function normalizeMotionTheme(value: unknown): MotionTheme | undefined {
  return oneOf(value, B18_ENUMS.motionTheme)
}

const ENTITIES: Record<string, string> = { '&nbsp;': ' ', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&amp;': '&' }

/** Plain text of a rich text html (tags dropped, common entities decoded) — for counting characters. */
export function plainTextOf(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&(?:nbsp|lt|gt|quot|#39|apos|amp);/g, (entity) => ENTITIES[entity] ?? entity)
}

/** The text a text effect animates: heading `text`, text `html` (as plain text), cta `title`. */
export function textEffectSource(type: string, props: unknown): string {
  const p: Obj = isObject(props) ? props : {}
  if (type === 'heading') return typeof p.text === 'string' ? p.text : ''
  if (type === 'text') return typeof p.html === 'string' ? plainTextOf(p.html) : ''
  if (type === 'cta') return typeof p.title === 'string' ? p.title : ''
  return ''
}

/* ----------------------------------------------------------------------------------------------
 * B19: Scroll stories — scroll-linked effects, section background scroll, Ken Burns, the
 * scroll_story and horizontal_gallery elements, the page reading progress bar (contract §1). All
 * keys optional, kept only when set; invalid values are dropped silently like other style keys.
 * -------------------------------------------------------------------------------------------- */

export const B19_ENUMS = {
  scrollEffect: ['none', 'fade', 'rise', 'sink', 'scale_up', 'scale_down', 'rotate', 'slide_left', 'slide_right', 'blur', 'reveal_up', 'reveal_left', 'reveal_circle'],
  scrollIntensity: ['subtle', 'medium', 'strong'],
  scrollRange: ['enter', 'cover', 'exit', 'enter_exit'],
  backgroundScroll: ['none', 'zoom_in', 'zoom_out', 'pan_up', 'pan_down'],
  kenBurns: ['none', 'slow', 'normal'],
  kenBurnsDirection: ['alternate', 'in', 'out'],
  /** Elements that take `props.ken_burns` / `ken_burns_direction` (hero_slider: at props top level). */
  kenBurnsElements: ['hero_slider', 'image_carousel', 'image'],
  scrollStoryMediaSide: ['left', 'right'],
  scrollStoryMediaRatio: ['square', 'portrait', 'landscape'],
  scrollStoryTransition: ['fade', 'slide', 'zoom'],
  horizontalGallerySource: ['images', 'products'],
  horizontalGalleryCardWidth: ['small', 'medium', 'large'],
  scrollProgressPosition: ['top', 'bottom'],
  scrollProgressColorRole: ['primary', 'accent', 'secondary'],
} as const satisfies {
  scrollEffect: readonly ScrollEffect[]
  scrollIntensity: readonly ScrollIntensity[]
  scrollRange: readonly ScrollRange[]
  backgroundScroll: readonly BackgroundScroll[]
  kenBurns: readonly KenBurns[]
  kenBurnsDirection: readonly KenBurnsDirection[]
  [key: string]: readonly string[]
}

/** Counts and bounds of B19 (min / max inclusive). */
export const B19_LIMITS = {
  scrollStorySteps: { min: 2, max: 6 },
  horizontalGalleryItems: { min: 2, max: 12 },
  horizontalGalleryProducts: { min: 2, max: 12 },
  scrollProgressThickness: { min: 2, max: 6 },
  /** Page check HORIZONTAL_GALLERY_LONG: more items than this with `pin` is a tiring pinned scroll. */
  horizontalGalleryPinTiring: 8,
} as const

/** Maximum length of each B19 text prop (✱ translatable). */
export const B19_TEXT_LIMITS = {
  scroll_story: { 'steps.*.alt': 200, 'steps.*.kicker': 60, 'steps.*.heading': 120, 'steps.*.text': 600, 'steps.*.link.label': 40 },
  horizontal_gallery: { 'items.*.alt': 200, 'items.*.caption': 120 },
} as const

/** What an absent B19 key means (normalize never fills these in). */
export const B19_DEFAULTS = {
  scrollIntensity: 'medium',
  scrollRange: 'enter',
  kenBurnsDirection: 'alternate',
  scrollProgress: { position: 'top', color_role: 'primary', thickness: 3 },
} as const satisfies { scrollIntensity: ScrollIntensity; scrollRange: ScrollRange; kenBurnsDirection: KenBurnsDirection; scrollProgress: ScrollProgress }

/** Documents that may carry `scroll_progress` (elsewhere the server answers 422). */
export const SCROLL_PROGRESS_CONTEXTS: readonly DocumentContext[] = ['page', 'cms', 'template']

/** B19 `style.base.scroll` with every key valid, or undefined (absent, `effect: none`, invalid effect). Sparse. */
export function normalizeScroll(value: unknown): ScrollStyle | undefined {
  if (!isObject(value)) return undefined
  const effect = oneOf(value.effect, B19_ENUMS.scrollEffect)
  if (!effect || effect === 'none') return undefined
  const scroll: ScrollStyle = { effect }
  const intensity = oneOf(value.intensity, B19_ENUMS.scrollIntensity)
  if (intensity) scroll.intensity = intensity
  const range = oneOf(value.range, B19_ENUMS.scrollRange)
  if (range) scroll.range = range
  return scroll
}

/** B19 section `props.background_scroll` as a value, or undefined (none / invalid). Whether it applies also needs an image background: see sectionBackgroundScroll. */
export function normalizeBackgroundScroll(value: unknown): Exclude<BackgroundScroll, 'none'> | undefined {
  const scroll = oneOf(value, B19_ENUMS.backgroundScroll)
  return scroll && scroll !== 'none' ? scroll : undefined
}

/**
 * B19: a section's background scroll when it applies — a valid value and a base image background
 * (no background video). It wins over B9 parallax (the server drops parallax when both are set).
 */
export function sectionBackgroundScroll(props: unknown, style: unknown): Exclude<BackgroundScroll, 'none'> | undefined {
  const scroll = normalizeBackgroundScroll(isObject(props) ? props.background_scroll : undefined)
  if (!scroll) return undefined
  const background = normalizeStyle(style).base?.background
  return background?.type === 'image' && background.image && !background.video ? scroll : undefined
}

/** B19 Ken Burns of an element type: `{mode, direction}` (direction defaults to alternate), or undefined (none, invalid, or a type without it). */
export function normalizeKenBurns(type: unknown, props: unknown): { mode: Exclude<KenBurns, 'none'>; direction: KenBurnsDirection } | undefined {
  if (!(B19_ENUMS.kenBurnsElements as readonly unknown[]).includes(type) || !isObject(props)) return undefined
  const mode = oneOf(props.ken_burns, B19_ENUMS.kenBurns)
  if (!mode || mode === 'none') return undefined
  return { mode, direction: oneOf(props.ken_burns_direction, B19_ENUMS.kenBurnsDirection) ?? B19_DEFAULTS.kenBurnsDirection }
}

/** B19 document `scroll_progress` with every key valid (defaults filled in for invalid / absent keys), or undefined when not an object. */
export function normalizeScrollProgress(value: unknown): ScrollProgress | undefined {
  if (!isObject(value)) return undefined
  const D = B19_DEFAULTS.scrollProgress
  const { min, max } = B19_LIMITS.scrollProgressThickness
  return {
    position: oneOf(value.position, B19_ENUMS.scrollProgressPosition) ?? D.position,
    color_role: oneOf(value.color_role, B19_ENUMS.scrollProgressColorRole) ?? D.color_role,
    thickness: isInt(value.thickness, min, max) ? value.thickness : D.thickness,
  }
}

/* ----------------------------------------------------------------------------------------------
 * B20: Animated graphics — the animated_icon and illustration elements, moving section
 * backgrounds (`style.base.background_fx`) and the store-wide add-to-cart effects (theme
 * `effects`). All keys optional, kept only when set; an invalid background_fx is dropped silently
 * like other style keys.
 * -------------------------------------------------------------------------------------------- */

export const B20_ENUMS = {
  animatedIconName: ANIMATED_ICON_NAMES,
  animatedIconAnimation: ['draw', 'pop', 'bounce', 'spin', 'pulse', 'wiggle', 'float', 'none'],
  animatedIconTrigger: ['view', 'hover', 'loop'],
  animatedIconColorRole: ['primary', 'accent', 'secondary', 'text', 'custom'],
  animatedIconBackground: ['none', 'circle', 'square', 'soft'],
  illustrationName: ILLUSTRATION_NAMES,
  illustrationPlay: ['view', 'loop', 'hover'],
  illustrationSize: ['small', 'medium', 'large'],
  illustrationPalette: ['theme', 'mono'],
  align: ['left', 'center', 'right'],
  backgroundFxType: ['none', 'gradient_flow', 'floating_shapes', 'bubbles', 'sparkles', 'snow', 'petals', 'lanterns', 'confetti_fall', 'stars'],
  backgroundFxDensity: ['low', 'medium', 'high'],
  backgroundFxSpeed: ['slow', 'normal'],
  backgroundFxColor: ['primary', 'accent', 'secondary', 'surface'],
  addToCartEffect: ['fly', 'bump', 'none'],
} as const satisfies {
  animatedIconAnimation: readonly AnimatedIconAnimation[]
  animatedIconTrigger: readonly AnimatedIconTrigger[]
  animatedIconColorRole: readonly AnimatedIconColorRole[]
  animatedIconBackground: readonly AnimatedIconBackground[]
  illustrationPlay: readonly IllustrationPlay[]
  illustrationSize: readonly IllustrationSize[]
  illustrationPalette: readonly IllustrationPalette[]
  backgroundFxType: readonly BackgroundFxType[]
  backgroundFxDensity: readonly BackgroundFxDensity[]
  backgroundFxSpeed: readonly BackgroundFxSpeed[]
  backgroundFxColor: readonly BackgroundFxColorRole[]
  addToCartEffect: readonly AddToCartEffect[]
  [key: string]: readonly string[]
}

/** Bounds of B20 (min / max inclusive). */
export const B20_LIMITS = {
  /** animated_icon `size` px. */
  iconSize: { min: 24, max: 160 },
  /** animated_icon `stroke` (integer) in units of the 48-unit drawing. */
  iconStroke: { min: 1, max: 3 },
  /** background_fx `colors`: 1–3 unique roles. */
  backgroundFxColors: { min: 1, max: 3 },
  /** Moving things per background by density. */
  backgroundFxCount: { low: 8, medium: 16, high: 28 },
  /** Page check BACKGROUND_FX_MANY: more moving backgrounds than this on one page. */
  backgroundFxPerPage: 2,
  /** Page check ICON_LOOP_MANY: more looping animated icons than this on one page. */
  iconLoopsPerPage: 6,
} as const

/** Maximum length of each B20 text prop (✱ translatable; empty = decorative). */
export const B20_TEXT_LIMITS = {
  animated_icon: { label: 80 },
  illustration: { alt: 200 },
} as const

/** What an absent / invalid B20 key means. */
export const B20_DEFAULTS = {
  animatedIcon: { name: 'delivery_truck', animation: 'draw', trigger: 'view', size: 64, stroke: 2, color_role: 'primary', background: 'none', label: '' },
  illustration: { name: 'delivery_scene', play: 'view', size: 'medium', align: 'center', palette: 'theme', alt: '' },
  backgroundFxDensity: 'medium',
  backgroundFxSpeed: 'slow',
  effects: { add_to_cart: 'bump', button_feedback: true },
} as const satisfies {
  animatedIcon: { animation: AnimatedIconAnimation; trigger: AnimatedIconTrigger; color_role: AnimatedIconColorRole; background: AnimatedIconBackground; [key: string]: unknown }
  illustration: { play: IllustrationPlay; size: IllustrationSize; palette: IllustrationPalette; [key: string]: unknown }
  backgroundFxDensity: BackgroundFxDensity
  backgroundFxSpeed: BackgroundFxSpeed
  effects: ThemeEffects
}

/** B20 `style.base.background_fx` with every key valid, or undefined (absent, `type: none`, invalid type). Sparse; bad colours drop the `colors` key. */
export function normalizeBackgroundFx(value: unknown): BackgroundFx | undefined {
  if (!isObject(value)) return undefined
  const type = oneOf(value.type, B20_ENUMS.backgroundFxType)
  if (!type || type === 'none') return undefined
  const fx: BackgroundFx = { type }
  const density = oneOf(value.density, B20_ENUMS.backgroundFxDensity)
  if (density) fx.density = density
  const speed = oneOf(value.speed, B20_ENUMS.backgroundFxSpeed)
  if (speed) fx.speed = speed
  if (Array.isArray(value.colors)) {
    const colors = value.colors.map((color) => oneOf(color, B20_ENUMS.backgroundFxColor))
    const { min, max } = B20_LIMITS.backgroundFxColors
    if (colors.length >= min && colors.length <= max && colors.every((color) => color !== undefined) && new Set(colors).size === colors.length) {
      fx.colors = colors as BackgroundFxColorRole[]
    }
  }
  return fx
}

/** B20 theme `effects` with the defaults filled in (absent / null / invalid keys = the defaults). */
export function normalizeThemeEffects(value: unknown): ThemeEffects {
  const d = B20_DEFAULTS.effects
  if (!isObject(value)) return { ...d }
  return {
    add_to_cart: oneOf(value.add_to_cart, B20_ENUMS.addToCartEffect) ?? d.add_to_cart,
    button_feedback: typeof value.button_feedback === 'boolean' ? value.button_feedback : d.button_feedback,
  }
}

/** L1: the theme's header logo height limits in px (backend ThemeSchema::LOGO_HEIGHT). */
export const LOGO_HEIGHT_LIMITS = { desktop: { min: 24, max: 160 }, mobile: { min: 24, max: 96 } } as const

/** L1: the theme `logo_height` with each device a whole number in range, else null (the header style's own size). */
export function resolveLogoHeight(height: unknown): LogoHeight {
  const pick = (device: keyof LogoHeight) => {
    const value = isObject(height) ? height[device] : null
    const { min, max } = LOGO_HEIGHT_LIMITS[device]
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null
  }
  return { desktop: pick('desktop'), mobile: pick('mobile') }
}

/** A custom icon colour: `#rrggbb`, lower case (never a theme reference). */
export const B20_HEX_COLOR = /^#[0-9a-f]{6}$/

