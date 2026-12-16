/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { contrastRatio } from './color'
import { applyDarkMode, applySavedScheme, SCHEME_KEY } from './color-scheme'
import { DARK_COLOR_VARS, darkThemeColors } from './dark-palette'
import { storefrontRoutes } from './routes'
import { bilingualBootstrap, bootstrapFixture, cartFixture, resetLocale } from './test-fixtures'
import { themeToCssVars } from './theme'
import type { DarkMode, StorefrontBootstrap, ThemeColors } from './types'

/*
 * D1: dark mode for the online store — the derived dark palette, the CSS that swaps it in (pure CSS
 * for `auto`), and the header's sun / moon switch in `toggle` mode.
 */

const css = readFileSync(join(process.cwd(), 'src/storefront/storefront.css'), 'utf8')
const root = document.documentElement

const withMode = (dark_mode: DarkMode | undefined, colors?: Partial<ThemeColors>): StorefrontBootstrap['theme'] => {
  const theme = bootstrapFixture().theme
  return { ...theme, colors: { ...theme.colors, ...colors }, ...(dark_mode ? { dark_mode } : {}) }
}

/** Colour sets that test the derivation's edges: today's default, a black-and-white theme, a pale and a dark brand. */
const COLOUR_SETS: Partial<ThemeColors>[] = [
  {},
  { primary: '#111111', primary_foreground: '#ffffff', accent: '#111111', accent_foreground: '#ffffff', heading: '#111111', text: '#555555', canvas: '#ffffff', surface: '#ffffff' },
  { primary: '#fde68a', primary_foreground: '#1f2937', accent: '#bae6fd', accent_foreground: '#0c4a6e', sale: '#fecaca' },
  { primary: '#1e3a8a', primary_foreground: '#ffffff', accent: '#14532d', accent_foreground: '#ffffff', sale: '#7f1d1d', highlight: '#064e3b', button: '#312e81', button_foreground: '#ffffff', link: '#1e40af', button_hover: '#3730a3' },
]

afterEach(() => {
  root.removeAttribute('data-sf-dark')
  root.removeAttribute('data-sf-scheme')
  window.localStorage.removeItem(SCHEME_KEY)
  resetLocale()
})

