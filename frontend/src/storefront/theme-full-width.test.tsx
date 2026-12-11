/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { mergeThemeSettings } from './builder/canvas/theme-override'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, cartFixture, resetLocale } from './test-fixtures'
import { themeToCssVars } from './theme'
import type { StorefrontBootstrap } from './types'

/*
 * FW: the theme's "Full width" option. Every store container (`max-w-sf`, the builder's `.b-boxed`)
 * reads --sf-container; full width sets it to the whole width (the side padding stays), off keeps
 * today's px width and today's variables exactly.
 */

const css = readFileSync(join(process.cwd(), 'src/storefront/storefront.css'), 'utf8')
const root = document.documentElement

const withFullWidth = (full_width: boolean | undefined): StorefrontBootstrap['theme'] => {
  const theme = bootstrapFixture().theme
  return { ...theme, layout: { ...theme.layout, ...(full_width === undefined ? {} : { full_width }) } }
}

afterEach(() => {
  root.style.removeProperty('--sf-container')
  resetLocale()
})

describe('full width: theme variables', () => {
  it('on: the content container spans the whole width', () => {
    expect(themeToCssVars(withFullWidth(true))['--sf-container']).toBe('100%')
  })

  it('off (or absent in an older theme): exactly today’s variables', () => {
    const today = themeToCssVars(withFullWidth(undefined))
    expect(today['--sf-container']).toBe('1170px')
    expect(themeToCssVars(withFullWidth(false))).toEqual(today)
    // Only the container changes when on.
    const { '--sf-container': _on, ...rest } = themeToCssVars(withFullWidth(true))
    const { '--sf-container': _off, ...todayRest } = today
    expect(rest).toEqual(todayRest)
  })

  it('every store container and the builder’s boxed sections read the variable', () => {
    expect(css).toContain('--container-sf: var(--sf-container);')
    expect(css).toMatch(/\.b-boxed \{ max-width: var\(--sf-container\);[^}]*padding-inline: 1rem;/)
  })

  it('the builder canvas follows the draft’s switch', () => {
    const theme = withFullWidth(undefined)
    expect(themeToCssVars(mergeThemeSettings(theme, { layout: { full_width: true } }))['--sf-container']).toBe('100%')
    expect(themeToCssVars(mergeThemeSettings(theme, { layout: { full_width: false } }))['--sf-container']).toBe('1170px')
  })
})

describe('full width: on the store', () => {
  function serve(bootstrap: StorefrontBootstrap) {
    return mockApi({
      'GET /store/bootstrap': ok(bootstrap),
      'GET /store/homepage': ok({ sections: [], preview: false }),
      'GET /store/account/me': ok(null),
      'GET /store/cart': ok(cartFixture([])),
      'GET /store/wishlist': ok({ items: [] }),
    })
  }

  it('on: the page root gets the full width container', async () => {
    serve({ ...bootstrapFixture(), theme: withFullWidth(true) })
    renderRoutes(storefrontRoutes)
    await screen.findByTestId('site-header')
    await waitFor(() => expect(root.style.getPropertyValue('--sf-container')).toBe('100%'))
  })

  it('off: today’s content width', async () => {
    serve({ ...bootstrapFixture(), theme: withFullWidth(false) })
    renderRoutes(storefrontRoutes)
    await screen.findByTestId('site-header')
    await waitFor(() => expect(root.style.getPropertyValue('--sf-container')).toBe('1170px'))
  })
})
