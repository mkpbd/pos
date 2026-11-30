import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { KitComponentsCard } from '@/features/products/components/kit-components-card'
import { CATALOG_MANAGER_PERMISSIONS, makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* SC9 §4.1: the Kit components card on the product page — list, cost visibility, edit payload, "Used in N kits". */

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: toastSuccess, error: vi.fn(), message: vi.fn() }) }
})
beforeEach(() => {
  toastSuccess.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})

const catalog = {
  'GET /categories': ok([]),
  'GET /brands': ok([]),
  'GET /units': ok([{ id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true }]),
  'GET /tax-rates': ok([]),
}

const unit = { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }
const variant = (id: string, sku: string, extra: Record<string, unknown> = {}) => ({
  id, sku, name: null, option_values: {}, purchase_price: '0.00', selling_price: '100.00', wholesale_price: null, reorder_level: '0.000', barcodes: [], is_active: true, ...extra,
})
const product = (id: string, name: string, v: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id, name, description: null, type: 'standard', category: null, brand: null, unit, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true, archived_at: null, images: [], variants: [v], ...extra,
})

const giftPack = product('p-kit', 'Eid Gift Pack', variant('v-kit', 'GIFT-EID', { is_kit: true, used_in_kits_count: 0 }))
const dates = product('p-2', 'Dates 500g', variant('v-dates', 'DATES-500'))
const box = product('p-3', 'Gift box', variant('v-box', 'BOX-1'))
const phone = product('p-4', 'Phone', variant('v-phone', 'PHONE-1'), { track_serials: true })

const components = (withCost: boolean) => ({
  components: [
    { component_variant_id: 'v-dates', product_name: 'Dates 500g', variant_name: null, sku: 'DATES-500', quantity: '2.000', unit: 'pcs', ...(withCost ? { average_cost: '120.0000' } : {}) },
    { component_variant_id: 'v-box', product_name: 'Gift box', variant_name: null, sku: 'BOX-1', quantity: '1.000', unit: 'pcs', ...(withCost ? { average_cost: '35.5000' } : {}) },
  ],
  kit_cost_estimate: withCost ? '275.50' : null,
})

const card = async () => (await screen.findByText('Kit components')).closest('[data-slot=card]') as HTMLElement