describe('dark palette', () => {
  it('light variables stay exactly today’s; off (or absent) adds nothing', () => {
    const today = themeToCssVars(withMode(undefined))
    expect(today).toMatchSnapshot()
    expect(Object.keys(today).some((name) => name.startsWith('--sf-dark-'))).toBe(false)
    expect(themeToCssVars(withMode('off'))).toEqual(today)
    for (const mode of ['auto', 'toggle'] as const) {
      const vars = themeToCssVars(withMode(mode))
      expect(Object.fromEntries(Object.entries(vars).filter(([name]) => !/^--sf-(dark|light)-/.test(name)))).toEqual(today)
      expect(Object.keys(vars).filter((name) => name.startsWith('--sf-dark-'))).toEqual(DARK_COLOR_VARS.map((name) => `--sf-dark-${name}`))
      // The light colours ride along for builder parts painted in a light colour.
      for (const name of DARK_COLOR_VARS) expect(vars[`--sf-light-${name}`]).toBe(today[`--sf-${name}`])
    }
  })

  it('derives dark surfaces with light text, brand colours and foregrounds all at AA', () => {
    for (const set of COLOUR_SETS) {
      const dark = darkThemeColors(withMode('auto', set).colors)
      const aa = (fg: string, bg: string) => expect(contrastRatio(fg, bg), `${fg} on ${bg} (${JSON.stringify(set)})`).toBeGreaterThanOrEqual(4.5)
      for (const bg of [dark.surface, dark.canvas]) {
        for (const fg of [dark.text, dark.heading, dark.primary, dark.accent, dark.highlight, dark.sale, dark.link, dark.button, dark['button-hover']]) aa(fg, bg)
      }
      aa(dark['primary-foreground'], dark.primary)
      aa(dark['accent-foreground'], dark.accent)
      aa(dark['button-foreground'], dark.button)
      // Text on a brand-colour badge in the dark store (`sf-dark:text-sf-canvas`).
      for (const bg of [dark.sale, dark.highlight, dark.heading]) aa(dark.canvas, bg)
      // The surface is the lighter dark (cards above the page), both clearly dark.
      expect(contrastRatio(dark.surface, '#000000')).toBeGreaterThan(contrastRatio(dark.canvas, '#000000')!)
      expect(contrastRatio(dark.surface, '#ffffff')).toBeGreaterThan(12)
    }
  })

  it('keeps brand colours that already read on the dark surface and the theme’s own foreground when it still reads', () => {
    const dark = darkThemeColors(withMode('auto').colors)
    expect(dark.primary).toBe('#f59e0b')
    expect(dark['primary-foreground']).toBe('#3b2500')
    expect(dark.highlight).toBe('#2fb79a')
    // The violet accent and the burnt-orange sale are lightened.
    expect(dark.accent).not.toBe('#6f55c2')
    expect(dark.sale).not.toBe('#c2410c')
  })

  it('storefront.css swaps every dark variable in, by choice and by the device (auto), with defaults for before the app runs', () => {
    const block = (selector: string) => {
      const start = css.indexOf(`${selector} {`)
      expect(start, selector).toBeGreaterThan(-1)
      return css.slice(start, css.indexOf('}', start))
    }
    const chosen = block(':root[data-sf-scheme="dark"]')
    const media = css.slice(css.indexOf('@media (prefers-color-scheme: dark) {\n    :root[data-sf-dark]:not([data-sf-scheme])'))
    const device = media.slice(0, media.indexOf('}'))
    for (const name of DARK_COLOR_VARS) {
      expect(chosen).toContain(`--sf-${name}: var(--sf-dark-${name}) !important;`)
      expect(device).toContain(`--sf-${name}: var(--sf-dark-${name}) !important;`)
    }
    expect(chosen).toContain('color-scheme: dark')
    // The :root defaults are the default theme's dark colours.
    for (const [name, value] of Object.entries(darkThemeColors(bootstrapFixture().theme.colors))) {
      expect(css).toContain(`--sf-dark-${name}: ${value};`)
    }
  })
})

