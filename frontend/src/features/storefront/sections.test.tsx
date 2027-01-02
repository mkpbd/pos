import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { STOREFRONT_GROUPS, storefrontGroupOf } from '@/features/storefront/sections'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const groupOf = (path: string) => storefrontGroupOf(path, STOREFRONT_GROUPS)?.key

describe('Online store navigation (UX2)', () => {
  it('finds the group of every page, the longest address first', () => {
    for (const group of STOREFRONT_GROUPS) for (const page of group.pages) expect(groupOf(page.to)).toBe(group.key)
    expect(groupOf('/storefront/shipping/couriers')).toBe('delivery')
    expect(groupOf('/storefront/menus/anything')).toBe('design')
    expect(groupOf('/products')).toBeUndefined()
  })

  it('shows the groups you may open and only the current group\'s pages', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'payment_gateways.manage'] })),
      'GET /storefront/banners': ok([]),
      'GET /payment-gateways': ok([]),
    })
    renderRoutes(routes, '/storefront/banners')

    const nav = await screen.findByRole('navigation', { name: 'Online store sections' })
    const links = () => within(nav).getAllByRole('link').map((link) => link.textContent?.trim())
    // No Catalogue (online_catalog.view) and no AI (off for this organization).
    expect(links()).toEqual(['Settings', 'Design', 'Delivery & payment', 'Theme', 'Menus', 'Homepage', 'Product groups', 'Page builder', 'Banners', 'Festivals'])
    expect(within(nav).getByRole('link', { name: 'Design' })).toHaveAttribute('aria-current', 'true')
    expect(within(nav).getByRole('link', { name: 'Banners' })).toHaveAttribute('aria-current', 'page')

    // A group opens on its first page you may see: Payments, as Shipping needs shipping.manage.
    await user.click(within(nav).getByRole('link', { name: 'Delivery & payment' }))
    const payments = await screen.findByRole('link', { name: 'Payments' })
    expect(payments).toHaveAttribute('aria-current', 'page')
    expect(payments).toHaveAttribute('href', '/storefront/payments')
    expect(screen.queryByRole('link', { name: 'Couriers' })).not.toBeInTheDocument()
  })
})
