import { expect, test, type Page } from '@playwright/test'

/**
 * UX3 / MC2 against a mocked API (desktop and phone): a new product with opening stock and an
 * in-store barcode, then "Create & add another"; bulk edit adds products to categories. The
 * real-backend version is the UX3 test of integration.spec.ts.
 */

const envelope = (data: unknown, meta: Record<string, unknown> = {}) => ({ success: true, data, meta: { request_id: 'e2e', ...meta } })
const page1 = (items: unknown[]) => envelope(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

const me = {
  user: { id: 'u-1', name: 'Rina Owner', email: 'rina@corner.test', phone: null, is_platform_admin: false, last_login_at: null },
  organization: { id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active' },
  roles: [{ id: 'r-1', name: 'Store Manager', system_key: null }],
  permissions: ['branches.view', 'products.view', 'products.manage', 'products.view_cost', 'categories.manage', 'brands.manage', 'units.manage', 'inventory.view', 'inventory.adjust'],
  branches: [{ id: 'b-1', code: 'MAIN', name: 'Main Branch', is_active: true }],
}
const unit = { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }
const categories = [
  { id: 'c-1', parent_id: null, name: 'Drinks', description: null, sort_order: 0, is_active: true },
  { id: 'c-2', parent_id: null, name: 'Eid offers', description: null, sort_order: 1, is_active: true },
]
const product = (id: string, name: string, barcodes: string[] = []) => ({
  id, name, description: null, type: 'standard', category: { id: 'c-1', name: 'Drinks' }, extra_categories: [], brand: null, unit, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true, archived_at: null,
  variants: [{ id: `v-${id}`, sku: `SKU-${id}`, name: null, option_values: {}, purchase_price: '40.00', selling_price: '50.00', wholesale_price: null, reorder_level: '0.000', barcodes, is_active: true }],
  images: [],
})

async function mockShell(page: Page) {
  await page.route('**/sanctum/csrf-cookie', (route) => route.fulfill({ status: 204, headers: { 'Set-Cookie': 'XSRF-TOKEN=e2e; Path=/' } }))
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: envelope(me) }))
  await page.route('**/api/v1/notifications/unread-count', (route) => route.fulfill({ json: envelope({ count: 0 }) }))
  await page.route('**/api/v1/branches?*', (route) => route.fulfill({ json: page1([{ id: 'b-1', code: 'MAIN', name: 'Main Branch', email: null, phone: null, address: null, timezone: null, is_active: true, allow_negative_stock: false, created_at: '2026-10-01T00:00:00Z', stores: [{ id: 's-1', code: 'FLOOR', name: 'Shop floor', is_active: true }] }]) }))
  await page.route(/\/api\/v1\/categories(\?.*)?$/, (route) => route.fulfill({ json: envelope(categories) }))
  await page.route(/\/api\/v1\/brands(\?.*)?$/, (route) => route.fulfill({ json: envelope([]) }))
  await page.route(/\/api\/v1\/units(\?.*)?$/, (route) => route.fulfill({ json: envelope([{ ...unit, base_unit_id: null, conversion_factor: null, is_active: true }]) }))
  await page.route(/\/api\/v1\/tax-rates(\?.*)?$/, (route) => route.fulfill({ json: envelope([]) }))
  await page.route(/\/api\/v1\/attributes(\?.*)?$/, (route) => route.fulfill({ json: envelope([]) }))
}

async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(0)
}

test('creates a product with opening stock and a barcode, then starts the next one', async ({ page }) => {
  await mockShell(page)
  const calls: string[] = []
  const bodies: Record<string, unknown>[] = []
  await page.route('**/api/v1/products?*', (route) => route.fulfill({ json: page1([]) }))
  await page.route('**/api/v1/products', (route) => {
    bodies.push(route.request().postDataJSON())
    calls.push('product')
    return route.fulfill({ status: 201, json: envelope(product(`p-${bodies.length}`, String(bodies.at(-1)!.name))) })
  })
  await page.route('**/api/v1/products/barcodes/generate', (route) => {
    calls.push('barcode')
    return route.fulfill({ json: envelope([{ variant_id: 'v-p-1', barcode: '2000000000015', generated: true }]) })
  })
  await page.route('**/api/v1/inventory/adjustments', (route) => {
    calls.push(`stock ${JSON.stringify(route.request().postDataJSON())}`)
    return route.fulfill({ status: 201, json: envelope({ id: 'adj-1', number: 'ADJ-000001' }) })
  })

  await page.goto('/admin/products/new')
  await page.getByLabel('Name', { exact: true }).fill('Tulsi Tea')
  await expect(page.getByRole('combobox', { name: 'Unit', exact: true })).toHaveText('Piece (pcs)')
  await page.getByLabel('Cost price').fill('40')
  await page.getByLabel('Profit %').fill('25')
  await expect(page.getByLabel('Selling price')).toHaveValue('50.00')
  await page.getByRole('switch', { name: 'Make a barcode' }).click()
  await page.getByLabel('Quantity in stock').fill('5')
  // The only store is chosen already.
  await expect(page.getByRole('combobox', { name: 'In store' })).toContainText('Shop floor')
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'Create & add another' }).click()

  await expect(page.getByText('Tulsi Tea created.')).toBeVisible()
  expect(calls).toEqual(['product', 'barcode', `stock ${JSON.stringify({ store_id: 's-1', reason: 'opening', note: 'New product', lines: [{ variant_id: 'v-p-1', quantity: '5' }] })}`])
  await expect(page).toHaveURL(/\/admin\/products\/new$/)
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Selling price')).toHaveValue('')
  expect(bodies[0]).toMatchObject({ name: 'Tulsi Tea', unit_id: 'u-pcs', variants: [{ purchase_price: '40', selling_price: '50.00', barcodes: [] }] })
})

test('adds the chosen products to two more categories', async ({ page }) => {
  await mockShell(page)
  let body: unknown
  await page.route('**/api/v1/products?*', (route) => route.fulfill({ json: page1([product('p-1', 'Tulsi Tea'), product('p-2', 'Green Tea')]) }))
  await page.route('**/api/v1/products/bulk', (route) => {
    body = route.request().postDataJSON()
    return route.fulfill({ json: envelope({ products: 2, variants: 0 }) })
  })

  await page.goto('/admin/products')
  await page.getByRole('checkbox', { name: 'Select Tulsi Tea' }).click()
  await page.getByRole('checkbox', { name: 'Select Green Tea' }).click()
  await page.getByRole('button', { name: 'Edit selected' }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit 2 products' })
  await dialog.getByRole('checkbox', { name: 'Add to categories' }).click()
  await dialog.getByRole('combobox', { name: 'Add to categories' }).click()
  await page.getByRole('option', { name: 'Drinks' }).click()
  await page.getByRole('option', { name: 'Eid offers' }).click()
  await page.keyboard.press('Escape')
  await expect(dialog.getByRole('list', { name: 'Chosen categories' }).getByRole('listitem')).toHaveText(['Drinks', 'Eid offers'])
  expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
  await dialog.getByRole('button', { name: 'Apply to 2 products' }).click()
  await expect(page.getByText('2 products updated (0 variants).')).toBeVisible()
  expect(body).toEqual({ product_ids: ['p-1', 'p-2'], changes: { add_category_ids: ['c-1', 'c-2'] } })
})
