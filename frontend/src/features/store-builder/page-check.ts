import { contrastRatio } from '@/storefront/color'
import { documentContext } from '@/storefront/builder/registry'
import type { Breakpoint, BuilderContent, Column, DocumentContext, Element } from '@/storefront/builder/types'
import { BREAKPOINTS, safeUrl } from '@/storefront/builder/validate'
import { hasSeo, readSeo } from './inspector/seo-panel-model'
import { Collector, contentWidth, focus, isObj, issueSubject, label, list, megabytes, pictures, quotedTitle, str, visibleAnywhere, type Obj, type Place, type StyledNode } from './page-check-core'
import { ct, ctFor } from './builder-text'
import { translatedRecord } from './catalogue'
import { runSpeedCheck, type CheckFonts } from './page-check-speed'
import { runMotionCheck } from './page-check-motion'
import { runScrollCheck } from './page-check-scroll'
import { runGraphicsCheck } from './page-check-graphics'
import { runProductLayoutCheck } from './page-check-product'
import { runAppPageCheck, showsPageTitle } from './page-check-app'
import { checkBangla, checkContentElement } from './page-check-content'
import { resolveStyleValue } from './inspector/style-model'
import { isSafeTemplate, templateKeyOf, type StoreTemplateKey } from '@/storefront/builder/templates/types'
import { LISTING_PART_TEMPLATES } from '@/storefront/builder/templates/listing-parts'
import { conditionalElements, coreElementOf, elementIsConditional, elementsOfType, elementsOfTypeWithState, mainPartName, mainPartsOf, partsOf } from './store-page-core'

/*
 * B10 page check (spec §2), the pure part: what a shop owner should look at before publishing.
 * `runPageCheck` reads the draft as the canvas draws it (global sections expanded), the theme's
 * colours and what is known about the pictures (size, width), and lists issues — each with a
 * severity, a plain message, the node and field it is about and, where possible, a Fix it
 * descriptor. The editor's Check page panel (agent A) shows them and executes the fixes:
 *  - `focus`: select `node_id` (null = the page settings) and focus `field` on `tab` of the inspector;
 *  - `apply`: `store.apply((c) => applyPageCheckFix(c, fix))` (./page-check-fix.ts), one undo step;
 *  - `site-styles`: open the Site styles drawer.
 * `mergeCheckIssues` adds the server's checks (POST …/documents/{id}/check, ./page-check-api.ts).
 * B15: the "Speed" issues (group `speed`, ./page-check-speed.ts) come with them; their points
 * (`details.penalty`) make the speed score (`speedScore(issues)`).
 * Errors don't block publishing: the owner decides.
 */

export type PageCheckSeverity = 'error' | 'warning' | 'tip'
export type PageCheckTab = 'content' | 'style' | 'advanced'

/** What an `apply` fix changes (pure, see applyPageCheckFix). */
export type PageCheckAction =
  /** `style.<breakpoint>.color` of the node. */
  | { type: 'set-color'; breakpoint: Breakpoint; color: string }
  /** `style.<breakpoint>.typography.size` of the node. */
  | { type: 'set-text-size'; breakpoint: Breakpoint; size: string }
  /** visibility desktop, tablet and mobile all on. */
  | { type: 'show-on-all-devices' }
  /** A heading element's level. */
  | { type: 'set-heading-level'; level: 1 | 2 | 3 | 4 | 5 | 6 }
  /** B15: one step down among its siblings (a section below the next one). */
  | { type: 'move-down' }
  /** B18: the node's entrance animation removed (its loop and the rest of its motion stay). */
  | { type: 'remove-entrance' }
  /** B19: the node's scroll effect removed (`style.base.scroll`). */
  | { type: 'remove-scroll-effect' }
  /** B19: a horizontal gallery's pinning turned off (`props.pin` false). */
  | { type: 'turn-off-pin' }
  /** B20: an illustration's `play` set to `view` (plays once when seen). */
  | { type: 'set-play-view' }
  /** B24b: the node hidden with the eye (`hidden` true). */
  | { type: 'hide' }
  /** The eye open again on the node and on what holds it (its inner row, its section). */
  | { type: 'show' }
  /** B24b: the node deleted. */
  | { type: 'delete' }

export type PageCheckFix =
  /** Select `node_id` (null: the page settings, e.g. `seo.title`) and focus `field` (a form key; null: just select). */
  | { kind: 'focus'; label: string; node_id: string | null; tab: PageCheckTab; field: string | null }
  /** B14: add an element of `type` (a store page's missing main part) as the Add panel would. */
  | { kind: 'insert'; label: string; type: string; /** U1: the part of an application page (`type` app_part). */ part?: string }
  | { kind: 'apply'; label: string; node_id: string; action: PageCheckAction }
  | { kind: 'site-styles'; label: string }
  /** B24b: translate the page's texts without Bangla with AI, section by section (one undo step). */
  | { kind: 'translate-page'; label: string }

export type PageCheckIssue = {
  /** Stable within one check: `<code>:<node_id>:<field>`. */
  key: string
  code: string
  severity: PageCheckSeverity
  message: string
  node_id: string | null
  field: string | null
  source: 'client' | 'server'
  fix: PageCheckFix | null
  details?: Record<string, unknown>
  /** B15: `speed` for the Speed group (absent: the B10 checks and the server's). */
  group?: 'speed'
  /** B24b: more fixes, offered after `fix` ("Hide", "Delete"). */
  more?: PageCheckFix[]
  /** B24b: a warning the publish dialog names too (sample text, fake reviews, an ended countdown). */
  publish?: true
}

/** One issue of POST /storefront/builder/documents/{id}/check. */
export type ServerCheckIssue = { code: string; severity: PageCheckSeverity; node_id: string | null; message: string; details?: Record<string, unknown> }

/**
 * What is known about a picture: the canvas media (width, height, alt; B15: `url` and `srcset` —
 * the original and its WebP copies) and, from the media library, its size in bytes.
 */
export type CheckMedia = { width?: number; height?: number; size?: number; alt?: string | null; url?: string; srcset?: string }

