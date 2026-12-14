import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { branchesWithStores, CATALOG_MANAGER_PERMISSIONS, makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** ST3: bulk stock entry in the variant grid — "Same for all", "Set to counted", toolbar Adjust stock. */

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: toastSuccess, error: vi.fn(), message: vi.fn() }) }
})

beforeEach(() => toastSuccess.mockReset())
afterEach(() => resetAdminLocale())

const stockKeeper = (adjust = true) => makeCurrentUser({ permissions: [...CATALOG_MANAGER_PERMISSIONS, 'inventory.view', ...(adjust ? ['inventory.adjust'] : [])] })

const at = (quantity: string) => ({ total: quantity, by_store: [{ store_id: 's-1', branch_id: 'b-1', quantity }] })
const variant = (id: string, size: string, quantity: string) => ({
  id, sku: `POLO-${size}`, name: null, option_values: { Size: size }, purchase_price: '80.00', selling_price: '450.00', wholesale_price: null, reorder_level: '0.000', barcodes: [], is_active: true,
  stock: at(quantity),
})
const polo = (overrides: Partial<Product> = {}): Product => ({
  id: 'p-1', name: 'Polo Shirt', description: null, type: 'standard', category: null, brand: null,
  unit: { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
  track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, is_active: true, archived_at: null, images: [],
  options: [{ name: 'Size', values: ['S', 'M', 'L'] }],
  variants: [variant('v-s', 'S', '4.000'), variant('v-m', 'M', '2.000'), variant('v-l', 'L', '0.000')],
  ...overrides,
})

function mockProduct(product: Product, adjust = true, post?: (body: Record<string, unknown>) => ReturnType<typeof ok>) {
  const sent: Record<string, unknown>[] = []
  mockApi({
    'GET /auth/me': ok(stockKeeper(adjust)),
    'GET /categories': ok([]),
    'GET /brands': ok([]),
    'GET /units': ok([{ id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true }]),
    'GET /tax-rates': ok([]),
    'GET /attributes': ok([]),
    'GET /branches': ok(branchesWithStores(), { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }),
    'GET /products/p-1': ok(product),
    'GET /products/p-1/back-in-stock-requests': ok([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
    'POST /inventory/adjustments': (init) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      sent.push(body)
      return post ? post(body) : ok({ id: 'adj-1', number: 'ADJ-000009' })
    },
  })
  return sent
}

async function openFromToolbar(user: ReturnType<typeof userEvent.setup>, store = 'Shop floor (FLOOR)') {
  await screen.findByRole('table', { name: 'Variant grid' })
  await user.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Adjust stock' }))
  const dialog = await screen.findByRole('dialog', { name: 'Adjust stock' })
  await user.click(within(dialog).getByRole('combobox', { name: 'Store for the stock change' }))
  await user.click(await screen.findByRole('option', { name: store }))
  return dialog
}

describe('Variant grid bulk stock (ST3)', () => {
  it('opens the dialog for all saved variants from the toolbar and fills every line with "Same for all"', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')

    const dialog = await openFromToolbar(user)
    expect(within(dialog).getByLabelText(/^Add to S/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Add to M/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Add to L/)).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('Same for all'), '5')
    await user.click(within(dialog).getByRole('button', { name: 'Apply to all' }))
    expect(within(dialog).getByLabelText(/^Add to S/)).toHaveValue('5')
    expect(within(dialog).getByLabelText(/^Add to L/)).toHaveValue('5')
    // Lines stay editable afterwards.
    await user.clear(within(dialog).getByLabelText(/^Add to M/))
    await user.type(within(dialog).getByLabelText(/^Add to M/), '2')
    await user.click(within(dialog).getByRole('button', { name: 'Add stock' }))

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Stock updated (adjustment ADJ-000009).'))
    expect(sent[0]).toEqual({
      store_id: 's-1', reason: 'correction', note: 'Variant grid',
      lines: [{ variant_id: 'v-s', quantity: '5' }, { variant_id: 'v-m', quantity: '2' }, { variant_id: 'v-l', quantity: '5' }],
    })
  })

  it('sets stock to the counted quantity: reason count, counted_quantity only, expected change per line, 0 allowed', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')

    const dialog = await openFromToolbar(user)
    await user.click(within(dialog).getByRole('radio', { name: 'Set to counted' }))
    expect(within(dialog).queryByRole('combobox', { name: 'Reason' })).not.toBeInTheDocument()
    expect(within(dialog).getByText(/server works out the final change/)).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText(/^Counted S/), '7')
    await user.type(within(dialog).getByLabelText(/^Counted M/), '0')
    await user.type(within(dialog).getByLabelText(/^Counted L/), '0')
    expect(within(dialog).getByText('Change: +3')).toBeInTheDocument()
    expect(within(dialog).getByText('Change: −2')).toBeInTheDocument()
    expect(within(dialog).getByText('No change')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Set to counted' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({
      store_id: 's-1', reason: 'count', note: 'Variant grid',
      lines: [{ variant_id: 'v-s', counted_quantity: '7' }, { variant_id: 'v-m', counted_quantity: '0' }, { variant_id: 'v-l', counted_quantity: '0' }],
    })
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Stock updated (adjustment ADJ-000009).'))
  })

  it('maps server errors back to their line', async () => {
    const user = userEvent.setup()
    mockProduct(polo(), true, () => fail(422, 'VALIDATION_FAILED', 'Invalid', { 'lines.1.counted_quantity': ['Enter the counted quantity: zero or more, with up to 3 decimals.'] }))
    renderRoutes(routes, '/products/p-1')

    const dialog = await openFromToolbar(user)
    await user.click(within(dialog).getByRole('radio', { name: 'Set to counted' }))
    // Line S is left empty (skipped), so server line 1 is L.
    await user.type(within(dialog).getByLabelText(/^Counted M/), '1')
    await user.type(within(dialog).getByLabelText(/^Counted L/), '3')
    await user.click(within(dialog).getByRole('button', { name: 'Set to counted' }))

    expect(await within(dialog).findByText('Enter the counted quantity: zero or more, with up to 3 decimals.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Counted L/)).toHaveAttribute('aria-invalid', 'true')
    expect(within(dialog).getByLabelText(/^Counted M/)).not.toHaveAttribute('aria-invalid')
  })

  it('offers "Set stock (counted)" in the bulk action list for the selected rows (SC10b)', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })

    await user.click(screen.getByRole('checkbox', { name: 'Select S' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select L' }))
    const bulk = screen.getByRole('region', { name: 'Bulk edit' })
    await user.click(within(bulk).getByRole('combobox', { name: 'Bulk action' }))
    await user.click(await screen.findByRole('option', { name: 'Set stock (counted)' }))
    expect(within(bulk).queryByLabelText('Bulk value')).not.toBeInTheDocument()
    await user.click(within(bulk).getByRole('button', { name: 'Enter counted stock' }))

    const dialog = await screen.findByRole('dialog', { name: 'Adjust stock' })
    expect(within(dialog).getByRole('radio', { name: 'Set to counted' })).toBeChecked()
    expect(within(dialog).queryByLabelText(/^Counted M/)).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('combobox', { name: 'Store for the stock change' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    await user.type(within(dialog).getByLabelText(/^Counted S/), '6')
    await user.type(within(dialog).getByLabelText(/^Counted L/), '3')
    await user.click(within(dialog).getByRole('button', { name: 'Set to counted' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({
      store_id: 's-1', reason: 'count', note: 'Variant grid',
      lines: [{ variant_id: 'v-s', counted_quantity: '6' }, { variant_id: 'v-l', counted_quantity: '3' }],
    })
  })

  it('adds the same quantity to every selected variant from the bulk bar, with a total (SC10c)', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })

    await user.click(screen.getByRole('checkbox', { name: 'Select all variants' }))
    const bulk = screen.getByRole('region', { name: 'Bulk edit' })
    await user.click(within(bulk).getByRole('combobox', { name: 'Bulk action' }))
    await user.click(await screen.findByRole('option', { name: 'Add stock (each)' }))

    // Zero is no change: refused in the bar.
    await user.type(within(bulk).getByLabelText('Quantity for each selected variant'), '0')
    await user.click(within(bulk).getByRole('button', { name: 'Apply to 3' }))
    expect(within(bulk).getByText('A quantity above zero.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.clear(within(bulk).getByLabelText('Quantity for each selected variant'))
    await user.type(within(bulk).getByLabelText('Quantity for each selected variant'), '2')
    await user.click(within(bulk).getByRole('button', { name: 'Apply to 3' }))

    const dialog = await screen.findByRole('dialog', { name: 'Adjust stock' })
    expect(within(dialog).getByRole('radio', { name: 'Add stock' })).toBeChecked()
    expect(within(dialog).getByLabelText(/^Add to S/)).toHaveValue('2')
    expect(within(dialog).getByLabelText(/^Add to M/)).toHaveValue('2')
    expect(within(dialog).getByLabelText(/^Add to L/)).toHaveValue('2')
    expect(within(dialog).getByTestId('adjust-total')).toHaveTextContent('Total: 6')
    await user.click(within(dialog).getByRole('combobox', { name: 'Store for the stock change' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    await user.click(within(dialog).getByRole('button', { name: 'Add stock' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({
      store_id: 's-1', reason: 'correction', note: 'Variant grid',
      lines: [{ variant_id: 'v-s', quantity: '2' }, { variant_id: 'v-m', quantity: '2' }, { variant_id: 'v-l', quantity: '2' }],
    })
  })

  it('sets every selected variant to the counted quantity typed in the bulk bar (SC10c)', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })

    await user.click(screen.getByRole('checkbox', { name: 'Select S' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select M' }))
    const bulk = screen.getByRole('region', { name: 'Bulk edit' })
    await user.click(within(bulk).getByRole('combobox', { name: 'Bulk action' }))
    await user.click(await screen.findByRole('option', { name: 'Set stock (counted)' }))
    await user.type(within(bulk).getByLabelText('Quantity for each selected variant'), '2')
    await user.click(within(bulk).getByRole('button', { name: 'Apply to 2' }))

    const dialog = await screen.findByRole('dialog', { name: 'Adjust stock' })
    expect(within(dialog).getByRole('radio', { name: 'Set to counted' })).toBeChecked()
    expect(within(dialog).getByLabelText(/^Counted S/)).toHaveValue('2')
    expect(within(dialog).getByLabelText(/^Counted M/)).toHaveValue('2')
    await user.click(within(dialog).getByRole('combobox', { name: 'Store for the stock change' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    await user.click(within(dialog).getByRole('button', { name: 'Set to counted' }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({
      store_id: 's-1', reason: 'count', note: 'Variant grid',
      lines: [{ variant_id: 'v-s', counted_quantity: '2' }, { variant_id: 'v-m', counted_quantity: '2' }],
    })
  })

  it('leaves "Set stock (counted)" out without inventory.adjust', async () => {
    const user = userEvent.setup()
    mockProduct(polo(), false)
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    await user.click(screen.getByRole('checkbox', { name: 'Select S' }))
    await user.click(within(screen.getByRole('region', { name: 'Bulk edit' })).getByRole('combobox', { name: 'Bulk action' }))
    expect(await screen.findByRole('option', { name: 'Set wholesale price' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Set stock (counted)' })).not.toBeInTheDocument()
  })

  it('hides the toolbar button for batch or serial products and without inventory.adjust', async () => {
    mockProduct(polo({ track_batches: true }))
    const first = renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    expect(within(screen.getByRole('toolbar')).queryByRole('button', { name: 'Adjust stock' })).not.toBeInTheDocument()
    first.unmount()

    mockProduct(polo({ track_serials: true }))
    const second = renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    expect(within(screen.getByRole('toolbar')).queryByRole('button', { name: 'Adjust stock' })).not.toBeInTheDocument()
    second.unmount()

    mockProduct(polo(), false)
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    expect(within(screen.getByRole('toolbar')).queryByRole('button', { name: 'Adjust stock' })).not.toBeInTheDocument()
  })

  it('shows the bulk stock labels in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockProduct(polo())
    renderRoutes(routes, '/products/p-1')

    await screen.findByRole('table', { name: 'ভ্যারিয়েন্ট গ্রিড' })
    await user.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'স্টক সমন্বয়' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('সবগুলোতে একই')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'সবগুলোতে বসান' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('radio', { name: 'গুনে পাওয়া পরিমাণ সেট করুন' }))
    expect(within(dialog).getByLabelText(/S গুনে পাওয়া গেছে/)).toBeInTheDocument()
  })
})
