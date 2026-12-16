import { useStorefront } from './api'
import { legibleOn } from './color'
import { darkThemeColors } from './dark-palette'
import { resolveTypeScale, typeScaleVars } from './type-scale'
import { banglaStacks, banglaTypography, customFonts, fontStack } from './fonts'
import type { ButtonStyle, DarkMode, HeadingCase, LayoutVariants, StorefrontTheme, ThemeColors } from './types'

/*
 * B10: the font stacks live in ./fonts.ts (built-in Latin and Bangla fonts, uploaded fonts). Bangla
 * content puts the theme's Bangla font (or today's Hind Siliguri / Baloo Da 2) in front of the
 * chosen stack (storefront.css `:lang(bn)` reads --sf-font-bangla-*).
 */

/** The font stack for a theme's heading font; an unknown name gets the system stack. */
export function headingFontStack(font: string): string {
  return fontStack(font)
}

/** Today's look: what a theme without the T1 layout keys (or with unknown values) gets. */
export const DEFAULT_LAYOUT: LayoutVariants = {
  header_style: 'standard',
  footer_style: 'columns',
  card_style: 'standard',
  hero_style: 'full',
  heading_case: 'normal',
  top_bar: 'none',
}

const LAYOUT_OPTIONS: { [K in keyof LayoutVariants]: readonly LayoutVariants[K][] } = {
  header_style: ['standard', 'centered', 'commerce'],
  footer_style: ['columns', 'showcase', 'widgets'],
  card_style: ['standard', 'minimal', 'commerce', 'arched'],
  hero_style: ['full', 'tiles', 'sale'],
  heading_case: ['normal', 'lowercase', 'uppercase'],
  top_bar: ['none', 'ticker', 'utility'],
}

const HEADING_TRANSFORMS: Record<HeadingCase, string> = { normal: 'none', lowercase: 'lowercase', uppercase: 'uppercase' }

/** The theme's layout variants with every key set: missing or unknown values fall back to today's look. */
export function resolveLayout(layout: StorefrontTheme['layout']): LayoutVariants {
  const resolved = { ...DEFAULT_LAYOUT }
  for (const key of Object.keys(LAYOUT_OPTIONS) as (keyof LayoutVariants)[]) {
    const value = layout[key]
    if (value !== undefined && (LAYOUT_OPTIONS[key] as readonly string[]).includes(value)) (resolved as Record<string, string>)[key] = value
  }
  return resolved
}

/** The store's layout (header, footer, card, hero, heading case, top bar) plus content width and sticky header. */
export function useStoreLayout(): LayoutVariants & { container_width: number; sticky_header: boolean } {
  const { layout } = useStorefront().theme
  return { ...resolveLayout(layout), container_width: layout.container_width, sticky_header: layout.sticky_header }
}

/** UX1: the theme paints cards and the page the same colour, so a card shows only by its border. */
export function useFlatCanvas(): boolean {
  const { canvas, surface } = useStorefront().theme.colors
  return canvas.toLowerCase() === surface.toLowerCase()
}

/**
 * `data-sf-*` attributes for the document root, so custom CSS (and tests) can target a preset
 * or variant: `[data-sf-card="minimal"] …`.
 */
export function themeDataAttributes(theme: StorefrontTheme): Record<string, string> {
  const layout = resolveLayout(theme.layout)
  return {
    'data-sf-preset': theme.preset ?? 'default',
    'data-sf-header': layout.header_style,
    'data-sf-footer': layout.footer_style,
    'data-sf-card': layout.card_style,
    'data-sf-hero': layout.hero_style,
    'data-sf-heading-case': layout.heading_case,
    'data-sf-top-bar': layout.top_bar,
    // B3: a chosen button hover colour replaces the automatic hover (storefront.css `.sf-button`).
    'data-sf-button-hover': theme.colors.button_hover ? 'color' : 'auto',
  }
}

/** Sets the attributes on an element and returns a function that removes them again. */
export function applyDataAttributes(element: HTMLElement, attributes: Record<string, string>): () => void {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  return () => {
    for (const name of Object.keys(attributes)) element.removeAttribute(name)
  }
}

const BUTTON_RADII: Record<ButtonStyle, string> = {
  pill: '9999px',
  rounded: '0.5rem',
  square: '0px',
}

/**
 * The theme as CSS custom properties (set on :root so portalled UI such as the mobile
 * drawer picks them up). storefront.css maps them into Tailwind colours, fonts and radii.
 */
/** The eleven colours every theme has (the B3 roles below are derived when not set). */
const BASE_COLORS = ['primary', 'primary_foreground', 'accent', 'accent_foreground', 'highlight', 'sale', 'heading', 'text', 'canvas', 'surface', 'border'] as const

/**
 * The B3 colour roles with their fallbacks: a theme from before B3 (or a role left on "automatic")
 * follows the colour that part of the store used until then.
 */