export type PageCheckInput = {
  /** The draft with global sections drawn (editor `expanded.content`); plain content works too. */
  content: BuilderContent
  /** The document (its key decides the context and whether it has page SEO). */
  document: { kind?: string; key?: string }
  /** The draft theme: colour roles (`primary`, `text`, …; B3 roles may be null) and the content width (FW: or full width). */
  theme: { colors: Record<string, string | null | undefined>; container_width?: number; full_width?: boolean; /** B15: the fonts in use (speed check). */ fonts?: CheckFonts } | null
  media: Record<string, CheckMedia>
  /** B24b: the canvas data of data elements (a countdown's promotion end and state). */
  data?: Record<string, unknown>
  /** B24b: the time to check against (ms; default now). */
  now?: number
  /** B24b: the store has Bangla — `main` when it is the store's main language (absent: no Bangla). */
  bangla?: 'main' | 'extra'
  /** B24b: AI writing is available to this user (offers "Translate with AI"). */
  ai?: boolean
}

/* ----------------------------------------------------------------------------------------------
 * Limits
 * -------------------------------------------------------------------------------------------- */

export const CHECK_LIMITS = {
  /** WCAG AA. */
  contrast: 4.5,
  contrastLarge: 3,
  /** Smallest readable text on phones (px). */
  phoneText: 14,
  /** A picture wider than this, or bigger than `imageBytes`, in a slot narrower than `smallSlot` px. */
  imageWidth: 2400,
  imageBytes: 1024 * 1024,
  smallSlot: 1200,
} as const

const SEVERITY_ORDER: Record<PageCheckSeverity, number> = { error: 0, warning: 1, tip: 2 }
export const SEVERITY_LABELS: Record<PageCheckSeverity, string> = translatedRecord(['error', 'warning', 'tip'] as const, (severity) => `severity.${severity}`)

/* ----------------------------------------------------------------------------------------------
 * Small helpers
 * -------------------------------------------------------------------------------------------- */

/** ' on laptops' / ' on tablets' / ' on phones' (with the leading space) after "on its background"; nothing for computers. */
const deviceWords = (bp: Breakpoint) => (bp === 'base' ? '' : ct(`where.${bp}`))

/** Visible words of a bit of HTML. */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;|&#\d+;/gi, 'x')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A length in px (px, rem / em at 16 px, % of 16 px); null for anything else. */
export function lengthPx(value: unknown): number | null {
  const m = /^(-?\d+(?:\.\d+)?)(px|rem|em|%)$/.exec(str(value))
  if (!m) return null
  const n = Number(m[1])
  return m[2] === 'px' ? n : m[2] === '%' ? (n / 100) * 16 : n * 16
}

/* ----------------------------------------------------------------------------------------------
 * Colours
 * -------------------------------------------------------------------------------------------- */

type Rgba = { r: number; g: number; b: number; a: number }

function parseHex(color: string): Rgba | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color.trim())
  if (!m) return null
  let hex = m[1]!
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join('')
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16)
  return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? n(6) / 255 : 1 }
}

const toHex = ({ r, g, b }: { r: number; g: number; b: number }) => `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

/** `over` (possibly see-through) laid on the solid `under`; a solid hex. */
export function blend(over: string, under: string): string | null {
  const a = parseHex(over)
  const b = parseHex(under)
  if (!a || !b) return null
  return toHex({ r: a.r * a.a + b.r * (1 - a.a), g: a.g * a.a + b.g * (1 - a.a), b: a.b * a.a + b.b * (1 - a.a) })
}

const ROLE_FALLBACK: Record<string, string> = { button: 'primary', button_foreground: 'primary_foreground', button_hover: 'button', link: 'accent' }

/** A theme role's colour (B3 roles follow their source while unset); null when unknown. */
export function themeRole(colors: PageCheckInput['theme'], role: string): string | null {
  if (!colors) return null
  const value = colors.colors[role]
  if (typeof value === 'string' && value !== '') return value
  const fallback = ROLE_FALLBACK[role]
  return fallback ? themeRole(colors, fallback) : null
}

/** A document colour (`#hex` or `theme:<role>`) as a hex; null when unknown. */
function resolveColor(theme: PageCheckInput['theme'], value: unknown): string | null {
  const color = str(value)
  if (color.startsWith('theme:')) return themeRole(theme, color.slice(6))
  return parseHex(color) ? color : null
}

/** Colour roles in plain words. */
const ROLE_WORDS: Record<string, string> = translatedRecord(['text', 'heading', 'primary_foreground', 'accent_foreground', 'canvas', 'surface'] as const, (role) => `role.${role}`)

/* ----------------------------------------------------------------------------------------------
 * Checks per element
 * -------------------------------------------------------------------------------------------- */

/** Types whose `alt` falls back to the media library's description (the storefront draws it so). */
const ALT_FALLS_BACK = new Set(['image', 'logo_carousel'])

/** The links and labels of an element: `{field, url, text}` (url null: not a link; text null: no text of its own). */
type LinkRef = { field: string; textField: string | null; url: string | null; text: string | null; what: string }

/** A link's kind in running text ("button", "link", "icon link"). */
const whatWord = (what: string) => ct(what === 'button' ? 'what.button' : what === 'icon link' ? 'what.iconLink' : 'what.link')

