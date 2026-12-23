import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Product, ProductVariant } from '@/features/products/api'
import { CATALOG_MANAGER_PERMISSIONS, makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

// PE1: the editor's summary strip, its "More actions" menu and Ctrl+S.

const catalog = {
  'GET /categories': ok([]),
  'GET /brands': ok([]),
  'GET /units': ok([{ id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true }]),
  'GET /tax-rates': ok([]),
}

const owner = () => makeCurrentUser({ permissions: [...CATALOG_MANAGER_PERMISSIONS, 'inventory.view'] })

const variant = (id: string, size: string, selling: string, stock: string | null, overrides: Partial<ProductVariant> = {}): ProductVariant => ({
  id, sku: `SKU-${id}`, name: null, option_values: { Size: size }, purchase_price: '10.00', selling_price: selling, wholesale_price: null,
  reorder_level: '5.000', barcodes: [], is_active: true, stock: stock === null ? null : { total: stock, by_store: [] }, ...overrides,
})

const shirt = (overrides: Partial<Product> = {}): Product => ({
  id: 'p-1', name: 'Polo Shirt', description: null, type: 'standard', category: null, brand: null,
  unit: { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null,
  options: [{ name: 'Size', values: ['S', 'M', 'L'] }], is_active: true, archived_at: null,
  variants: [
    variant('v-1', 'S', '25.00', '4.000'),
    variant('v-2', 'M', '30.00', '10.000'),
    // Turned off: not in the price or the stock.
    variant('v-3', 'L', '99.00', '50.000', { is_active: false }),
  ],
  images: [],
  ...overrides,
})

describe('Product editor: summary, More actions, Ctrl+S', () => {
  it('sums up price, stock and variants of a saved product', async () => {
    mockApi({ 'GET /auth/me': ok(owner()), ...catalog, 'GET /products/p-1': ok(shirt()) })
    renderRoutes(routes, '/products/p-1')

    const summary = await screen.findByLabelText('At a glance')
    expect(summary).toHaveTextContent(/Price.*25\.00.*–.*30\.00/)
    expect(summary).not.toHaveTextContent('99.00')
    // 4 + 10 pieces; S is at its reorder level of 5.
    expect(summary).toHaveTextContent(/In stock\s*14\s*pcs/)
    expect(within(summary).getByText('Low stock')).toBeInTheDocument()
    expect(summary).toHaveTextContent('2 variants')
    expect(summary).toHaveTextContent('+1 turned off')
  })

  it('shows the SKU of a single product and no stock when stock is not tracked', async () => {
    mockApi({
      'GET /auth/me': ok(owner()),
      ...catalog,
      'GET /products/p-1': ok(shirt({ options: null, track_stock: false, variants: [variant('v-1', 'S', '25.00', null, { option_values: {} })] })),
    })
    renderRoutes(routes, '/products/p-1')

    const summary = await screen.findByLabelText('At a glance')
    expect(summary).toHaveTextContent(/SKU\s*SKU-v-1/)
    expect(summary).not.toHaveTextContent('In stock')
  })

  it('keeps Archive and Delete permanently in the More actions menu', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(owner()), ...catalog, 'GET /products/p-1': ok(shirt()) })
    renderRoutes(routes, '/products/p-1')

    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent?.trim())).toEqual(['Copy', 'Archive', 'Delete permanently'])
    // Only Print labels and Save stay out in the header.
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument()
  })

  it('saves the details with Ctrl+S, and does nothing while nothing changed', async () => {
    const user = userEvent.setup()
    const sent: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(owner()),
      ...catalog,
      'GET /products/p-1': ok(shirt()),
      'PUT /products/p-1': (init) => {
        sent.push(JSON.parse(String(init.body)))
        return ok(shirt({ name: 'Polo Shirt Blue' }))
      },
    })
    renderRoutes(routes, '/products/p-1')

    const name = await screen.findByLabelText('Name')
    // The browser's "Save page" never opens, even with nothing to save.
    expect(fireEvent.keyDown(name, { key: 's', code: 'KeyS', ctrlKey: true })).toBe(false)
    await new Promise((r) => setTimeout(r, 50))
    expect(sent).toHaveLength(0)

    await user.type(name, ' Blue')
    fireEvent.keyDown(name, { key: 's', code: 'KeyS', ctrlKey: true })
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ name: 'Polo Shirt Blue' })
  })
})
