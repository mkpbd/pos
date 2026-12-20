import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Product } from '@/features/products/api'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { branchesWithStores, CATALOG_MANAGER_PERMISSIONS, makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** ST3: bulk stock entry in the variant grid — "Same for each", "Split equally", "Set to counted", toolbar Adjust stock. */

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

let branches = branchesWithStores()
afterEach(() => {
  branches = branchesWithStores()
})

function mockProduct(product: Product, adjust = true, post?: (body: Record<string, unknown>) => ReturnType<typeof ok>, put?: (body: Record<string, unknown>) => ReturnType<typeof ok>) {
  const sent: Record<string, unknown>[] = []
  mockApi({
    'GET /auth/me': ok(stockKeeper(adjust)),
    'GET /categories': ok([]),
    'GET /brands': ok([]),
    'GET /units': ok([{ id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true }]),
    'GET /tax-rates': ok([]),
    'GET /attributes': ok([]),
    'GET /branches': ok(branches, { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }),
    'GET /products/p-1': ok(product),
    'GET /products/p-1/back-in-stock-requests': ok([], { pagination: { current_page: 1, per_page: 25, total: 0, last_page: 1 } }),
    'PUT /products/p-1/variants': (init) => put?.(JSON.parse(String(init.body)) as Record<string, unknown>) ?? ok(product),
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
  it('opens the dialog for all saved variants from the toolbar and fills every line with "Same for each"', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')

    const dialog = await openFromToolbar(user)
    expect(within(dialog).getByLabelText(/^Add to S/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Add to M/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText(/^Add to L/)).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('Quantity'), '5')
    await user.click(within(dialog).getByRole('button', { name: 'Same for each' }))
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

  it('splits one total equally over the selected variants from the bulk bar (SC10d)', async () => {
    const user = userEvent.setup()
    const sizes = ['S', 'M', 'L', 'XL', 'XXL']
    const sent = mockProduct(polo({ options: [{ name: 'Size', values: sizes }], variants: sizes.map((s) => variant(`v-${s}`, s, '0.000')) }))
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })

    await user.click(screen.getByRole('checkbox', { name: 'Select all variants' }))
    const bulk = screen.getByRole('region', { name: 'Bulk edit' })
    await user.click(within(bulk).getByRole('combobox', { name: 'Bulk action' }))
    await user.click(await screen.findByRole('option', { name: 'Add stock (split total)' }))
    const total = within(bulk).getByLabelText('Total quantity to split equally')

    // Not enough for one each.
    await user.type(total, '4')
    await user.click(within(bulk).getByRole('button', { name: 'Apply to 5' }))
    expect(within(bulk).getByText('Too little to split: enter at least enough for 5 variants.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.clear(total)
    await user.type(total, '20')
    await user.click(within(bulk).getByRole('button', { name: 'Apply to 5' }))
    const dialog = await screen.findByRole('dialog', { name: 'Adjust stock' })
    for (const s of sizes) expect(within(dialog).getByLabelText(new RegExp(`^Add to ${s}(?![A-Z])`))).toHaveValue('4')
    expect(within(dialog).getByTestId('adjust-total')).toHaveTextContent('Total: 20')
    await user.click(within(dialog).getByRole('combobox', { name: 'Store for the stock change' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    await user.click(within(dialog).getByRole('button', { name: 'Add stock' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({ store_id: 's-1', reason: 'correction', note: 'Variant grid', lines: sizes.map((s) => ({ variant_id: `v-${s}`, quantity: '4' })) })
  })

  it('says who gets what when the total does not divide evenly, and splits in the dialog too (SC10d)', async () => {
    const user = userEvent.setup()
    mockProduct(polo())
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })

    await user.click(screen.getByRole('checkbox', { name: 'Select all variants' }))
    const bulk = screen.getByRole('region', { name: 'Bulk edit' })
    await user.click(within(bulk).getByRole('combobox', { name: 'Bulk action' }))
    await user.click(await screen.findByRole('option', { name: 'Add stock (split total)' }))
    await user.type(within(bulk).getByLabelText('Total quantity to split equally'), '20')
    expect(within(bulk).getByTestId('split-preview')).toHaveTextContent('Not even: 2 get 7, 1 get 6')
    await user.type(within(bulk).getByLabelText('Total quantity to split equally'), '{Backspace}{Backspace}12')
    expect(within(bulk).getByTestId('split-preview')).toHaveTextContent('Each variant gets 4')
    await user.click(within(bulk).getByRole('button', { name: 'Clear selection' }))

    const dialog = await openFromToolbar(user)
    await user.type(within(dialog).getByLabelText('Quantity'), '2')
    await user.click(within(dialog).getByRole('button', { name: 'Split equally' }))
    expect(within(dialog).getByText(/Too little to split/)).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Quantity'), '0')
    await user.click(within(dialog).getByRole('button', { name: 'Split equally' }))
    expect(within(dialog).getByLabelText(/^Add to S/)).toHaveValue('7')
    expect(within(dialog).getByLabelText(/^Add to L/)).toHaveValue('6')
    expect(within(dialog).getByTestId('adjust-total')).toHaveTextContent('Total: 20')
  })

  it('splits opening stock over new, unsaved variants (SC10d)', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo({ options: [], variants: [{ ...variant('v-s', 'S', '0.000'), option_values: {} }] }))
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    await user.click(screen.getByRole('button', { name: 'Add option' }))
    await user.type(screen.getByLabelText('Option 1'), 'Size')
    await user.type(screen.getByLabelText('Values of option 1'), 'S, M, L')
    await user.click(screen.getByRole('button', { name: /^Generate 3 variants/ }))

    const isNew = screen.getAllByRole('checkbox', { name: /^Select (S|M|L)$/ })
    const cells = () => screen.getAllByLabelText<HTMLInputElement>(/^Opening stock for/)
    const newRows = cells().map((c) => c.closest('tr')!)
    for (const box of isNew) if (newRows.includes(box.closest('tr')!)) await user.click(box)
    const bulk = screen.getByRole('region', { name: 'Bulk edit' })
    await user.click(within(bulk).getByRole('combobox', { name: 'Bulk action' }))
    await user.click(await screen.findByRole('option', { name: 'Add stock (split total)' }))
    await user.type(within(bulk).getByLabelText('Total quantity to split equally'), String(cells().length * 4))
    await user.click(within(bulk).getByRole('button', { name: /^Apply to/ }))
    expect(cells().length).toBeGreaterThan(1)
    for (const cell of cells()) expect(cell).toHaveValue('4')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(sent).toHaveLength(0)
  })

  it('adds stock of a batch product with its batch number and expiry (SC10d)', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo({ track_batches: true }))
    renderRoutes(routes, '/products/p-1')

    const dialog = await openFromToolbar(user)
    // Removing and counting go per batch: not offered here.
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Quantity'), '12')
    await user.click(within(dialog).getByRole('button', { name: 'Split equally' }))
    await user.click(within(dialog).getByRole('button', { name: 'Add stock' }))
    expect(within(dialog).getByText('Enter the batch number.')).toBeInTheDocument()
    expect(sent).toHaveLength(0)

    await user.type(within(dialog).getByLabelText('Batch number'), 'B-1')
    await user.type(within(dialog).getByLabelText('Expiry date (optional)'), '2027-06-30')
    await user.click(within(dialog).getByRole('button', { name: 'Add stock' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]!.lines).toEqual(['v-s', 'v-m', 'v-l'].map((id) => ({ variant_id: id, quantity: '4', batch_number: 'B-1', expires_on: '2027-06-30' })))
  })

  it('asks for one serial number per unit of a serial product (SC10d)', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo({ track_serials: true }))
    renderRoutes(routes, '/products/p-1')

    const dialog = await openFromToolbar(user)
    await user.type(within(dialog).getByLabelText(/^Add to S/), '2')
    await user.click(within(dialog).getByRole('button', { name: 'Add stock' }))
    expect(within(dialog).getByText('Enter the serial numbers: 2 needed, 0 entered.')).toBeInTheDocument()
    expect(sent).toHaveLength(0)

    await user.click(within(dialog).getByRole('button', { name: 'Serial numbers of S' }))
    const serials = await screen.findByRole('dialog', { name: 'Serial numbers' })
    await user.type(within(serials).getByRole('textbox'), 'SN-1, SN-2{Enter}')
    await user.click(within(serials).getByRole('button', { name: 'Save 2 serials' }))
    await user.click(await within(dialog).findByRole('button', { name: 'Add stock' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ reason: 'correction', lines: [{ variant_id: 'v-s', quantity: '2', serials: ['SN-1', 'SN-2'] }] })
  })

  it('hides the toolbar button without inventory.adjust', async () => {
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
    expect(within(dialog).getByLabelText('পরিমাণ')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'প্রতিটিতে একই' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('radio', { name: 'গুনে পাওয়া পরিমাণ সেট করুন' }))
    expect(within(dialog).getByLabelText(/S গুনে পাওয়া গেছে/)).toBeInTheDocument()
  })
})

describe('Variant grid quantity column', () => {
  const qty = (size: string) => screen.getByLabelText(`Quantity to add for ${size}`)
  const chooseStore = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('combobox', { name: 'Quantity goes to' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
  }

  it('counts the total and saves every typed quantity with Enter, as one adjustment', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    expect(screen.getByTestId('stock-total')).toHaveTextContent('6')
    expect(screen.getByTestId('typed-total')).toHaveTextContent('0')

    await chooseStore(user)
    // The store is not an edit of the variants.
    expect(screen.queryByText('Unsaved variant changes')).not.toBeInTheDocument()
    // The first row's quantity flows into the others; the arrow key selects M's, so typing replaces it.
    await user.type(qty('S'), '5{ArrowDown}')
    expect(qty('M')).toHaveFocus()
    expect(qty('L')).toHaveValue('5')
    await user.keyboard('3')
    expect(qty('M')).toHaveValue('3')
    expect(screen.getByTestId('typed-total')).toHaveTextContent('13')
    expect(screen.getByTestId('quantity-summary')).toHaveTextContent('In stock 6 · adding 13 · after saving 19')
    expect(sent).toHaveLength(0)

    await user.keyboard('{Enter}{Enter}')
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Stock updated (adjustment ADJ-000009).'))
    expect(sent).toEqual([{ store_id: 's-1', reason: 'correction', note: 'Variant grid', lines: [{ variant_id: 'v-s', quantity: '5' }, { variant_id: 'v-m', quantity: '3' }, { variant_id: 'v-l', quantity: '5' }] }])
    expect(qty('S')).toHaveValue('')
    expect(qty('M')).toHaveValue('')
    expect(qty('L')).toHaveFocus()
    expect(screen.getByTestId('typed-total')).toHaveTextContent('0')
  })

  it('fills every row from the "Same for all" cell and saves them with Enter', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    await chooseStore(user)

    await user.type(screen.getByLabelText('Same quantity for every variant'), '12')
    expect(qty('S')).toHaveValue('12')
    expect(qty('M')).toHaveValue('12')
    expect(qty('L')).toHaveValue('12')
    expect(screen.getByTestId('typed-total')).toHaveTextContent('36')
    // One row can still differ.
    await user.clear(qty('L'))
    await user.type(qty('L'), '5')
    expect(screen.getByTestId('typed-total')).toHaveTextContent('29')

    await user.click(screen.getByLabelText('Same quantity for every variant'))
    await user.keyboard('{Enter}')
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Stock updated (adjustment ADJ-000009).'))
    expect(sent).toEqual([{ store_id: 's-1', reason: 'correction', note: 'Variant grid', lines: [{ variant_id: 'v-s', quantity: '12' }, { variant_id: 'v-m', quantity: '12' }, { variant_id: 'v-l', quantity: '5' }] }])
    expect(screen.getByLabelText('Same quantity for every variant')).toHaveValue('')
    expect(qty('S')).toHaveValue('')
  })

  it('puts the first row\'s quantity on every row not typed by hand', async () => {
    const user = userEvent.setup()
    mockProduct(polo())
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    await chooseStore(user)

    await user.type(qty('S'), '4')
    expect(qty('M')).toHaveValue('4')
    expect(qty('L')).toHaveValue('4')
    // M changed by hand keeps its own quantity when the first row changes again.
    await user.clear(qty('M'))
    await user.type(qty('M'), '9')
    await user.clear(qty('S'))
    await user.type(qty('S'), '6')
    expect(qty('M')).toHaveValue('9')
    expect(qty('L')).toHaveValue('6')
    expect(screen.getByTestId('typed-total')).toHaveTextContent('21')
    // A row filled from the first one is selected when it gets the focus, so typing replaces it.
    const l = qty('L') as HTMLInputElement
    l.focus()
    expect(l.selectionStart).toBe(0)
    expect(l.selectionEnd).toBe(1)
  })

  it('fills new, unsaved rows from the "Same for all" cell too', async () => {
    const user = userEvent.setup()
    const two = polo({ options: [{ name: 'Size', values: ['S', 'M'] }], variants: [variant('v-s', 'S', '4.000'), variant('v-m', 'M', '2.000')] })
    mockProduct(two)
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    await user.type(screen.getByLabelText('Values of option 1'), ', L, XL')
    await user.click(screen.getByRole('button', { name: /^Generate/ }))
    await chooseStore(user)

    await user.type(screen.getByLabelText('Same quantity for every variant'), '2')
    expect(qty('S')).toHaveValue('2')
    expect(qty('M')).toHaveValue('2')
    expect(screen.getByLabelText('Opening stock for L')).toHaveValue('2')
    expect(screen.getByLabelText('Opening stock for XL')).toHaveValue('2')
    expect(screen.getByTestId('typed-total')).toHaveTextContent('8')
  })

  it('asks for the store and for a valid quantity before anything is sent', async () => {
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })

    // M, not the first row: its quantity stays on its own row.
    await user.type(qty('M'), '1.5{Enter}')
    expect(await screen.findByText('Whole numbers only.')).toBeInTheDocument()
    await user.clear(qty('M'))
    await user.type(qty('M'), '0{Enter}')
    expect(await screen.findByText('A quantity above zero.')).toBeInTheDocument()
    await user.clear(qty('M'))
    await user.type(qty('M'), '4{Enter}')
    expect(await screen.findByText('Choose a store.')).toBeInTheDocument()
    expect(sent).toHaveLength(0)

    await chooseStore(user)
    expect(screen.queryByText('Choose a store.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save quantities' }))
    await waitFor(() => expect(sent).toHaveLength(1))
  })

  it('picks the store itself when there is only one', async () => {
    branches = branchesWithStores().map((b) => ({ ...b, stores: b.stores.slice(0, 1) }))
    const user = userEvent.setup()
    const sent = mockProduct(polo())
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Quantity goes to' })).toHaveTextContent('Shop floor'))
    expect(screen.queryByText('Unsaved variant changes')).not.toBeInTheDocument()
    await user.type(qty('M'), '5{Enter}')
    await waitFor(() => expect(sent[0]).toMatchObject({ store_id: 's-1', lines: [{ variant_id: 'v-m', quantity: '5' }] }))
  })

  it('shows a server error on its variant and keeps what was typed', async () => {
    const user = userEvent.setup()
    mockProduct(polo(), true, () => fail(422, 'VALIDATION_FAILED', 'Invalid', { 'lines.1.quantity': ['Too much.'] }))
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    await chooseStore(user)
    // S stays empty, so the server's line 1 is L.
    await user.type(qty('M'), '1')
    await user.type(qty('L'), '2{Enter}')
    expect(await screen.findByText('Too much.')).toBeInTheDocument()
    expect(qty('L')).toHaveAttribute('aria-invalid', 'true')
    expect(qty('L')).toHaveValue('2')
    expect(qty('M')).not.toHaveAttribute('aria-invalid')
  })

  it('Enter with new rows saves the grid with their opening stock, then the saved rows\' quantities', async () => {
    const user = userEvent.setup()
    const two = polo({ options: [{ name: 'Size', values: ['S', 'M'] }], variants: [variant('v-s', 'S', '4.000'), variant('v-m', 'M', '2.000')] })
    const puts: Record<string, unknown>[] = []
    const sent = mockProduct(two, true, undefined, (body) => {
      puts.push(body)
      return ok(polo())
    })
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    await user.type(screen.getByLabelText('Values of option 1'), ', L')
    await user.click(screen.getByRole('button', { name: /^Generate/ }))
    await chooseStore(user)
    await user.type(qty('S'), '2')
    expect(screen.getByLabelText('Opening stock for L')).toHaveValue('2')
    await user.clear(screen.getByLabelText('Opening stock for L'))
    await user.type(screen.getByLabelText('Opening stock for L'), '7')
    expect(screen.getByTestId('typed-total')).toHaveTextContent('11')
    await user.keyboard('{Enter}')

    await waitFor(() => expect(sent).toHaveLength(1))
    expect(puts).toHaveLength(1)
    expect(puts[0]!.stock_store_id).toBe('s-1')
    expect((puts[0]!.variants as { opening_stock?: string }[]).map((v) => v.opening_stock)).toEqual([undefined, undefined, '7'])
    expect(sent[0]!.lines).toEqual([{ variant_id: 'v-s', quantity: '2' }, { variant_id: 'v-m', quantity: '2' }])
  })

  it('is left out for batch products, which keep their dialog', async () => {
    mockProduct(polo({ track_batches: true }))
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    expect(screen.queryByLabelText(/^Quantity to add for/)).not.toBeInTheDocument()
    expect(screen.getByTestId('stock-total')).toHaveTextContent('6')
  })

  it('hides the quantity column from users who may not adjust stock', async () => {
    mockProduct(polo(), false)
    renderRoutes(routes, '/products/p-1')
    await screen.findByRole('table', { name: 'Variant grid' })
    expect(screen.queryByLabelText(/^Quantity to add for/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save quantities' })).not.toBeInTheDocument()
  })
})