function links(element: StyledNode): LinkRef[] {
  const p = isObj(element.props) ? element.props : {}
  const out: LinkRef[] = []
  const linkOf = (value: unknown) => (isObj(value) ? str(value.url) : null)
  switch (element.type) {
    case 'button':
      if (p.action !== 'dismiss') out.push({ field: 'link', textField: 'label', url: linkOf(p.link) ?? '', text: str(p.label), what: 'button' })
      else out.push({ field: 'link', textField: 'label', url: null, text: str(p.label), what: 'button' })
      break
    case 'heading':
    case 'image':
    case 'icon_box':
    case 'discount':
      if (isObj(p.link)) out.push({ field: 'link', textField: null, url: linkOf(p.link), text: null, what: 'link' })
      break
    case 'icon':
      if (isObj(p.link)) out.push({ field: 'link', textField: 'label', url: linkOf(p.link), text: str(p.label), what: 'icon link' })
      break
    case 'cta':
      for (const key of ['primary', 'secondary'] as const) {
        const button = p[key]
        if (isObj(button)) out.push({ field: `${key}.link`, textField: `${key}.label`, url: linkOf(button.link) ?? '', text: str(button.label), what: 'button' })
      }
      break
    case 'flash_sale_bar':
      if (isObj(p.button)) out.push({ field: 'button.url', textField: 'button.label', url: str(p.button.url), text: str(p.button.label), what: 'button' })
      break
    case 'pricing_table':
      for (const plan of list(p.plans)) {
        const id = str(plan.id)
        if (isObj(plan.button)) out.push({ field: `plans.${id}.button.url`, textField: `plans.${id}.button.label`, url: str(plan.button.url), text: str(plan.button.label), what: 'button' })
      }
      break
    case 'icon_list':
    case 'image_carousel':
    case 'logo_carousel':
    case 'photo_grid': {
      const key = element.type === 'icon_list' ? 'items' : element.type === 'logo_carousel' ? 'logos' : 'images'
      for (const item of list(p[key])) if (isObj(item.link)) out.push({ field: `${key}.${str(item.id)}.link`, textField: null, url: linkOf(item.link), text: null, what: 'link' })
      if (element.type === 'photo_grid' && isObj(p.profile)) out.push({ field: 'profile.url', textField: 'profile.label', url: str(p.profile.url), text: str(p.profile.label), what: 'link' })
      break
    }
  }
  return out
}

/** HTML fields of an element: `{field, html}`. */
function htmlFields(element: StyledNode): { field: string; html: string }[] {
  const p = isObj(element.props) ? element.props : {}
  if (element.type === 'text') return [{ field: 'html', html: str(p.html) }]
  if (element.type === 'accordion' || element.type === 'tabs') return list(p.items).map((item) => ({ field: `items.${str(item.id)}.html`, html: str(item.html) }))
  return []
}