describe('dark mode on the page', () => {
  function serve(bootstrap: StorefrontBootstrap) {
    return mockApi({
      'GET /store/bootstrap': ok(bootstrap),
      'GET /store/homepage': ok({ sections: [], preview: false }),
      'GET /store/account/me': ok(null),
      'GET /store/cart': ok(cartFixture([])),
      'GET /store/wishlist': ok({ items: [] }),
    })
  }

  beforeEach(() => window.localStorage.removeItem(SCHEME_KEY))

  it('off: no attributes, no dark variables, no switch', async () => {
    serve({ ...bootstrapFixture(), theme: withMode('off') })
    renderRoutes(storefrontRoutes)
    await screen.findByTestId('site-header')
    expect(root).not.toHaveAttribute('data-sf-dark')
    expect(root).not.toHaveAttribute('data-sf-scheme')
    expect(root.style.getPropertyValue('--sf-dark-canvas')).toBe('')
    expect(screen.queryByTestId('scheme-toggle')).not.toBeInTheDocument()
  })

  it('auto: follows the device through CSS only — no switch, a saved choice is ignored', async () => {
    window.localStorage.setItem(SCHEME_KEY, 'dark')
    serve({ ...bootstrapFixture(), theme: withMode('auto') })
    renderRoutes(storefrontRoutes)
    await screen.findByTestId('site-header')
    expect(root).toHaveAttribute('data-sf-dark', 'auto')
    expect(root).not.toHaveAttribute('data-sf-scheme')
    expect(root.style.getPropertyValue('--sf-dark-surface')).toBe(darkThemeColors(withMode('auto').colors).surface)
    expect(screen.queryByTestId('scheme-toggle')).not.toBeInTheDocument()
  })

  it('toggle: the header switch sets the scheme and remembers it; a reload uses the saved choice', async () => {
    serve({ ...bootstrapFixture(), theme: withMode('toggle') })
    const view = renderRoutes(storefrontRoutes)
    const user = userEvent.setup()
    const toggle = await screen.findByRole('button', { name: 'Switch to dark mode' })
    expect(root).toHaveAttribute('data-sf-dark', 'toggle')
    expect(root).not.toHaveAttribute('data-sf-scheme')

    await user.click(toggle)
    expect(root).toHaveAttribute('data-sf-scheme', 'dark')
    expect(window.localStorage.getItem(SCHEME_KEY)).toBe('dark')
    await user.click(await screen.findByRole('button', { name: 'Switch to light mode' }))
    expect(root).toHaveAttribute('data-sf-scheme', 'light')
    expect(window.localStorage.getItem(SCHEME_KEY)).toBe('light')
    await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }))
    view.unmount()
    expect(root).not.toHaveAttribute('data-sf-scheme')

    // A reload: the shell marks <html>, the entry applies the saved choice before React renders.
    root.setAttribute('data-sf-dark', 'toggle')
    applySavedScheme()
    expect(root).toHaveAttribute('data-sf-scheme', 'dark')
    serve({ ...bootstrapFixture(), theme: withMode('toggle') })
    renderRoutes(storefrontRoutes)
    expect(await screen.findByRole('button', { name: 'Switch to light mode' })).toBeInTheDocument()
    expect(root).toHaveAttribute('data-sf-scheme', 'dark')
  })

  it('toggle without a choice shows the device’s scheme', async () => {
    const matchMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({ ...matchMedia(query), matches: query === '(prefers-color-scheme: dark)' })) as typeof window.matchMedia
    try {
      serve({ ...bootstrapFixture(), theme: withMode('toggle') })
      renderRoutes(storefrontRoutes)
      expect(await screen.findByRole('button', { name: 'Switch to light mode' })).toBeInTheDocument()
      expect(root).not.toHaveAttribute('data-sf-scheme')
    } finally {
      window.matchMedia = matchMedia
    }
  })

  it('the entry ignores a saved choice unless the store lets shoppers switch', () => {
    window.localStorage.setItem(SCHEME_KEY, 'dark')
    applySavedScheme()
    expect(root).not.toHaveAttribute('data-sf-scheme')
    root.setAttribute('data-sf-dark', 'auto')
    applySavedScheme()
    expect(root).not.toHaveAttribute('data-sf-scheme')
    // Turning dark mode off takes both attributes away.
    root.setAttribute('data-sf-scheme', 'dark')
    act(() => void applyDarkMode(root, 'off'))
    expect(root).not.toHaveAttribute('data-sf-dark')
    expect(root).not.toHaveAttribute('data-sf-scheme')
  })

  it('is in the menu drawer for phones, also in a store without menu items', async () => {
    const bootstrap = bootstrapFixture()
    mockApi({
      'GET /store/bootstrap': ok({ ...bootstrap, menus: {}, theme: { ...bootstrap.theme, dark_mode: 'toggle' } }),
      'GET /store/homepage': ok({ sections: [], preview: false }),
      'GET /store/account/me': ok(null),
      'GET /store/cart': ok(cartFixture([])),
      'GET /store/wishlist': ok({ items: [] }),
    })
    renderRoutes(storefrontRoutes)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Open menu' }))
    const drawer = await screen.findByRole('dialog')
    await user.click(within(drawer).getByRole('button', { name: 'Switch to dark mode' }))
    expect(within(drawer).getByRole('button', { name: 'Switch to light mode' })).toBeInTheDocument()
  })

  it('Bangla: the switch speaks Bangla', async () => {
    const bootstrap = bilingualBootstrap({ default_locale: 'bn' })
    mockApi({
      'GET /store/bootstrap': ok({ ...bootstrap, locale: 'bn', theme: { ...bootstrap.theme, dark_mode: 'toggle' } }),
      'GET /store/homepage': ok({ sections: [], preview: false }),
      'GET /store/account/me': ok(null),
      'GET /store/cart': ok(cartFixture([])),
      'GET /store/wishlist': ok({ items: [] }),
    })
    renderRoutes(storefrontRoutes)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'ডার্ক মোড চালু করুন' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'লাইট মোড চালু করুন' })).toBeInTheDocument())
  })
})