describe('Product page — kit components (SC9)', () => {
  it('lists components with costs and edits the set: change, remove, add via the picker, save payload', async () => {
    const user = userEvent.setup()
    let put: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: CATALOG_MANAGER_PERMISSIONS })),
      ...catalog,
      'GET /products/p-kit': ok(giftPack),
      'GET /products/variants/v-kit/components': ok(components(true)),
      'GET /products': ok([giftPack, dates, box, phone, product('p-5', 'Ghee 1kg', variant('v-ghee', 'GHEE-1'))]),
      'PUT /products/variants/v-kit/components': (init) => {
        put = JSON.parse(String(init.body))
        return ok(components(true))
      },
    })
    renderRoutes(routes, '/products/p-kit')

    const section = await card()
    const table = await within(section).findByRole('table', { name: 'Kit components' })
    expect(within(table).getByRole('row', { name: /Dates 500g/ })).toHaveTextContent('BDT 120.0000')
    expect(within(section).getByTestId('kit-cost-estimate')).toHaveTextContent('BDT 275.50')
    const save = within(section).getByRole('button', { name: 'Save components' })
    expect(save).toBeDisabled()

    await user.clear(within(section).getByLabelText('Quantity of Dates 500g'))
    expect(save).toBeDisabled()
    expect(within(section).getByText(/Enter a quantity above zero/)).toBeInTheDocument()
    await user.type(within(section).getByLabelText('Quantity of Dates 500g'), '3')
    await user.click(within(section).getByRole('button', { name: 'Remove Gift box' }))

    // The picker leaves out the kit itself, other kits, serial products and components already listed.
    await user.click(within(section).getByRole('combobox', { name: 'Add component' }))
    await user.type(screen.getByPlaceholderText('Name, SKU or barcode'), 'g')
    expect(await screen.findByRole('option', { name: /Ghee 1kg/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Eid Gift Pack/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Phone/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Dates 500g/ })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Gift box/ })).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: /Ghee 1kg/ }))
    await user.clear(within(section).getByLabelText('Quantity of Ghee 1kg'))
    await user.type(within(section).getByLabelText('Quantity of Ghee 1kg'), '0.5')

    await user.click(save)
    await waitFor(() => expect(put).toEqual({ components: [{ variant_id: 'v-dates', quantity: '3' }, { variant_id: 'v-ghee', quantity: '0.5' }] }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Kit components saved.'))
  })

  it('shows the server refusal (nesting) and sends an empty list to remove the bill of materials', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    let refuse = true
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: CATALOG_MANAGER_PERMISSIONS })),
      ...catalog,
      'GET /products/p-kit': ok(giftPack),
      'GET /products/variants/v-kit/components': ok(components(true)),
      'PUT /products/variants/v-kit/components': (init) => {
        bodies.push(JSON.parse(String(init.body)))
        if (refuse) {
          refuse = false
          return fail(422, 'KIT_NESTED', 'A component cannot itself be a kit.')
        }
        return ok({ components: [], kit_cost_estimate: null })
      },
    })
    renderRoutes(routes, '/products/p-kit')

    const section = await card()
    await within(section).findByRole('table', { name: 'Kit components' })
    await user.click(within(section).getByRole('button', { name: 'Remove Dates 500g' }))
    await user.click(within(section).getByRole('button', { name: 'Remove Gift box' }))
    expect(within(section).getByText(/saving makes this an ordinary product again/)).toBeInTheDocument()
    await user.click(within(section).getByRole('button', { name: 'Save components' }))
    expect(await within(section).findByRole('alert')).toHaveTextContent('A component cannot itself be a kit.')

    await user.click(within(section).getByRole('button', { name: 'Save components' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Kit components removed.'))
    expect(bodies).toEqual([{ components: [] }, { components: [] }])
  })

  it('is read-only without products.manage and shows no costs when the server leaves them out (no products.view_cost)', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'products.view'] })),
      ...catalog,
      'GET /products/variants/v-kit/components': ok(components(false)),
    })
    // The product page itself needs products.manage, so render the card alone.
    renderRoutes([{ path: '/', element: <KitComponentsCard product={giftPack as unknown as Product} /> }])

    const section = await card()
    const table = await within(section).findByRole('table', { name: 'Kit components' })
    expect(within(table).getByRole('row', { name: /Dates 500g/ })).toHaveTextContent('2 pcs')
    expect(within(table).queryByText(/Avg. unit cost/)).not.toBeInTheDocument()
    expect(within(section).queryByTestId('kit-cost-estimate')).not.toBeInTheDocument()
    expect(within(section).queryByRole('button', { name: 'Save components' })).not.toBeInTheDocument()
    expect(within(section).queryByLabelText('Quantity of Dates 500g')).not.toBeInTheDocument()
  })

  it('shows "Used in N kits" on a component and does not offer components for it', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: CATALOG_MANAGER_PERMISSIONS })),
      ...catalog,
      'GET /products/p-2': ok(product('p-2', 'Dates 500g', variant('v-dates', 'DATES-500', { is_kit: false, used_in_kits_count: 3 }))),
      'GET /products/variants/v-dates/components': ok({ components: [], kit_cost_estimate: null }),
    })
    renderRoutes(routes, '/products/p-2')

    const section = await card()
    expect(within(section).getByTestId('used-in-kits')).toHaveTextContent('Used in 3 kits')
    expect(await within(section).findByText(/can't have components of its own/)).toBeInTheDocument()
    expect(within(section).queryByRole('combobox', { name: 'Add component' })).not.toBeInTheDocument()
  })

  it('is not shown for serial-tracked or service products', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: CATALOG_MANAGER_PERMISSIONS })),
      ...catalog,
      'GET /products/p-4': ok(phone),
    })
    renderRoutes(routes, '/products/p-4')
    expect(await screen.findByDisplayValue('Phone')).toBeInTheDocument()
    expect(screen.queryByText('Kit components')).not.toBeInTheDocument()
  })
})
