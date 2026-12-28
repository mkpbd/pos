import { contrastRatio, legibleOn, mixColors, relativeLuminance } from '@/storefront/color'
import { FONT_INFO } from '@/storefront/fonts'
import { STYLE_MODES, type AdminStyles, type StyleColor, type StyleMode } from './types'

/*
 * U7: the admin styles as CSS. A designer chooses a few colours; the rest (words on a coloured
 * ground, soft tints, lines, the focus ring) are worked out here, so they can be read. What is not
 * chosen is not written: src/index.css keeps deciding it.
 */

type Hex = string

/** The colours of src/index.css the work below starts from (compile.test.ts holds the two together). */
export const BUILT_COLORS: Record<StyleMode, Record<StyleColor | 'muted_text' | 'menu_text' | 'menu_strong', Hex>> = {
  light: { primary: '#663ffa', topbar: '#663ffa', menu: '#ffffff', canvas: '#f3f3f3', surface: '#ffffff', heading: '#313b5e', text: '#424e5a', border: '#eaedf1', muted_text: '#6b7491', menu_text: '#6b7491', menu_strong: '#3d4756' },
  dark: { primary: '#7c5cfc', topbar: '#282f36', menu: '#282f36', canvas: '#22282e', surface: '#282f36', heading: '#dee2e6', text: '#b8c4cf', border: '#2f3944', muted_text: '#909cad', menu_text: '#afb9cf', menu_strong: '#ffffff' },
}

const READABLE = 4.5
const STRONG = 7
/** Lines and marks (WCAG 1.4.11). */
const VISIBLE = 3
const LIGHTEST_DARK = 0.06
const DARKEST_LIGHT = 0.75
/** White where it can be read, else dark grey, else black: one of them always can. */
const WORDS_ON_COLOUR = ['#ffffff', '#1f2937', '#000000']

export type ColorProblem = 'unreadable' | 'too_dark' | 'too_light'
export type ColorProblems = Partial<Record<`${StyleMode}.${StyleColor}`, ColorProblem>>

const contrast = (a: Hex, b: Hex) => contrastRatio(a, b) ?? 1

/**
 * Colours nobody could work with: words that cannot be read, a light look that is not light, a dark
 * one that is not dark. They are not shown, and the server does not publish them (AppStyleSchema::problems).
 */
export function colorProblems(styles: AdminStyles): ColorProblems {
  const problems: ColorProblems = {}
  for (const mode of STYLE_MODES) {
    const under = { canvas: BUILT_COLORS[mode].canvas, surface: BUILT_COLORS[mode].surface }
    for (const ground of ['canvas', 'surface'] as const) {
      const color = styles[mode][ground]
      if (color === null) continue
      const luminance = relativeLuminance(color) ?? 0
      if (mode === 'light' && luminance < DARKEST_LIGHT) problems[`${mode}.${ground}`] = 'too_dark'
      else if (mode === 'dark' && luminance > LIGHTEST_DARK) problems[`${mode}.${ground}`] = 'too_light'
      else under[ground] = color
    }
    for (const words of ['heading', 'text'] as const) {
      const color = styles[mode][words]
      if (color !== null && Math.min(contrast(color, under.canvas), contrast(color, under.surface)) < READABLE) problems[`${mode}.${words}`] = 'unreadable'
    }
  }
  return problems
}

/** `color`, moved towards black or white until it stands out from every ground. */
function standingOut(color: Hex, grounds: Hex[], min: number): Hex {
  const least = (candidate: Hex) => Math.min(...grounds.map((ground) => contrast(candidate, ground)))
  const towards = least('#000000') > least('#ffffff') ? '#000000' : '#ffffff'
  for (let step = 0; step < 20; step++) {
    const candidate = mixColors(color, towards, step / 20)
    if (least(candidate) >= min) return candidate
  }
  return towards
}

type Tokens = Record<string, string>

