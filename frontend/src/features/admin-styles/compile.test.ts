/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { contrastRatio, mixColors } from '@/storefront/color'
import { BUILT_COLORS, colorProblems, colorTokens, compileAdminStyles } from './compile'
import { BUILT_STYLES, STYLE_FONTS, STYLE_LOOKS, STYLE_MODES, STYLE_RADII, type AdminStyles, type StyleColor, type StyleMode } from './types'

const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8').replaceAll('\r\n', '\n')
const block = (start: string) => {
  const from = css.indexOf(start)
  return Object.fromEntries([...css.slice(from, css.indexOf('\n}', from)).matchAll(/^\s+--([a-z0-9-]+): ([^;]+);/gm)].map(([, name, value]) => [name!, value!]))
}
const built = { light: block(':root,\n[data-light-ground] {'), dark: block('\n.dark {') }

const styled = (change: { [Key in keyof AdminStyles]?: Partial<AdminStyles[Key] & object> | AdminStyles[Key] }): AdminStyles =>
  Object.fromEntries(Object.entries(BUILT_STYLES).map(([key, value]) => {
    const own = change[key as keyof AdminStyles]
    return [key, own === undefined ? value : typeof own === 'object' && own !== null ? { ...(value as object), ...own } : own]
  })) as AdminStyles

/** What the page has: the colours of index.css with those of the styles over them. */
const worn = (styles: AdminStyles, mode: StyleMode) => ({ ...built.light, ...(mode === 'dark' && built.dark), ...colorTokens(styles, mode) }) as Record<string, string>
const ratio = (a: string, b: string) => Math.round(contrastRatio(a, b)! * 100) / 100

