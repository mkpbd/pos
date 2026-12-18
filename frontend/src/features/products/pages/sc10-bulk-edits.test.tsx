import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { branchesWithStores, catalogManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** SC10: bulk product edits from the products list and a selling price per pack (carton). */

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: toastSuccess, error: vi.fn(), message: vi.fn() }) }
})
beforeEach(() => {
  toastSuccess.mockReset()
})

const unit = { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }
const catalog = {
  'GET /categories': ok([
    { id: 'c-1', parent_id: null, name: 'Drinks', description: null, sort_order: 0, is_active: true },
    { id: 'c-2', parent_id: null, name: 'Snacks', description: null, sort_order: 1, is_active: true },
  ]),
  'GET /brands': ok([]),
  'GET /units': ok([{ ...unit, base_unit_id: null, conversion_factor: null, is_active: true }]),
  'GET /tax-rates': ok([{ id: 't-1', name: 'VAT 15%', rate: '15.00', is_inclusive: false, is_active: true }]),
  'GET /attributes': ok([]),
  'GET /branches': ok(branchesWithStores(), { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }),
}

const product = (id: string, name: string, variant: Partial<Product['variants'][number]> = {}): Product => ({
  id, name, description: null, type: 'standard', category: { id: 'c-1', name: 'Drinks' }, brand: null, unit, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true, archived_at: null,
  variants: [{ id: `v-${id}`, sku: `SKU-${id}`, name: null, option_values: {}, purchase_price: '18.50', selling_price: '25.00', wholesale_price: '22.00', reorder_level: '0.000', barcodes: ['96385074'], is_active: true, ...variant }],
  images: [],
})

