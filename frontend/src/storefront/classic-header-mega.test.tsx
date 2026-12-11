import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { DESKTOP_QUERY, TABLET_UP_QUERY } from './components/use-media-query'
import { storefrontRoutes } from './routes'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import { bootstrapFixture, menuNode } from './test-fixtures'

/** MB: every classic theme header opens the main menu's mega panels (the fixture's "Boys" is a mega item). */

afterEach(() => {
  document.getElementById('storefront-bootstrap')?.remove()
  document.documentElement.removeAttribute('style')
  vi.restoreAllMocks()
})

/** A computer screen: the centered and commerce headers are drawn from 1024 px. */
function desktop() {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === TABLET_UP_QUERY || query === DESKTOP_QUERY,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList,
  )
}

describe('classic theme headers: mega menus', () => {
  it.each(['standard', 'centered', 'commerce'] as const)('the %s header opens a mega panel with its columns', async (style) => {
    desktop()
    const base = bootstrapFixture()
    mockApi({ 'GET /store/bootstrap': ok(bootstrapFixture({ theme: { ...base.theme, layout: { ...base.theme.layout, header_style: style } } })), 'GET /store/homepage': ok({ sections: [], preview: false }) })
    renderRoutes(storefrontRoutes)
    const user = userEvent.setup()
    const header = await screen.findByTestId('site-header')
    // The standard header carries no style mark.
    expect(header.dataset.headerStyle ?? 'standard').toBe(style)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    await user.click(within(nav).getByRole('button', { name: 'Boys submenu' }))
    const mega = within(nav).getByTestId('mega-panel')
    expect(mega).toBeVisible()
    expect(within(mega).getByRole('link', { name: 'T-shirts' })).toHaveAttribute('href', '/boys/clothing/t-shirts')
  })
})

describe('builder header: mega menus', () => {
  it('opens the mega panel across the header, not just the menu element', async () => {
    desktop()
    const MENU_ID = '01a1c9d9-0000-7000-8000-0000000000e1'
    const items = [menuNode('Boys', '/boys', { is_mega: true, children: [menuNode('Clothing', '/boys/clothing', { children: [menuNode('T-shirts', '/boys/clothing/t-shirts')] })] })]
    const header = payloadOf(documentOf([elementNode('logo', 'e_logo'), elementNode('menu', 'e_menu', { menu_id: MENU_ID, show_children: 'mega' })]), { key: 'header', title: 'Header', data: { e_menu: { name: 'Main', items } } })
    const base = bootstrapFixture()
    mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture({ builder: { home: false, header, footer: null }, theme: { ...base.theme, layout: { ...base.theme.layout, sticky_header: false } } })),
      'GET /store/homepage': ok({ sections: [], preview: false }),
    })
    renderRoutes(storefrontRoutes)
    const user = userEvent.setup()
    const site = await screen.findByTestId('site-header')
    expect(site).toHaveAttribute('data-header-style', 'builder')
    // FM: the header is the positioned box, the menu's nav is not, so the panel spans the header.
    expect(site).toHaveClass('relative')
    const nav = within(site).getByRole('navigation', { name: 'Main' })
    expect(nav).not.toHaveClass('relative')
    await user.click(within(nav).getByRole('button', { name: 'Boys submenu' }))
    const mega = within(nav).getByTestId('mega-panel')
    expect(mega).toBeVisible()
    expect(mega).toHaveClass('absolute', 'inset-x-0')
    expect(within(mega).getByRole('link', { name: 'T-shirts' })).toHaveAttribute('href', '/boys/clothing/t-shirts')
  })
})
