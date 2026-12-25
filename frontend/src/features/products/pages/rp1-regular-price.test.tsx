import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { branchesWithStores, CATALOG_MANAGER_PERMISSIONS, catalogManager, makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** RP1: the regular price (online compare-at) on the new-product form, for staff who run the online store. */

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: vi.fn(), message: vi.fn() }) }
})

const units = [{ id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true }]
const catalog = {
  'GET /categories': ok([]),
  'GET /brands': ok([]),
  'GET /units': ok(units),
  'GET /tax-rates': ok([]),
  'GET /attributes': ok([]),
  'GET /branches': ok(branchesWithStores(), { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }),
  'GET /products': ok([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
}

const saved = (): Product => ({
  id: 'p-1', name: 'Baby romper', description: null, type: 'standard', category: null, brand: null,
  unit: { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true, archived_at: null,
  variants: [{ id: 'v-1', sku: 'SKU-000001', name: null, option_values: {}, purchase_price: '300.00', selling_price: '500.00', wholesale_price: null, compare_at_price: '650.00', reorder_level: '0.000', barcodes: [], is_active: true }],
  images: [],
})

const shopOwner = () => makeCurrentUser({ permissions: [...CATALOG_MANAGER_PERMISSIONS, 'online_catalog.view', 'online_catalog.manage'] })

describe('regular price on a new product (RP1)', () => {
  it('sends the regular price with the product and checks it is above the selling price', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(shopOwner()),
      ...catalog,
      'POST /products': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(saved())
      },
      'GET /products/p-1': ok(saved()),
    })
    const { router } = renderRoutes(routes, '/products/new')

    await user.type(await screen.findByLabelText('Name'), 'Baby romper')
    await user.type(screen.getByLabelText('Cost price'), '300')
    await user.type(screen.getByLabelText('Selling price'), '500')
    const regular = screen.getByLabelText('Regular price')
    expect(screen.getByText('Optional. Shown crossed out next to the selling price in the online store.')).toBeInTheDocument()
    await user.type(regular, '450')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    expect(await screen.findByText('Must be higher than the selling price.')).toBeInTheDocument()
    expect(posted).toBeUndefined()

    await user.clear(regular)
    await user.type(regular, '650')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/p-1'))
    expect(posted).toMatchObject({ variants: [{ selling_price: '500', compare_at_price: '650' }] })
  })

  it('leaves the field out for staff who do not run the online store', async () => {
    let posted: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'POST /products': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(saved())
      },
    })
    renderRoutes(routes, '/products/new')
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Name'), 'Baby romper')
    expect(screen.queryByLabelText('Regular price')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Cost price'), '300')
    await user.type(screen.getByLabelText('Selling price'), '500')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(posted).toMatchObject({ variants: [{ compare_at_price: null }] }))
  })
})