/** A link inside rich text may also be an e-mail, a phone number or a jump to a part of the page. */
function safeTextLink(href: string): boolean {
  return safeUrl(href) !== null || /^(mailto:[^\s]+|tel:\+?[0-9 ()-]{3,}|#[A-Za-z][\w-]*)$/i.test(href)
}

/** Text-bearing element types checked for contrast. */
const TEXT_TYPES = new Set([
  'heading', 'text', 'button', 'icon_box', 'icon_list', 'quote', 'cta', 'counter', 'steps', 'marquee', 'trust_badges', 'copyright', 'countdown', 'accordion', 'tabs', 'store_hours', 'progress_bars', 'newsletter_form', 'contact_block',
])

const HEADING_SIZES: Record<number, number> = { 1: 48, 2: 36, 3: 24, 4: 20, 5: 18, 6: 16 }

/** Whether WCAG calls the text large (≥ 24 px, or ≥ 18.66 px bold) at a breakpoint. */
function isLarge(element: StyledNode, bp: Breakpoint): boolean {
  const size = lengthPx(resolveStyleValue(element.style ?? {}, bp, ['typography', 'size']).value)
  const weight = resolveStyleValue<number>(element.style ?? {}, bp, ['typography', 'weight']).value
  const level = isObj(element.props) && typeof element.props.level === 'number' ? element.props.level : 2
  const heading = element.type === 'heading'
  const px = size ?? (heading ? (HEADING_SIZES[level] ?? 24) : 16)
  const bold = weight !== undefined ? weight >= 700 : heading
  return px >= 24 || (bold && px >= 18.66)
}

type Paint = { color: string | null; chosen: boolean }

/** The background under a node at a breakpoint: the first colour set on it or around it, else the page background. */
function backgroundAt(chain: StyledNode[], bp: Breakpoint, theme: PageCheckInput['theme']): Paint | null {
  const layers: string[] = []
  let chosen = false
  for (const node of chain) {
    const background = resolveStyleValue<Obj>(node.style ?? {}, bp, ['background']).value
    if (!isObj(background) || background.type === 'none' || background.type === undefined) continue
    chosen = true
    // A picture or video behind the text: the contrast can't be measured.
    if (background.type === 'image' || isObj(background.video)) return null
    if (background.type === 'gradient') {
      // Measured against its darkest-to-lightest ends by the caller: take the first stop as a stand-in.
      const stops = isObj(background.gradient) ? list(background.gradient.stops) : []
      const colors = stops.map((s) => resolveColor(theme, s.color)).filter((c): c is string => c !== null)
      if (colors.length === 0) return null
      layers.push(colors[0]!)
      // Gradients are mostly opaque; stop here.
      if ((parseHex(colors[0]!)?.a ?? 1) === 1) break
      continue
    }
    const color = resolveColor(theme, background.color)
    if (!color) return null
    layers.push(color)
    if ((parseHex(color)?.a ?? 1) === 1) break
  }
  let base = layers.length > 0 && (parseHex(layers[layers.length - 1]!)?.a ?? 1) === 1 ? layers.pop()! : themeRole(theme, 'canvas')
  if (!base) return null
  for (const layer of layers.reverse()) base = blend(layer, base) ?? base
  return { color: base, chosen }
}

/** The text colour of a node at a breakpoint: set on it or around it, else the theme's default for it. */
function textColorAt(element: StyledNode, chain: StyledNode[], bp: Breakpoint, theme: PageCheckInput['theme'], fallbackRole: string): Paint | null {
  for (const node of [element, ...chain]) {
    const value = resolveStyleValue(node.style ?? {}, bp, ['color']).value
    if (value !== undefined) return { color: resolveColor(theme, value), chosen: true }
  }
  return { color: themeRole(theme, fallbackRole), chosen: false }
}

const BUTTON_PAINT: Record<string, { fg: string; bg: string | null }> = {
  primary: { fg: 'primary_foreground', bg: 'primary' },
  accent: { fg: 'accent_foreground', bg: 'accent' },
  outline: { fg: 'heading', bg: null },
  link: { fg: 'link', bg: null },
}

function checkContrast(element: StyledNode, place: Place, theme: PageCheckInput['theme'], out: Collector): void {
  if (!theme || !TEXT_TYPES.has(element.type)) return
  const p = isObj(element.props) ? element.props : {}
  const button = element.type === 'button' ? (BUTTON_PAINT[str(p.variant)] ?? BUTTON_PAINT.primary!) : null
  for (const bp of BREAKPOINTS) {
    let bg: Paint | null
    let fg: Paint | null
    if (button?.bg) {
      // A filled button: its own colours unless the style sets others.
      const own = backgroundAt([element], bp, theme)
      bg = own?.chosen ? own : { color: themeRole(theme, button.bg), chosen: false }
      fg = textColorAt(element, [], bp, theme, button.fg)
    } else {
      bg = backgroundAt([element, ...place.chain], bp, theme)
      fg = textColorAt(element, place.chain, bp, theme, button?.fg ?? (element.type === 'heading' ? 'heading' : 'text'))
    }
    if (!bg?.color || !fg?.color) continue
    // Only what this page chose: the theme's own pairs are checked on the Theme page.
    if (!bg.chosen && !fg.chosen) continue
    const ratio = contrastRatio(blend(fg.color, bg.color) ?? fg.color, bg.color)
    if (ratio === null) continue
    const min = isLarge(element, bp) ? CHECK_LIMITS.contrastLarge : CHECK_LIMITS.contrast
    if (ratio >= min) continue
    const background = bg.color
    const roles = element.type === 'heading' ? ['heading', 'text', 'primary_foreground', 'accent_foreground'] : ['text', 'heading', 'primary_foreground', 'accent_foreground']
    const better = roles.find((role) => {
      const candidate = themeRole(theme, role)
      const r = candidate ? contrastRatio(candidate, background) : null
      return r !== null && r >= min
    })
    out.add(
      {
        code: 'low_contrast',
        severity: 'warning',
        message: ct('issue.lowContrast', { name: label(element.type), where: deviceWords(bp), ratio: ratio.toFixed(1), min: String(min) }),
        node_id: element.id,
        field: 'color',
        fix: better
          ? { kind: 'apply', label: ct('fix.useThemeColour', { role: ROLE_WORDS[better] ?? better }), node_id: element.id, action: { type: 'set-color', breakpoint: bp, color: `theme:${better}` } }
          : focus(ct('fix.changeTextColour'), element.id, 'color', 'style'),
        details: { ratio: Number(ratio.toFixed(2)), required: min, breakpoint: bp, foreground: fg.color, background },
      },
      place,
    )
    return
  }
}

function checkPhoneText(element: StyledNode, place: Place, out: Collector): void {
  const resolved = resolveStyleValue(element.style ?? {}, 'mobile', ['typography', 'size'])
  const px = lengthPx(resolved.value)
  if (px === null || px >= CHECK_LIMITS.phoneText) return
  out.add(
    {
      code: 'small_phone_text',
      severity: 'warning',
      message: ct('issue.smallPhoneText', { name: label(element.type), size: String(Math.round(px * 10) / 10), min: String(CHECK_LIMITS.phoneText) }),
      node_id: element.id,
      field: 'typography.size',
      fix: { kind: 'apply', label: ct('fix.phoneSize', { size: String(CHECK_LIMITS.phoneText) }), node_id: element.id, action: { type: 'set-text-size', breakpoint: 'mobile', size: `${CHECK_LIMITS.phoneText}px` } },
      details: { size: px },
    },
    place,
  )
}

function checkPictures(element: StyledNode, place: Place, input: PageCheckInput, out: Collector): void {
  const container = contentWidth(input.theme)
  const slot = (place.wide ? 1920 : container) * place.fraction
  for (const picture of pictures(element, slot)) {
    const media = input.media[picture.media_id]
    const libraryAlt = ALT_FALLS_BACK.has(element.type) ? (media?.alt ?? '') : ''
    if (picture.altField && (picture.alt ?? '').trim() === '' && libraryAlt.trim() === '') {
      out.add(
        {
          code: 'missing_alt',
          severity: picture.linked ? 'error' : 'warning',
          message: ct(picture.linked ? 'issue.missingAltLinked' : 'issue.missingAlt', { name: label(element.type) }),
          node_id: element.id,
          field: picture.altField,
          fix: focus(ct('fix.addDescription'), element.id, picture.altField),
        },
        place,
      )
    }
    if (!media) continue
    const wide = (media.width ?? 0) > CHECK_LIMITS.imageWidth
    const heavy = (media.size ?? 0) > CHECK_LIMITS.imageBytes
    if ((wide || heavy) && picture.slot < CHECK_LIMITS.smallSlot) {
      const parts = [wide ? ct('issue.pxWide', { width: String(media.width) }) : null, heavy && media.size ? megabytes(media.size) : null].filter((part): part is string => part !== null)
      const facts = parts.length === 2 ? ct('issue.factsJoin', { first: parts[0]!, second: parts[1]! }) : (parts[0] ?? '')
      out.add(
        {
          code: 'image_too_big',
          severity: 'tip',
          message: ct('issue.imageTooBig', { name: label(element.type), facts, slot: String(Math.round(picture.slot)), width: String(CHECK_LIMITS.imageWidth) }),
          node_id: element.id,
          field: picture.field,
          fix: focus(ct('fix.smallerPicture'), element.id, picture.field),
          details: { media_id: picture.media_id, width: media.width ?? null, size: media.size ?? null, slot: Math.round(picture.slot) },
        },
        place,
      )
    }
  }
}

function checkLinks(element: StyledNode, place: Place, out: Collector, app: boolean): void {
  for (const link of links(element)) {
    if (link.textField && link.text !== null && link.text.trim() === '') {
      out.add(
        {
          code: link.what === 'button' ? 'button_no_text' : 'link_no_text',
          severity: link.what === 'button' ? 'error' : 'warning',
          message: ctFor(app, link.what === 'button' ? 'issue.buttonNoText' : 'issue.linkNoText', { name: label(element.type) }),
          node_id: element.id,
          field: link.textField,
          fix: focus(ct(link.what === 'button' ? 'fix.addButtonText' : 'fix.addLabel'), element.id, link.textField),
        },
        place,
      )
    }
    if (link.url === null) continue
    if (link.url.trim() === '' || safeUrl(link.url) === null) {
      const empty = link.url.trim() === ''
      out.add(
        {
          code: empty ? 'link_empty' : 'link_invalid',
          severity: 'error',
          message: ctFor(app, empty ? 'issue.linkEmpty' : 'issue.linkInvalid', { what: whatWord(link.what), name: label(element.type), url: link.url }),
          node_id: element.id,
          field: link.field,
          fix: focus(ct('fix.chooseWhere'), element.id, link.field),
        },
        place,
      )
    }
  }
  for (const { field, html } of htmlFields(element)) {
    for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(match[1] ?? '')
      const url = (href?.[1] ?? href?.[2] ?? '').trim()
      if (!safeTextLink(url)) {
        out.add(
          {
            code: url === '' ? 'text_link_empty' : 'text_link_invalid',
            severity: 'warning',
            message: ct(url === '' ? 'issue.textLinkEmpty' : 'issue.textLinkInvalid', { name: label(element.type), url }),
            node_id: element.id,
            field,
            fix: focus(ct('fix.fixLink'), element.id, field),
          },
          place,
        )
      } else if (plainText(match[2] ?? '') === '') {
        out.add(
          { code: 'text_link_no_text', severity: 'warning', message: ct('issue.textLinkNoText', { name: label(element.type) }), node_id: element.id, field, fix: focus(ct('fix.fixLink'), element.id, field) },
          place,
        )
      }
    }
  }
}