describe('admin styles as CSS (U7)', () => {
  it('starts from the colours of index.css', () => {
    const tokens = { primary: 'primary', topbar: 'topbar', menu: 'sidebar', canvas: 'canvas', surface: 'card', heading: 'heading', text: 'foreground', border: 'border', muted_text: 'muted-foreground', menu_text: 'sidebar-foreground', menu_strong: 'sidebar-accent-foreground' }
    for (const mode of STYLE_MODES) expect(BUILT_COLORS[mode]).toEqual(Object.fromEntries(Object.entries(tokens).map(([key, token]) => [key, built[mode][token]])))
  })

  it('writes nothing for the look as built', () => {
    expect(compileAdminStyles(BUILT_STYLES)).toBe('')
  })

  it('sets only what index.css knows, for every choice there is', () => {
    const all: AdminStyles[] = [
      styled({ light: Object.fromEntries(Object.keys(BUILT_STYLES.light).map((color) => [color, color === 'heading' || color === 'text' ? '#111111' : '#fafafa'])), dark: { primary: '#ff0000', surface: '#101010', topbar: '#ffffff' } }),
      ...STYLE_RADII.map((radius) => styled({ radius })),
      ...STYLE_FONTS.map((font) => styled({ font })),
      ...Object.entries(STYLE_LOOKS).flatMap(([group, looks]) => Object.entries(looks).flatMap(([key, options]) => (options as readonly string[]).slice(1).map((value) => styled({ [group]: { [key]: value } })))),
    ]
    for (const styles of all) {
      const sheet = compileAdminStyles(styles)
      expect(sheet).toMatch(/^@media screen\{\n.+\n\}$/s)
      for (const [, token] of sheet.matchAll(/[{;]--([a-z0-9-]+):/g)) if (!token!.startsWith('sf-')) expect(built.light, token).toHaveProperty(token!)
      expect(sheet).not.toMatch(/undefined|null|NaN/)
      expect(sheet.split('{').length).toBe(sheet.split('}').length)
    }
  })

  it('leaves the dark colours alone when only light ones are chosen, but for the main one', () => {
    expect(compileAdminStyles(styled({ light: { heading: '#111111' } }))).toBe('@media screen{\n:root:not(.dark),[data-light-ground]{--heading:#111111;}\n}')
    const dark = colorTokens(styled({ light: { primary: '#14532d' } }), 'dark')
    expect(ratio(dark.primary!, built.dark.card!)).toBeGreaterThanOrEqual(3)
    expect(dark).not.toHaveProperty('card')
    expect(colorTokens(styled({ light: { primary: '#14532d' }, dark: { primary: '#22c55e' } }), 'dark').primary).toBe('#22c55e')
  })

  const COLOURS = ['#ffffff', '#000000', '#ffff00', '#ff0000', '#00ff00', '#0000ff', '#808080', '#0f766e', '#f97316', '#fde68a', '#1e1b4b', '#663ffa']
  it.each(STYLE_MODES)('keeps everything readable whatever main colour, top bar and menu are chosen: %s', (mode) => {
    const grounds: Partial<Record<StyleColor, string>>[] = mode === 'light' ? [{}, { surface: '#fef3c7', canvas: '#e8e8e8' }, { text: '#000000' }] : [{}, { surface: '#111a2e', canvas: '#0b1220' }, { surface: '#000000', canvas: '#000000' }]
    for (const ground of grounds) for (const color of COLOURS) {
      const styles = styled({ [mode]: { ...ground, primary: color, topbar: color, menu: color } })
      expect(colorProblems(styles)).toEqual({})
      const c = worn(styles, mode)
      const words: [string, string][] = [
        [c['primary-foreground']!, c.primary!], [c['primary-soft-foreground']!, c.card!], [c['primary-soft-foreground']!, c.canvas!], [c['primary-soft-foreground']!, mixColors(c.card!, c.primary!, 0.14)],
        [c.foreground!, c.card!], [c.foreground!, c.muted!], [c['muted-foreground']!, c.card!], [c['muted-foreground']!, c.canvas!],
        [c['topbar-foreground']!, c.topbar!], [c['topbar-strong']!, c.topbar!],
        [c['sidebar-foreground']!, c.sidebar!], [c['sidebar-accent-foreground']!, c['sidebar-accent']!], [c['sidebar-primary-foreground']!, c['sidebar-primary']!],
        ...['success', 'warning', 'info', 'destructive'].map((status) => [c[`${status}-soft-foreground`]!, c.card!] as [string, string]),
      ]
      // The help texts of the look as built have 4.18 on the page; styles never make that worse.
      for (const [text, on] of words) expect(ratio(text, on), `${text} on ${on}, main colour ${color}`).toBeGreaterThanOrEqual(text === built.light['muted-foreground'] ? 4.18 : 4.5)
      for (const [mark, on] of [[c.ring!, c.card!], [c.ring!, c.canvas!], [c['sidebar-primary']!, c.sidebar!]]) expect(ratio(mark!, on!), `${mark} on ${on}`).toBeGreaterThanOrEqual(3)
    }
  })

  // The same cases as the server's (AppStylesU7Test::colours).
  it.each([
    [{ light: { primary: '#ffff00', topbar: '#ffffff', menu: '#000000' } }, {}],
    [{ light: { text: '#999999' } }, { 'light.text': 'unreadable' }],
    [{ light: { text: '#757575', canvas: '#e8e8e8' } }, { 'light.text': 'unreadable' }],
    [{ light: { canvas: '#222222', text: '#ffffff' } }, { 'light.canvas': 'too_dark', 'light.text': 'unreadable' }],
    [{ dark: { surface: '#ffffff' } }, { 'dark.surface': 'too_light' }],
    [{ dark: { canvas: '#0b1220', surface: '#111a2e', text: '#c9d4e8', heading: '#ffffff' } }, {}],
  ])('does not show colours nobody could read: %j', (change, problems) => {
    const styles = styled(change)
    expect(colorProblems(styles)).toEqual(problems)
    for (const path of Object.keys(problems)) {
      const [mode, color] = path.split('.') as [StyleMode, StyleColor]
      expect(Object.values(colorTokens(styles, mode))).not.toContain(styles[mode][color])
    }
  })
})
