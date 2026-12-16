import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { CATALOG_MANAGER_PERMISSIONS, makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2b: the products list and the product page (details, variant grid, images, kit components) in Bangla. */

const manager = () => makeCurrentUser({ permissions: CATALOG_MANAGER_PERMISSIONS })
const unit = { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }
const variant = (id: string, sku: string, size: string, price: string) => ({
  id, sku, name: null, option_values: { Size: size }, purchase_price: '80.00', selling_price: price, wholesale_price: null, reorder_level: '0.000', barcodes: [], is_active: true,
})
const shirt = {
  id: 'p-1', name: 'Polo Shirt', description: null, type: 'standard', category: { id: 'c-1', name: 'Clothing' }, brand: null, unit, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, is_active: true, archived_at: null, images: [],
  options: [{ name: 'Size', values: ['S', 'M'] }],
  variants: [variant('v-s', 'POLO-S', 'S', '450.00'), variant('v-m', 'POLO-M', 'M', '1250.00')],
}
const catalog = {
  'GET /categories': ok([{ id: 'c-1', parent_id: null, name: 'Clothing', description: null, sort_order: 0, is_active: true }]),
  'GET /brands': ok([]),
  'GET /units': ok([{ ...unit, base_unit_id: null, conversion_factor: null, is_active: true }]),
  'GET /tax-rates': ok([]),
  'GET /attributes': ok([]),
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('Products in Bangla (BN2b)', () => {
  it('lists products with Bangla headers, statuses and ৳ prices', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(manager()),
      ...catalog,
      'GET /products': ok([shirt], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
    })
    renderRoutes(routes, '/products')

    expect(await screen.findByRole('heading', { name: 'পণ্য' })).toBeInTheDocument()
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'ক্যাটাগরি' })).toBeInTheDocument()
    expect(within(table).getByText('৳450.00 – 1,250.00')).toBeInTheDocument()
    expect(within(table).getByText('চালু')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /নতুন পণ্য/ })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows the product page in Bangla and a refused kit in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      ...catalog,
      'GET /branches': ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }),
      'GET /products/p-1': ok(shirt),
      'GET /products/variants/v-s/components': ok({ components: [], kit_cost_estimate: null }),
      'GET /products': ok([shirt, { ...shirt, id: 'p-2', name: 'Gift Box', options: null, variants: [{ ...variant('v-box', 'BOX-1', 'S', '35.00'), option_values: {} }] }]),
      'PUT /products/variants/v-s/components': fail(422, 'KIT_NESTED', 'A kit cannot be a component of another kit.'),
    })
    renderRoutes(routes, '/products/p-1')

    const grid = await screen.findByRole('region', { name: 'ভ্যারিয়েন্ট, দাম ও স্টক' })
    expect(within(grid).getByRole('columnheader', { name: 'বিক্রয়মূল্য' })).toBeInTheDocument()
    expect(within(grid).getByLabelText('S-এর বিক্রয়মূল্য')).toHaveValue('450.00')
    expect(within(grid).getByRole('button', { name: /2টি ভ্যারিয়েন্ট তৈরি করুন/ })).toBeInTheDocument()
    const details = screen.getByLabelText('নাম').closest('form') as HTMLElement
    expect(screen.getByRole('button', { name: 'তথ্য সেভ করুন' })).toHaveAttribute('form', details.id)
    const menu = screen.getByRole('navigation', { name: 'এই পণ্যের অংশগুলো' })
    expect(within(details).getByLabelText('নাম')).toHaveValue('Polo Shirt')
    const kit = (await screen.findByText('কিটের উপকরণ')).closest('[data-slot=card]') as HTMLElement
    expect(await within(kit).findByText(/এখনো কিট নয়/)).toBeInTheDocument()
    const images = screen.getByText('ছবি', { selector: '[data-slot=card-title]' }).closest('[data-slot=card]') as HTMLElement
    for (const part of [details, grid, kit, images, menu]) expect(englishLeftovers(screenText(part))).toEqual([])

    await user.click(within(kit).getByRole('combobox', { name: 'উপকরণ যোগ করুন' }))
    await user.type(screen.getByPlaceholderText('নাম, SKU বা বারকোড'), 'g')
    await user.click(await screen.findByRole('option', { name: /Gift Box/ }))
    await user.click(within(kit).getByRole('button', { name: 'উপকরণ সেভ করুন' }))
    expect(await within(kit).findByRole('alert')).toHaveTextContent(bn['errors.KIT_NESTED'])
  })
})