/* ----------------------------------------------------------------------------------------------
 * Headings
 * -------------------------------------------------------------------------------------------- */

type Device = 'desktop' | 'tablet' | 'mobile'
const DEVICES: readonly Device[] = ['desktop', 'tablet', 'mobile']

/** `devices`: where shoppers see it (B23a: its own and its section's, column's and rows' visibility). */
type HeadingRef = { level: number; node: StyledNode; place: Place; field: string; element: boolean; devices: Device[] }

type Visible = { visibility?: Partial<Record<string, boolean>> }

const shownOn = (node: StyledNode, place: Place): Device[] => DEVICES.filter((d) => [node, ...place.chain].every((n) => (n as Visible).visibility?.[d] !== false))

function headingsOf(element: StyledNode, place: Place): HeadingRef[] {
  const p = isObj(element.props) ? element.props : {}
  const devices = shownOn(element, place)
  if (element.type === 'heading') {
    const level = typeof p.level === 'number' && p.level >= 1 && p.level <= 6 ? p.level : 2
    return [{ level, node: element, place, field: 'level', element: true, devices }]
  }
  // B23a: the product's name is the product page's main heading (h1 unless set to h2).
  if (element.type === 'product_title') {
    return [{ level: p.tag === 'h2' ? 2 : 1, node: element, place, field: 'tag', element: false, devices }]
  }
  if (element.type === 'text') {
    return [...str(p.html).matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].filter((m) => plainText(m[2] ?? '') !== '').map((m) => ({ level: Number(m[1]), node: element, place, field: 'html', element: false, devices }))
  }
  return []
}

/** "phones", "tablets and phones" — the devices in running text. */
const deviceNames = (devices: readonly Device[]) => devices.map((d) => ct(`device.${d}`)).reduce((first, second) => ct('device.join', { first, second }))

const levelFix = (h: HeadingRef, level: 1 | 2 | 3 | 4 | 5 | 6, label: string): PageCheckFix =>
  h.element ? { kind: 'apply', label, node_id: h.node.id, action: { type: 'set-heading-level', level } } : focus(ct('fix.editHeading'), h.node.id, h.field)

function checkHeadings(headings: HeadingRef[], context: DocumentContext, out: Collector): void {
  // B23a: the product page layout is the product page, its name the main heading.
  const page = context === 'page' || context === 'cms' || context === 'product'
  if (page) checkMainHeading(headings, context, out)
  else {
    for (const h of headings.filter((h) => h.level === 1)) {
      out.add({ code: 'extra_h1', severity: 'warning', message: ct(context === 'app' ? 'issue.extraH1App' : 'issue.extraH1Part'), node_id: h.node.id, field: h.field, fix: levelFix(h, 2, ct('fix.makeLevel', { level: '2' })) }, h.place)
    }
  }
  let previous = 1
  for (const h of headings) {
    if (h.level > previous + 1) {
      const level = (previous + 1) as 2 | 3 | 4 | 5 | 6
      out.add(
        {
          code: 'heading_skipped',
          severity: 'warning',
          message: ct('issue.headingSkipped', { level: String(h.level), previous: String(previous) }),
          node_id: h.node.id,
          field: h.field,
          fix: levelFix(h, level, ct('fix.makeLevel', { level: String(level) })),
          details: { level: h.level, previous },
        },
        h.place,
      )
    }
    previous = h.level
  }
}

/**
 * One main heading (level 1) per device (B23a): a heading hidden on phones is no main heading
 * there, and a heading for computers plus another for phones is not two.
 */
