import { legibleOn, lightenFor, mixColors } from './color'
import type { ThemeColors } from './types'

/*
 * D1: the store's dark colours. A plain module (no store runtime), so the admin theme page can show
 * the same palette the store derives.
 */

/** D1: the colour variables the dark scheme replaces (each `--sf-<name>` by `--sf-dark-<name>`, storefront.css). */
export const DARK_COLOR_VARS = ['primary', 'primary-foreground', 'accent', 'accent-foreground', 'highlight', 'sale', 'heading', 'text', 'canvas', 'surface', 'border', 'button', 'button-foreground', 'button-hover', 'link', 'star-on-dark'] as const

/**
 * D1: the theme's dark colours, derived from its own colours. The page is a near-black and cards,
 * header and panels a slightly lighter dark, both tinted by the primary; headings and body text are
 * light. Every brand colour (primary, accent, highlight, sale, button, its hover, link) is kept when
 * it already reads at AA (4.5:1) on the dark surface, else lightened until it does, and gets a
 * foreground that reads at AA on it (the theme's own when it still does). The surface is the
 * lighter of the two darks, so whatever reads on it reads on the page too.
 */
export function darkThemeColors(colors: ThemeColors): Record<(typeof DARK_COLOR_VARS)[number], string> {
  const roles = { button: colors.button || colors.primary, button_foreground: colors.button_foreground || colors.primary_foreground, button_hover: colors.button_hover || null, link: colors.link || colors.accent }
  const canvas = mixColors('#0f1012', colors.primary, 0.05)
  const surface = mixColors('#1a1b1e', colors.primary, 0.06)
  const brand = (color: string) => lightenFor(color, surface)
  const on = (background: string, foreground: string) => legibleOn(background, [foreground, '#ffffff', canvas, '#000000'], 4.5)
  const primary = brand(colors.primary)
  const accent = brand(colors.accent)
  const button = brand(roles.button)
  const heading = mixColors('#f3f4f6', colors.primary, 0.04)
  return {
    primary,
    'primary-foreground': on(primary, colors.primary_foreground),
    accent,
    'accent-foreground': on(accent, colors.accent_foreground),
    highlight: brand(colors.highlight),
    sale: brand(colors.sale),
    heading,
    text: mixColors('#c3c5ca', colors.primary, 0.04),
    canvas,
    surface,
    border: mixColors(surface, '#ffffff', 0.14),
    button,
    'button-foreground': on(button, roles.button_foreground),
    'button-hover': roles.button_hover ? brand(roles.button_hover) : button,
    link: brand(roles.link),
    // As in light mode: stars on a `.sf-on-dark` part (painted in the heading colour, light here).
    'star-on-dark': legibleOn(heading, [primary, surface, '#ffffff']),
  }
}