/** What a mode writes over the colours of src/index.css. */
export function colorTokens(styles: AdminStyles, mode: StyleMode): Tokens {
  const built = BUILT_COLORS[mode]
  const problems = colorProblems(styles)
  const chosen = (color: StyleColor) => (problems[`${mode}.${color}`] ? null : styles[mode][color])

  const [canvas, surface, text, heading, border] = (['canvas', 'surface', 'text', 'heading', 'border'] as const).map(chosen)
  const ground = surface ?? built.surface
  const page = canvas ?? built.canvas
  const words = text ?? built.text
  // The dark look follows the main colour of the light one, light enough to be seen, unless it has its own.
  const primary = chosen('primary') ?? (mode === 'dark' && styles.light.primary ? standingOut(styles.light.primary, [ground], VISIBLE) : null)
  const out: Tokens = {}

  if (surface) for (const token of ['background', 'card', 'popover']) out[token] = surface
  if (canvas) out.canvas = canvas
  if (text) for (const token of ['foreground', 'card-foreground', 'popover-foreground', 'secondary-foreground']) out[token] = text
  if (heading) out.heading = heading
  if (surface || text) {
    out.muted = out.secondary = mixColors(ground, words, 0.07)
    out.accent = mixColors(ground, words, 0.05)
    out['accent-foreground'] = words
  }
  if (surface || text || canvas) out['muted-foreground'] = standingOut(text ? mixColors(text, ground, 0.25) : built.muted_text, [ground, page], READABLE)
  if (border || surface) {
    const line = border ?? mixColors(ground, words, 0.12)
    out.border = line
    out.input = mixColors(line, words, 0.12)
  }

  if (primary) {
    const seen = standingOut(primary, [ground, page], VISIBLE)
    Object.assign(out, {
      primary,
      'primary-foreground': legibleOn(primary, WORDS_ON_COLOUR, READABLE),
      // Also on the tint of the colour itself (badges, the "soft" main button).
      'primary-soft-foreground': standingOut(primary, [ground, page, mixColors(ground, primary, 0.2)], READABLE),
      ring: seen,
      'chart-1': seen,
    })
    if (mode === 'light' && !surface && !text) out.accent = mixColors(ground, primary, 0.06)
  }

  const topbar = chosen('topbar') ?? (mode === 'light' ? primary : surface)
  if (topbar) {
    const strong = legibleOn(topbar, WORDS_ON_COLOUR, READABLE)
    const light = strong === '#ffffff'
    Object.assign(out, {
      topbar,
      'topbar-foreground': standingOut(mixColors(strong, topbar, 0.1), [topbar], READABLE),
      'topbar-strong': strong,
      'topbar-hover': strong,
      'topbar-accent': light ? 'rgb(255 255 255 / 0.12)' : 'rgb(0 0 0 / 0.08)',
      'topbar-line': light ? 'rgb(255 255 255 / 0.25)' : 'rgb(0 0 0 / 0.25)',
    })
  }

  const menu = chosen('menu') ?? surface
  if (menu) {
    const strong = standingOut(built.menu_strong, [menu], STRONG)
    // The entry under the mouse: a little towards its words, or away from them where they would get hard to read.
    const tinted = mixColors(menu, strong, 0.08)
    const accent = contrast(strong, tinted) >= READABLE ? tinted : mixColors(menu, contrast('#ffffff', strong) > contrast('#000000', strong) ? '#ffffff' : '#000000', 0.08)
    Object.assign(out, {
      sidebar: menu,
      'sidebar-foreground': standingOut(built.menu_text, [menu], READABLE),
      'sidebar-accent': accent,
      'sidebar-accent-foreground': strong,
      'sidebar-border': mixColors(menu, strong, 0.12),
    })
  } else if (border) out['sidebar-border'] = border
  if (primary || menu) {
    const mark = standingOut(primary ?? built.primary, [menu ?? built.menu], VISIBLE)
    Object.assign(out, { 'sidebar-primary': mark, 'sidebar-primary-foreground': legibleOn(mark, WORDS_ON_COLOUR, READABLE), 'sidebar-ring': mark })
    if (!menu && mode === 'light') out['sidebar-accent'] = out.accent!
  }
  return out
}