function checkMainHeading(headings: HeadingRef[], context: DocumentContext, out: Collector): void {
  if (headings.length === 0) return
  const ones = headings.filter((h) => h.level === 1)
  if (ones.length === 0) {
    // A product page without its name: the product check says so (product_title_missing).
    if (context === 'product' && !headings.some((h) => h.node.type === 'product_title')) return
    const first = headings[0]!
    out.add(
      { code: 'no_h1', severity: 'warning', message: ct('issue.noH1'), node_id: first.node.id, field: first.field, fix: levelFix(first, 1, ct('fix.makeMain')) },
      first.place,
    )
  } else {
    const lacking = DEVICES.filter((d) => !ones.some((h) => h.devices.includes(d)))
    if (lacking.length > 0) {
      // The first main heading, shown again where it is hidden (when its own setting hides it).
      const first = ones[0]!
      const own = lacking.every((d) => (first.node as Visible).visibility?.[d] === false && first.place.chain.every((n) => (n as Visible).visibility?.[d] !== false))
      out.add(
        {
          code: 'no_h1',
          severity: 'warning',
          message: ct('issue.noH1On', { devices: deviceNames(lacking) }),
          node_id: first.node.id,
          field: null,
          fix: own ? { kind: 'apply', label: ct('fix.showAll'), node_id: first.node.id, action: { type: 'show-on-all-devices' } } : focus(ct('fix.selectIt'), first.node.id, null),
          details: { devices: lacking },
        },
        first.place,
      )
    }
  }
  for (const h of ones) {
    const extraOn = h.devices.filter((d) => ones.find((o) => o.devices.includes(d)) !== h)
    if (extraOn.length === 0) continue
    const everywhere = extraOn.length === h.devices.length
    out.add(
      {
        code: 'extra_h1',
        severity: 'warning',
        message: everywhere ? ct('issue.extraH1') : ct('issue.extraH1On', { devices: deviceNames(extraOn) }),
        node_id: h.node.id,
        field: h.field,
        fix: levelFix(h, 2, ct('fix.makeLevel', { level: '2' })),
        ...(everywhere ? {} : { details: { devices: extraOn } }),
      },
      h.place,
    )
  }
}

/* ----------------------------------------------------------------------------------------------
 * The check
 * -------------------------------------------------------------------------------------------- */

function checkHiddenEverywhere(node: StyledNode & { visibility?: Partial<Record<string, boolean>> }, place: Place | null, out: Collector): void {
  if (visibleAnywhere(node)) return
  out.add(
    {
      code: 'hidden_everywhere',
      severity: 'warning',
      message: ct('issue.hiddenEverywhere', { name: label(node.type) }),
      node_id: node.id,
      field: 'visibility',
      fix: { kind: 'apply', label: ct('fix.showAll'), node_id: node.id, action: { type: 'show-on-all-devices' } },
    },
    place,
  )
}

function checkEmptyText(element: StyledNode, place: Place, out: Collector): void {
  const p = isObj(element.props) ? element.props : {}
  if (element.type === 'heading' && str(p.text).trim() === '') {
    out.add({ code: 'heading_empty', severity: 'warning', message: ct('issue.headingEmpty'), node_id: element.id, field: 'text', fix: focus(ct('fix.writeHeading'), element.id, 'text') }, place)
  }
  if (element.type === 'text' && plainText(str(p.html)) === '' && !/<img\b/i.test(str(p.html))) {
    out.add({ code: 'text_empty', severity: 'tip', message: ct('issue.textEmpty'), node_id: element.id, field: 'html', fix: focus(ct('fix.writeText'), element.id, 'html') }, place)
  }
}

/** Runs every client check over the draft (see the file comment); issues in page order, page-wide ones first. */
export function runPageCheck(input: PageCheckInput): PageCheckIssue[] {
  const out = new Collector()
  const key = input.document.key ?? ''
  const context = input.document.kind === 'popup' ? 'popup' : documentContext(key)
  const headings: HeadingRef[] = []

  // Page SEO (home, landing and CMS pages).
  if (hasSeo(input.document)) {
    const seo = readSeo(input.content)
    if (seo.description.trim() === '') {
      out.add(
        {
          code: 'seo_description_missing',
          severity: 'warning',
          message: ct('issue.seoDescription'),
          node_id: null,
          field: 'seo.description',
          fix: focus(ct('fix.addDescription'), null, 'seo.description'),
        },
        null,
      )
    }
    if (seo.title.trim() === '') {
      out.add(
        { code: 'seo_title_missing', severity: 'tip', message: ct('issue.seoTitle'), node_id: null, field: 'seo.title', fix: focus(ct('fix.addTitle'), null, 'seo.title') },
        null,
      )
    }
  }

  const visitElements = (column: Column, place: Place) => {
    for (const element of column.elements as unknown as (StyledNode & { hidden?: boolean; visibility?: Partial<Record<string, boolean>>; columns?: Column[] })[]) {
      if (element.hidden === true) continue
      checkHiddenEverywhere(element, place, out)
      if (!visibleAnywhere(element)) continue
      if (element.type === 'inner_row') {
        const inner = element.columns ?? []
        for (const child of inner) {
          const width = typeof child.width?.base === 'number' ? child.width.base / 100 : 1
          visitElements(child as Column, { ...place, chain: [child as unknown as StyledNode, element, ...place.chain], fraction: place.fraction * width })
        }
        continue
      }
      checkEmptyText(element, place, out)
      checkContentElement(element, place, input, out)
      headings.push(...headingsOf(element, place))
      checkPictures(element, place, input, out)
      checkLinks(element, place, out, context === 'app')
      checkContrast(element, place, input.theme, out)
      checkPhoneText(element, place, out)
    }
  }

  for (const raw of input.content.sections as unknown as Obj[]) {
    const id = str(raw.id)
    const global = isObj(raw.global) ? raw.global : null
    if (raw.type === 'global_section') {
      if (raw.state === 'unavailable' && raw.hidden !== true) {
        out.add(
          {
            code: 'global_unavailable',
            severity: 'error',
            message: ct('issue.globalUnavailable', { title: quotedTitle(global ? str(global.title) : null) }),
            node_id: id,
            field: null,
            fix: focus(ct('fix.selectIt'), id, null),
          },
          null,
        )
      }
      continue
    }
    if (raw.type !== 'section' || raw.hidden === true) continue
    const section = raw as unknown as StyledNode & { visibility?: Partial<Record<string, boolean>>; columns: Column[] }
    const owner = global ? id : null
    const sectionPlace: Place = { chain: [section], fraction: 1, wide: isObj(section.props) && section.props.layout !== 'boxed', owner, ownerTitle: global ? str(global.title) || null : null }
    // A global section's own settings are changed in the global; report on the reference without the ownership note for the section itself.
    checkHiddenEverywhere(section, owner ? null : sectionPlace, out)
    if (!visibleAnywhere(section)) continue
    const columns = Array.isArray(section.columns) ? section.columns : []
    const empty = columns.every((column) => (column.elements ?? []).length === 0)
    if (empty) {
      out.add({ code: 'empty_section', severity: 'warning', message: ct('issue.emptySection'), node_id: id, field: null, fix: focus(ct('fix.selectSection'), id, null) }, owner ? null : sectionPlace)
    }
    for (const column of columns) {
      const width = typeof column.width?.base === 'number' ? column.width.base / 100 : 1
      visitElements(column, { ...sectionPlace, chain: [column as unknown as StyledNode, section], fraction: width })
    }
  }

  // U1: an admin page's own title is its main heading; a design without it may have one of its own.
  if (context !== 'app' || showsPageTitle(input)) checkHeadings(headings, context, out)
  checkStorePage(input, out)
  checkBangla(input, out)
  return sortIssues([...out.issues, ...runProductLayoutCheck(input), ...runAppPageCheck(input), ...(context === 'app' ? [] : runSpeedCheck(input).issues), ...runMotionCheck(input), ...runScrollCheck(input), ...runGraphicsCheck(input)], nodeOrder(input.content))
}