describe('SC10 bulk product edits and pack prices', () => {
  it('edits the chosen products at once: category, tax rate and a rounded price change', async () => {
    const user = userEvent.setup()
    let body: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products': ok([product('p-1', 'Mango Juice'), product('p-2', 'Apple Juice'), product('p-3', 'Chips')], { pagination: { current_page: 1, per_page: 25, total: 3, last_page: 1 } }),
      'POST /products/bulk': (init) => {
        body = JSON.parse(String(init.body))
        return ok({ products: 2, variants: 2 })
      },
    })
    renderRoutes(routes, '/products')

    await user.click(await screen.findByRole('checkbox', { name: 'Select Mango Juice' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Apple Juice' }))
    const bar = screen.getByRole('region', { name: 'Bulk actions' })
    expect(bar).toHaveTextContent('2 selected')
    await user.click(within(bar).getByRole('button', { name: 'Edit selected' }))

    const dialog = await screen.findByRole('dialog', { name: 'Edit 2 products' })
    // Nothing switched on → refused client-side.
    await user.click(within(dialog).getByRole('button', { name: 'Apply to 2 products' }))
    expect(within(dialog).getByText('Switch on at least one change.')).toBeInTheDocument()
    expect(body).toBeUndefined()

    await user.click(within(dialog).getByRole('checkbox', { name: 'Main category' }))
    await user.click(within(dialog).getByRole('combobox', { name: 'Main category' }))
    await user.click(await screen.findByRole('option', { name: 'Snacks' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Tax rate' }))
    await user.click(within(dialog).getByRole('combobox', { name: 'Tax rate' }))
    await user.click(await screen.findByRole('option', { name: 'VAT 15% (15.00%)' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Price change' }))
    await user.type(within(dialog).getByLabelText('Value'), '10')
    await user.click(within(dialog).getByRole('combobox', { name: 'Round to' }))
    await user.click(await screen.findByRole('option', { name: 'Nearest 1.00' }))
    await user.click(within(dialog).getByRole('button', { name: 'Apply to 2 products' }))

    await waitFor(() => expect(body).toBeDefined())
    expect(body).toEqual({
      product_ids: ['p-1', 'p-2'],
      changes: { category_id: 'c-2', tax_rate_id: 't-1', price: { field: 'selling_price', mode: 'percent', value: '10', round: '1.00' } },
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toastSuccess).toHaveBeenCalledWith('2 products updated (2 variants).')
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).not.toBeInTheDocument()
  })

  it('switches one product between active and inactive from its status, after asking', async () => {
    const user = userEvent.setup()
    const bodies: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products': ok([product('p-1', 'Mango Juice'), { ...product('p-2', 'Chips'), is_active: false }], { pagination: { current_page: 1, per_page: 25, total: 2, last_page: 1 } }),
      'POST /products/bulk': (init) => {
        bodies.push(JSON.parse(String(init.body)))
        return ok({ products: 1, variants: 0 })
      },
    })
    renderRoutes(routes, '/products')

    // Cancel changes nothing.
    await user.click(await screen.findByRole('button', { name: 'Mango Juice: Active. Click to change' }))
    let dialog = await screen.findByRole('alertdialog', { name: 'Deactivate Mango Juice?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(bodies).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Mango Juice: Active. Click to change' }))
    dialog = await screen.findByRole('alertdialog', { name: 'Deactivate Mango Juice?' })
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Mango Juice is now inactive.'))
    expect(bodies).toEqual([{ product_ids: ['p-1'], changes: { is_active: false } }])

    await user.click(screen.getByRole('button', { name: 'Chips: Inactive. Click to change' }))
    dialog = await screen.findByRole('alertdialog', { name: 'Activate Chips?' })
    await user.click(within(dialog).getByRole('button', { name: 'Activate' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Chips is now active.'))
    expect(bodies[1]).toEqual({ product_ids: ['p-2'], changes: { is_active: true } })
  })

  it('adds the chosen products to several categories', async () => {
    const user = userEvent.setup()
    let body: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products': ok([product('p-1', 'Mango Juice')], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
      'POST /products/bulk': (init) => {
        body = JSON.parse(String(init.body))
        return ok({ products: 1, variants: 0 })
      },
    })
    renderRoutes(routes, '/products')

    await user.click(await screen.findByRole('checkbox', { name: 'Select Mango Juice' }))
    await user.click(screen.getByRole('button', { name: 'Edit selected' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit 1 products' })
    const picker = within(dialog).getByRole('combobox', { name: 'Add to categories' })
    expect(picker).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Add to categories' }))
    await user.click(within(dialog).getByRole('button', { name: 'Apply to 1 products' }))
    expect(within(dialog).getByText('Choose at least one category to add.')).toBeInTheDocument()

    await user.click(picker)
    await user.click(await screen.findByRole('option', { name: 'Drinks' }))
    await user.click(await screen.findByRole('option', { name: 'Snacks' }))
    await user.keyboard('{Escape}')
    // Only the list closes, and none of these is "the main one".
    const chosen = await screen.findByRole('list', { name: 'Chosen categories' })
    expect(within(chosen).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Drinks', 'Snacks'])
    expect(within(chosen).queryByRole('button', { name: /the main category/ })).not.toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog', { name: 'Edit 1 products' })).getByRole('button', { name: 'Apply to 1 products' }))
    await waitFor(() => expect(body).toEqual({ product_ids: ['p-1'], changes: { add_category_ids: ['c-1', 'c-2'] } }))
  })

  it('shows the server refusal for a price move that would go to zero', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products': ok([product('p-1', 'Mango Juice')], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
      'POST /products/bulk': fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', { 'changes.price.value': ['Mango Juice (SKU-p-1) would go to -3.00; a selling price must stay above zero.'] }),
    })
    renderRoutes(routes, '/products')

    await user.click(await screen.findByRole('checkbox', { name: 'Select Mango Juice' }))
    await user.click(screen.getByRole('button', { name: 'Edit selected' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit 1 products' })
    await user.click(within(dialog).getByRole('checkbox', { name: 'Price change' }))
    await user.click(within(dialog).getByRole('combobox', { name: 'How' }))
    await user.click(await screen.findByRole('option', { name: 'Change by amount' }))
    await user.type(within(dialog).getByLabelText('Value'), '-28')
    await user.click(within(dialog).getByRole('button', { name: 'Apply to 1 products' }))

    expect(await within(dialog).findByText(/would go to -3.00/)).toBeInTheDocument()
  })

  it('saves a selling price per pack and shows it again', async () => {
    const user = userEvent.setup()
    let body: { variants: Record<string, unknown>[] } | undefined
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      ...catalog,
      'GET /products/p-1': ok(product('p-1', 'Mango Juice', { packs: [{ barcode: '1234567890128', units: '24.000', pack_name: 'Carton', price: null }] })),
      'PUT /products/p-1/variants': (init) => {
        body = JSON.parse(String(init.body))
        return ok(product('p-1', 'Mango Juice', { packs: [{ barcode: '1234567890128', units: '24.000', pack_name: 'Carton', price: '570.00' }] }))
      },
    })
    renderRoutes(routes, '/products/p-1')

    await user.click(await screen.findByRole('button', { name: 'Packs and prices of Default' }))
    const panel = screen.getByRole('group', { name: 'Packs and prices of Default' })
    const price = within(panel).getByLabelText('Price of pack 1')
    expect(price).toHaveValue('')
    await user.type(price, '570')

    await user.click(screen.getByRole('button', { name: 'Save variants' }))
    await waitFor(() => expect(body).toBeDefined())
    expect(body?.variants[0]).toMatchObject({
      id: 'v-p-1',
      barcodes: ['96385074', { barcode: '1234567890128', units: '24', pack_name: 'Carton', price: '570' }],
    })
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Variants saved.'))
    await waitFor(() => expect(screen.getByLabelText('Price of pack 1')).toHaveValue('570.00'))
  })
})