const tint = (percent: number) => `color-mix(in oklab, var(--primary) ${percent}%, transparent)`

/** The looks that are not as built. */
function lookTokens({ radius, button, field, card, table }: AdminStyles): Tokens {
  const out: Tokens = {}
  if (radius !== null) out.radius = `${radius}px`
  if (button.look !== 'solid') {
    const soft = button.look === 'soft'
    Object.assign(out, { 'button-fill': soft ? tint(14) : 'transparent', 'button-fill-hover': tint(soft ? 22 : 10), 'button-text': 'var(--primary-soft-foreground)', ...(!soft && { 'button-line': 'var(--ring)' }) })
  }
  if (button.shape !== 'corners') out['button-radius'] = out['button-radius-sm'] = button.shape === 'pill' ? '9999px' : '0px'
  if (field.look === 'filled') Object.assign(out, { 'field-fill': 'color-mix(in oklab, var(--input) 45%, transparent)', 'field-line': 'transparent' })
  if (field.look === 'line') Object.assign(out, { 'field-fill': 'transparent', 'field-line': 'transparent transparent var(--input)', 'field-radius': '0px' })
  if (card.look !== 'shadow') out['card-shadow'] = card.look === 'border' ? '0 0 0 1px var(--border)' : '0 0 #0000'
  if (table.density !== 'standard') Object.assign(out, table.density === 'compact' ? { 'table-head-height': '2rem', 'table-cell-pad': '0.25rem' } : { 'table-head-height': '3rem', 'table-cell-pad': '1rem' })
  if (table.head === 'plain') out['table-head-fill'] = 'transparent'
  return out
}

const rule = (selector: string, tokens: Tokens) => {
  const lines = Object.entries(tokens).map(([name, value]) => `--${name}:${value};`)
  return lines.length ? `${selector}{${lines.join('')}}` : ''
}

/**
 * The stylesheet of the styles; empty for the look as built. Only for the screen: paper stays as it is.
 * It stands after src/index.css, whose own rules it repeats the strength of.
 */
export function compileAdminStyles(styles: AdminStyles): string {
  const { font, button, card, table } = styles
  const [light, dark] = STYLE_MODES.map((mode) => colorTokens(styles, mode)) as [Tokens, Tokens]
  const cells = "[data-slot='table'] tr>:is(th,td)"
  // A light ground of a page design in the dark admin has the light colours (index.css).
  const css = [
    rule(':root:not(.dark),[data-light-ground]', light),
    rule('.dark', dark),
    rule(':root,[data-light-ground]', lookTokens(styles)),
    // The main colour as words: always the shade that can be read, as index.css has it in the dark.
    light.primary && '@layer utilities{:where(:root:not(.dark)) .text-primary{color:var(--primary-soft-foreground)}}',
    font && `html,html .font-sans,html .font-heading,html:lang(bn),html:lang(bn) :is(.font-sans,.font-heading){font-family:${FONT_INFO[font].family ? `'${FONT_INFO[font].family}',` : ''}${FONT_INFO[font].bengali ? '' : "'Hind Siliguri',"}${FONT_INFO.system.stack}}`,
    button.shape !== 'corners' && ':where(.app-design){--sf-radius-button:var(--button-radius)}',
    card.title === 'plain' && "@layer utilities{[data-slot='card-title'].uppercase{text-transform:none;letter-spacing:normal;font-size:0.9375rem}}",
    table.rows === 'striped' && "@layer components{[data-slot='table-body']>tr:nth-child(even){background-color:color-mix(in oklab,var(--muted) 55%,transparent)}}",
    table.rows === 'grid' && `@layer components{${cells}:not(:last-child){border-inline-end:1px solid var(--border)}}`,
  ].filter(Boolean).join('\n')
  return css && `@media screen{\n${css}\n}`
}