/**
 * B14: a store page design holds its main part exactly once (the server refuses to publish it
 * without, and to save it twice). Codes as the server's check, so its issues merge with these.
 */
function checkStorePage(input: PageCheckInput, out: Collector): void {
  if ((input.document.kind ?? 'page') !== 'page') return
  const template = templateKeyOf(input.document.key ?? '')
  if (!template) return
  for (const type of mainPartsOf(input.content, template)) checkMainPart(input, out, template, type)
  const parts = partsOf(input.content, template)
  if (parts.length > 0) checkParts(input, out, template, parts)
}

/** One main part: there exactly once, shown — on the cart and checkout to everyone. */
function checkMainPart(input: PageCheckInput, out: Collector, template: StoreTemplateKey, type: string): void {
  const name = mainPartName(type)
  const found = elementsOfTypeWithState(input.content, type)
  const ids = found.map((e) => e.id)
  if (ids.length === 1 && found[0]!.hidden) {
    // Hidden with the eye: shoppers would get a page without it (the server counts it as missing).
    const id = ids[0]!
    out.add(
      {
        code: 'TEMPLATE_CORE_MISSING',
        severity: 'error',
        message: ct('issue.coreHidden', { name }),
        node_id: id,
        field: null,
        fix: { kind: 'apply', label: ct('fix.showIt'), node_id: id, action: { type: 'show' } },
        more: [focus(ct('fix.selectIt'), id, null)],
        details: { element: type, hidden: true },
      },
      null,
    )
    return
  }
  if (ids.length === 0) {
    out.add(
      {
        code: 'TEMPLATE_CORE_MISSING',
        severity: 'error',
        message: ct('issue.coreMissing', { name }),
        node_id: null,
        field: null,
        fix: { kind: 'insert', label: ct('fix.addIt'), type },
        details: { element: type },
      },
      null,
    )
    return
  }
  // B23c: the cart and checkout show their main part to every shopper, always, on every device.
  if (isSafeTemplate(template) && elementIsConditional(input.content, type)) addPartIssue(out, 'TEMPLATE_CORE_CONDITIONAL', ct('issue.coreConditional', { name }), ids[0]!, type)
  for (const id of ids.slice(1)) addPartIssue(out, 'TEMPLATE_CORE_DUPLICATE', ct('issue.coreDuplicate', { name }), id, type)
}

function addPartIssue(out: Collector, code: string, message: string, id: string, element: string): void {
  out.add({ code, severity: 'error', message, node_id: id, field: null, fix: focus(ct('fix.selectIt'), id, null), details: { element } }, null)
}

/** CB1, OP1, CP1, LP1, PP1: a checkout, order, cart, listing, blog post or “page not found” page made of parts — not the whole as well, no part twice, and nothing shoppers must fill in shown only to some. */
function checkParts(input: PageCheckInput, out: Collector, template: StoreTemplateKey, parts: readonly string[]): void {
  const whole = coreElementOf(template)
  const [mixed, message] = template === 'checkout' ? (['CHECKOUT_PARTS_MIXED', 'issue.checkoutMixed'] as const) : template === 'cart' ? (['CART_PARTS_MIXED', 'issue.cartMixed'] as const) : (LISTING_PART_TEMPLATES as readonly string[]).includes(template) ? (['LISTING_PARTS_MIXED', 'issue.listingMixed'] as const) : template === 'blog_post' ? (['POST_PARTS_MIXED', 'issue.postMixed'] as const) : template === 'not_found' ? (['NOT_FOUND_PARTS_MIXED', 'issue.notFoundMixed'] as const) : (['ORDER_PARTS_MIXED', 'issue.orderMixed'] as const)
  for (const id of elementsOfType(input.content, whole)) addPartIssue(out, mixed, ct(message), id, whole)
  const required = mainPartsOf(input.content, template)
  for (const type of parts) {
    if (type === 'checkout_field' || required.includes(type)) continue
    for (const id of elementsOfType(input.content, type).slice(1)) addPartIssue(out, 'TEMPLATE_CORE_DUPLICATE', ct('issue.coreDuplicate', { name: mainPartName(type) }), id, type)
  }
  const mustAnswer = (element: Element) => element.type === 'checkout_extra' || (element.type === 'checkout_field' && element.props.required)
  for (const id of conditionalElements(input.content, mustAnswer)) {
    const type = parts.includes('checkout_field') && elementsOfType(input.content, 'checkout_field').includes(id) ? 'checkout_field' : 'checkout_extra'
    addPartIssue(out, 'TEMPLATE_CORE_CONDITIONAL', ct('issue.coreConditional', { name: mainPartName(type) }), id, type)
  }
}

/* ----------------------------------------------------------------------------------------------
 * Order, merge, counts
 * -------------------------------------------------------------------------------------------- */

/** Every node id of the content in page order (sections, columns, elements, inner rows). */
export function nodeOrder(content: BuilderContent): Map<string, number> {
  const order = new Map<string, number>()
  const add = (id: unknown) => {
    if (typeof id === 'string' && !order.has(id)) order.set(id, order.size)
  }
  const columns = (list: unknown) => {
    if (!Array.isArray(list)) return
    for (const column of list as Obj[]) {
      add(column.id)
      for (const element of (Array.isArray(column.elements) ? column.elements : []) as Obj[]) {
        add(element.id)
        columns(element.columns)
      }
    }
  }
  for (const section of content.sections as unknown as Obj[]) {
    add(section.id)
    columns(section.columns)
  }
  return order
}