export function resolveColorRoles(colors: ThemeColors): { button: string; button_foreground: string; button_hover: string | null; link: string } {
  return {
    button: colors.button || colors.primary,
    button_foreground: colors.button_foreground || colors.primary_foreground,
    button_hover: colors.button_hover || null,
    link: colors.link || colors.accent,
  }
}

/**
 * The theme as CSS custom properties (set on :root so portalled UI such as the mobile
 * drawer picks them up). storefront.css maps them into Tailwind colours, fonts, radii and
 * text sizes.
 */
export function themeToCssVars(theme: StorefrontTheme): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const name of BASE_COLORS) {
    vars[`--sf-${name.replace(/_/g, '-')}`] = theme.colors[name]
  }
  const roles = resolveColorRoles(theme.colors)
  vars['--sf-button'] = roles.button
  vars['--sf-button-foreground'] = roles.button_foreground
  // Without a hover colour the button keeps its automatic hover; the variable then repeats the button colour.
  vars['--sf-button-hover'] = roles.button_hover ?? roles.button
  vars['--sf-link'] = roles.link
  const custom = customFonts(theme)
  vars['--sf-font-heading'] = fontStack(theme.typography.heading_font, custom)
  vars['--sf-font-body'] = fontStack(theme.typography.body_font, custom)
  // B10: Bangla content's fonts and, when the theme sets them, its line height and size scale.
  const bangla = banglaStacks(theme)
  vars['--sf-font-bangla-body'] = bangla.body
  vars['--sf-font-bangla-heading'] = bangla.heading
  const spacing = banglaTypography(theme.typography)
  if (spacing.lineHeight !== null) {
    vars['--sf-bangla-line-height'] = String(spacing.lineHeight)
    vars['--sf-bangla-leading-factor'] = String(Number((spacing.lineHeight / 1.5).toFixed(4)))
  }
  if (spacing.scale !== null) vars['--sf-bangla-scale'] = String(spacing.scale)
  vars['--sf-radius-button'] = BUTTON_RADII[theme.shape.button_style] ?? BUTTON_RADII.rounded
  vars['--sf-radius-card'] = `${theme.shape.card_radius}px`
  // FW: full width = the whole screen (the side padding stays); off = the content width, as before.
  vars['--sf-container'] = theme.layout.full_width === true ? '100%' : `${theme.layout.container_width}px`
  const headingCase = resolveLayout(theme.layout).heading_case
  vars['--sf-heading-transform'] = HEADING_TRANSFORMS[headingCase]
  // Capitals read better slightly spaced; the theme's heading letter spacing (B3) adds to it.
  const tracking = resolveTypeScale(theme.typography).letter_spacing
  const em = (value: number) => `${Number(value.toFixed(3))}em`
  vars['--sf-heading-tracking'] = headingCase === 'uppercase' ? em(0.04 + tracking) : tracking === 0 ? 'normal' : em(tracking)
  // Headings without a case class: only set when the theme asks for spacing, so they keep inheriting otherwise.
  if (tracking !== 0) vars['--sf-heading-letter-spacing'] = em(tracking)
  Object.assign(vars, typeScaleVars(theme.typography))
  // Stars on a dark surface (`.sf-on-dark`, painted in the heading colour): the primary when it
  // stands out there, else the surface colour (classic's primary is as dark as its footer).
  vars['--sf-star-on-dark'] = legibleOn(theme.colors.heading, [theme.colors.primary, theme.colors.surface, '#ffffff'])
  // D1: with dark mode on, the dark colours ride along as --sf-dark-*; storefront.css swaps them in
  // while the dark scheme applies. Off adds nothing (today's variables exactly).
  // The light ones are kept as --sf-light-* for builder parts the owner painted in a light colour
  // (compile-styles: theme-coloured text on them stays readable in the dark store).
  if (darkModeOf(theme) !== 'off') {
    for (const [name, value] of Object.entries(darkThemeColors(theme.colors))) {
      vars[`--sf-dark-${name}`] = value
      vars[`--sf-light-${name}`] = vars[`--sf-${name}`]!
    }
  }
  return vars
}

/** D1: the theme's dark mode; absent or unknown = `off`. */
export function darkModeOf(theme: Pick<StorefrontTheme, 'dark_mode'>): DarkMode {
  return theme.dark_mode === 'auto' || theme.dark_mode === 'toggle' ? theme.dark_mode : 'off'
}

/** Applies the variables to an element and returns a function that removes them again. */
export function applyCssVars(element: HTMLElement, vars: Record<string, string>): () => void {
  for (const [name, value] of Object.entries(vars)) element.style.setProperty(name, value)
  return () => {
    for (const name of Object.keys(vars)) element.style.removeProperty(name)
  }
}

/** Site-relative paths stay in the SPA; absolute URLs are external links. */
export function isInternalLink(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//')
}