/** By severity, then page-wide issues, then page order (unknown nodes last); stable. */
export function sortIssues(issues: PageCheckIssue[], order: Map<string, number>): PageCheckIssue[] {
  const position = (issue: PageCheckIssue) => (issue.node_id === null ? -1 : (order.get(issue.node_id) ?? Number.MAX_SAFE_INTEGER))
  return issues
    .map((issue, index) => ({ issue, index }))
    .sort((a, b) => SEVERITY_ORDER[a.issue.severity] - SEVERITY_ORDER[b.issue.severity] || position(a.issue) - position(b.issue) || a.index - b.index)
    .map(({ issue }) => issue)
}

const SEVERITIES = new Set<PageCheckSeverity>(['error', 'warning', 'tip'])

/**
 * A server `details.field` (node-relative: `props.link.url`, `props.images.2.alt`; page-wide:
 * `seo.image.media_id`) as the inspector's form key (`link`, `images.2.alt`, `seo.image`).
 */
export function serverFieldKey(field: string | null): string | null {
  if (!field) return null
  if (field.startsWith('seo.')) return field.split('.').slice(0, 2).join('.')
  const prop = field.startsWith('props.') ? field.slice(6) : field
  if (prop === '') return null
  // B18: the Text effect form is one field.
  if (prop === 'text_effect' || prop.startsWith('text_effect.')) return 'text_effect'
  return prop.replace(/(^|\.)link\.url$/, '$1link').replace(/(^|\.)image\.media_id$/, '$1image')
}

/** A server issue as a check issue: Fix it selects its node and focuses the field (page-wide SEO issues: the SEO field). */
export function fromServerIssue(issue: ServerCheckIssue): PageCheckIssue {
  const severity: PageCheckSeverity = SEVERITIES.has(issue.severity) ? issue.severity : 'warning'
  const details = isObj(issue.details) ? issue.details : {}
  const raw = typeof details.field === 'string' ? details.field : typeof details.path === 'string' && issue.node_id === null ? details.path : null
  const field = serverFieldKey(raw)
  const fix: PageCheckFix | null = issue.node_id && details.fix === 'remove_entrance'
    ? // B18 MOTION_LCP: the entrance can be removed right away.
      { kind: 'apply', label: ct('fix.removeAnimation'), node_id: issue.node_id, action: { type: 'remove-entrance' } }
    : issue.node_id && details.fix === 'remove_scroll_effect'
    ? // B19 SCROLL_EFFECT_TOP.
      { kind: 'apply', label: ct('fix.removeScroll'), node_id: issue.node_id, action: { type: 'remove-scroll-effect' } }
    : issue.node_id && details.fix === 'turn_off_pin'
    ? // B19 HORIZONTAL_GALLERY_LONG.
      { kind: 'apply', label: ct('fix.turnOffPin'), node_id: issue.node_id, action: { type: 'turn-off-pin' } }
    : issue.node_id && details.fix === 'set_play_view'
    ? // B20 ILLUSTRATION_TOP.
      { kind: 'apply', label: ct('fix.playOnce'), node_id: issue.node_id, action: { type: 'set-play-view' } }
    : issue.node_id
    ? focus(ct(field ? 'fix.fixIt' : 'fix.selectIt'), issue.node_id, field)
    : field?.startsWith('seo.')
      ? focus(ct('fix.fixIt'), null, field)
      : null
  return {
    key: `server:${issue.code}:${issueSubject(issue)}:${field ?? ''}`,
    code: issue.code,
    severity,
    message: issue.message,
    node_id: issue.node_id,
    field,
    source: 'server',
    fix,
    details,
  }
}

/**
 * The client issues plus the server's (same code on the same node once), sorted. `content` gives
 * the page order of the server's nodes (else they follow the client issues of their severity).
 */
export function mergeCheckIssues(client: PageCheckIssue[], server: ServerCheckIssue[], content?: BuilderContent): PageCheckIssue[] {
  const seen = new Set(client.map((issue) => `${issue.code}:${issueSubject(issue)}`))
  const extra = server.filter((issue) => !seen.has(`${issue.code}:${issueSubject(issue)}`)).map(fromServerIssue)
  const unique = [...new Map([...client, ...extra].map((issue) => [issue.key, issue])).values()]
  return sortIssues(unique, content ? nodeOrder(content) : new Map())
}

export type CheckCounts = { errors: number; warnings: number; tips: number; total: number }

export function checkCounts(issues: readonly PageCheckIssue[]): CheckCounts {
  const errors = issues.filter((i) => i.severity === 'error').length
  const warnings = issues.filter((i) => i.severity === 'warning').length
  const tips = issues.filter((i) => i.severity === 'tip').length
  return { errors, warnings, tips, total: issues.length }
}

/** "2 errors, 1 warning" (tips left out; "No problems found" when there are none). */
export function countsText(counts: CheckCounts): string {
  const parts: string[] = []
  if (counts.errors) parts.push(ct('counts.errors', { count: String(counts.errors) }))
  if (counts.warnings) parts.push(ct('counts.warnings', { count: String(counts.warnings) }))
  if (parts.length === 0) return counts.tips ? ct('counts.noneWithTips', { tips: ct('counts.tips', { count: String(counts.tips) }) }) : ct('counts.none')
  return parts.length === 2 ? ct('counts.join', { first: parts[0]!, second: parts[1]! }) : parts[0]!
}

export function groupBySeverity(issues: readonly PageCheckIssue[]): { severity: PageCheckSeverity; label: string; issues: PageCheckIssue[] }[] {
  return (['error', 'warning', 'tip'] as const).map((severity) => ({ severity, label: SEVERITY_LABELS[severity], issues: issues.filter((i) => i.severity === severity) })).filter((g) => g.issues.length > 0)
}
