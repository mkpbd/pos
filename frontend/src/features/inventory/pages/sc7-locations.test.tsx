import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { generateCodes, generateCount } from '@/features/inventory/locations-api'
import { branchesWithStores, CATALOG_MANAGER_PERMISSIONS, makeCurrentUser, STOCK_MANAGER_PERMISSIONS, stockManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/* SC7 §4: locations page (generate, shelf labels), product locations, stock list location column / filters / bulk,
   put-away and pick lists on receipts and transfers, stocktake by location. */

const toastSuccess = vi.hoisted(() => vi.fn())
const toastInfo = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: toastSuccess, error: vi.fn(), info: toastInfo, message: vi.fn() }) }
})
beforeEach(() => {
  toastSuccess.mockReset()
  toastInfo.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const manager = () => makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'inventory.manage'] })
const viewer = () => makeCurrentUser({ permissions: ['branches.view', 'inventory.view'] })
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const juice = { id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', track_batches: false, allow_decimal: false }
const soap = { ...juice, id: 'v-2', product_id: 'p-2', product_name: 'Soap', sku: 'SOAP' }
const loc = (id: string, code: string, extra: Record<string, unknown> = {}) => ({ id, store_id: 's-1', code, name: null, zone: null, sort_order: 10, is_active: true, variants_count: 0, ...extra })
const home = (variant: string, id: string, code: string, isPrimary: boolean) => ({ id: `vl-${variant}-${id}`, store: { id: 's-1', name: 'Shop floor' }, variant: { id: variant }, location: { id, code, name: null, zone: null, sort_order: 10, is_active: true }, is_primary: isPrimary, sort: 0 })
const locations = [loc('l-1', 'A-01-01', { name: 'Drinks', zone: 'Front', variants_count: 2 }), loc('l-2', 'A-01-02', { sort_order: 20 }), loc('l-3', 'B-01-01', { sort_order: 30, is_active: false })]

function queries(fetchMock: ReturnType<typeof vi.fn>, path: string): Record<string, string>[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(String(input), 'http://localhost'))
    .filter((u) => u.pathname === `/api/v1${path}`)
    .map((u) => Object.fromEntries(u.searchParams))
}

const calledPath = (fetchMock: ReturnType<typeof vi.fn>, suffix: string) => fetchMock.mock.calls.some(([url]) => String(url).endsWith(suffix))

describe('location codes', () => {
  it('builds prefix-aisle-shelf(-level) codes and counts the range', () => {
    expect(generateCodes({ prefix: 'A', aisles: [1, 2], shelves: [1, 3] }, 4)).toEqual(['A-01-01', 'A-01-02', 'A-01-03', 'A-02-01'])
    expect(generateCodes({ prefix: '', aisles: [1, 1], shelves: [3, 3], levels: [1, 2] })).toEqual(['01-03-01', '01-03-02'])
    expect(generateCount({ prefix: 'A', aisles: [1, 10], shelves: [1, 10], levels: [1, 6] })).toBe(600)
  })
})

describe('Locations page', () => {
  it('lists the store locations with products here; generates a range with a preview and the 500 cap', async () => {
    const user = userEvent.setup()
    let generated: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stores/s-1/locations': ok(locations),
      'POST /inventory/stores/s-1/locations/generate': (init) => {
        generated = JSON.parse(String(init.body))
        return ok({ created: [loc('n-1', 'C-01-01'), loc('n-2', 'C-01-02')], skipped: [] })
      },
    })
    renderRoutes(routes, '/inventory')

    await user.click(await screen.findByRole('link', { name: 'Locations' }))
    expect(await screen.findByText('Each store has its own shelves and bins.')).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Store' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))

    const table = await screen.findByRole('table', { name: 'Locations' })
    const first = within(table).getByRole('row', { name: /A-01-01/ })
    expect(first).toHaveTextContent('Drinks')
    expect(within(first).getByRole('link', { name: '2' })).toHaveAttribute('href', '/inventory?store_id=s-1&location_id=l-1')
    expect(within(table).getByRole('row', { name: /B-01-01/ })).toHaveTextContent('Inactive')

    await user.click(screen.getByRole('button', { name: 'Generate' }))
    const dialog = await screen.findByRole('dialog', { name: 'Generate locations' })
    await user.clear(within(dialog).getByLabelText('Prefix'))
    await user.type(within(dialog).getByLabelText('Prefix'), 'C')
    await user.clear(within(dialog).getByLabelText('Aisles to'))
    await user.type(within(dialog).getByLabelText('Aisles to'), '30')
    await user.clear(within(dialog).getByLabelText('Shelves to'))
    await user.type(within(dialog).getByLabelText('Shelves to'), '20')
    expect(within(dialog).getByTestId('generate-preview')).toHaveTextContent('600 codes: at most 500 at a time.')
    expect(within(dialog).getByRole('button', { name: /^Generate/ })).toBeDisabled()

    await user.clear(within(dialog).getByLabelText('Aisles to'))
    await user.type(within(dialog).getByLabelText('Aisles to'), '2')
    await user.clear(within(dialog).getByLabelText('Shelves to'))
    await user.type(within(dialog).getByLabelText('Shelves to'), '2')
    await user.type(within(dialog).getByLabelText('Levels from'), '1')
    await user.type(within(dialog).getByLabelText('Levels to'), '2')
    expect(within(dialog).getByTestId('generate-preview')).toHaveTextContent('8 codes: C-01-01-01, C-01-01-02, C-01-02-01, C-01-02-02, C-02-01-01, C-02-01-02, …')
    await user.click(within(dialog).getByRole('button', { name: 'Generate 8' }))

    await waitFor(() => expect(generated).toEqual({ prefix: 'C', aisles: [1, 2], shelves: [1, 2], levels: [1, 2] }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('2 locations created.'))
  })

  it('adds, edits and removes (deactivates) a location', async () => {
    const user = userEvent.setup()
    const bodies: { method: string; body: unknown }[] = []
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stores/s-1/locations': ok(locations),
      'POST /inventory/stores/s-1/locations': (init) => {
        bodies.push({ method: 'POST', body: JSON.parse(String(init.body)) })
        return ok(loc('l-9', 'Z-9'))
      },
      'PATCH /inventory/stores/s-1/locations/l-2': (init) => {
        bodies.push({ method: 'PATCH', body: JSON.parse(String(init.body)) })
        return ok(loc('l-2', 'A-01-02'))
      },
      'DELETE /inventory/stores/s-1/locations/l-1': ok({ ...locations[0], is_active: false }),
    })
    renderRoutes(routes, '/inventory/locations?store_id=s-1')

    await screen.findByRole('table', { name: 'Locations' })
    await user.click(screen.getByRole('button', { name: 'Add location' }))
    let dialog = await screen.findByRole('dialog', { name: 'Add location' })
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getByText('Enter a code.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Code'), 'Z-9')
    await user.type(within(dialog).getByLabelText('Zone'), 'Back')
    expect(within(dialog).getByLabelText('Order')).toHaveValue('40')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(bodies[0]).toEqual({ method: 'POST', body: { code: 'Z-9', name: null, zone: 'Back', sort_order: 40, is_active: true } }))

    await user.click(await screen.findByRole('button', { name: 'Edit A-01-02' }))
    dialog = await screen.findByRole('dialog', { name: 'Edit A-01-02' })
    await user.click(within(dialog).getByRole('switch', { name: 'Active' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(bodies[1]).toEqual({ method: 'PATCH', body: { code: 'A-01-02', name: null, zone: null, sort_order: 20, is_active: false } }))

    await user.click(await screen.findByRole('button', { name: 'Remove A-01-01' }))
    await user.click(await screen.findByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('A-01-01 deactivated: products still live there.'))
  })

  it('prints shelf labels for a location with its store, and viewers cannot edit', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'inventory.view', 'products.view'] })),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stores/s-1/locations': ok(locations),
      'GET /inventory/variant-locations': ok([
        home('v-1', 'l-1', 'A-01-01', true),
        home('v-2', 'l-1', 'A-01-01', false),
        home('v-3', 'l-2', 'A-01-02', true),
      ]),
      'GET /products/labels': ok({
        labels: [{ variant_id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', barcode: null, barcode_format: null, price: '25.00', currency: 'BDT', unit: 'pcs', quantity: 1, location: 'A-01-01' }],
        shop: { name: 'Corner Shop', currency: 'BDT' },
      }),
    })
    const { router } = renderRoutes(routes, '/inventory/locations?store_id=s-1')

    await screen.findByRole('table', { name: 'Locations' })
    expect(screen.queryByRole('button', { name: 'Generate' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit A-01-01' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Shelf labels for A-01-01' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/products/labels'))
    expect(router.state.location.search).toBe('?variant_ids=v-1,v-2&store_id=s-1')
    expect(queries(fetchMock, '/inventory/variant-locations')[0]).toEqual({ store_id: 's-1', location_id: 'l-1' })
    await waitFor(() => expect(queries(fetchMock, '/products/labels')[0]).toEqual({ 'variant_ids[]': 'v-2', store_id: 's-1' }))
    expect(fetchMock.mock.calls.map(([u]) => String(u)).find((u) => u.includes('/products/labels'))).toContain('variant_ids%5B%5D=v-1&variant_ids%5B%5D=v-2&store_id=s-1')

    await user.click(screen.getByRole('combobox', { name: 'Label size' }))
    await user.click(await screen.findByRole('option', { name: /Shelf labels, A4/ }))
    expect(await screen.findAllByText('A-01-01')).not.toHaveLength(0)
  })

  it('says when no products live at a location', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'inventory.view', 'products.view'] })),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stores/s-1/locations': ok(locations),
      'GET /inventory/variant-locations': ok([]),
    })
    renderRoutes(routes, '/inventory/locations?store_id=s-1')
    await user.click(await screen.findByRole('button', { name: 'Shelf labels for A-01-02' }))
    await waitFor(() => expect(toastInfo).toHaveBeenCalledWith('No products live at A-01-02 yet.'))
  })
})

describe('Stock list — locations', () => {
  it('shows the location column, filters by location or none, and sets a location for selected rows', async () => {
    const user = userEvent.setup()
    let bulk: Record<string, unknown> | undefined
    const fetchMock = mockApi({
      'GET /auth/me': ok(manager()),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stock': paged([
        { store, variant: juice, quantity: '5.000', reorder_level: '0', is_low: false, value: null, updated_at: null, location: 'A-01-01' },
        { store, variant: soap, quantity: '9.000', reorder_level: '0', is_low: false, value: null, updated_at: null, location: null },
      ]),
      'GET /inventory/stores/s-1/locations': ok(locations),
      'POST /inventory/variant-locations/bulk': (init) => {
        bulk = JSON.parse(String(init.body))
        return ok({ assigned: 2 })
      },
    })
    renderRoutes(routes, '/inventory')

    const juiceRow = await screen.findByRole('row', { name: /Mango Juice/ })
    expect(juiceRow).toHaveTextContent('A-01-01')
    expect(screen.getByRole('row', { name: /Soap/ })).toHaveTextContent('No location')
    // Locations belong to a store: no filter or selection before one is chosen.
    expect(screen.queryByRole('combobox', { name: 'Filter by location' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Select Soap' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Filter by store' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    await user.click(await screen.findByRole('combobox', { name: 'Filter by location' }))
    expect(screen.queryByRole('option', { name: 'B-01-01' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('option', { name: 'No location' }))
    await waitFor(() => expect(queries(fetchMock, '/inventory/stock').at(-1)).toEqual({ page: '1', store_id: 's-1', unassigned: '1' }))
    await user.click(screen.getByRole('combobox', { name: 'Filter by location' }))
    await user.click(await screen.findByRole('option', { name: 'A-01-01 · Drinks' }))
    await waitFor(() => expect(queries(fetchMock, '/inventory/stock').at(-1)).toEqual({ page: '1', store_id: 's-1', location_id: 'l-1' }))

    await user.click(await screen.findByRole('checkbox', { name: 'Select all on this page' }))
    const toolbar = screen.getByRole('toolbar', { name: 'Selected stock' })
    expect(toolbar).toHaveTextContent('2 selected')
    await user.click(within(toolbar).getByRole('combobox', { name: 'Set location to' }))
    await user.click(await screen.findByRole('option', { name: 'A-01-02' }))
    await user.click(within(toolbar).getByRole('button', { name: 'Set location' }))
    await waitFor(() => expect(bulk).toEqual({ store_id: 's-1', location_id: 'l-2', variant_ids: ['v-1', 'v-2'] }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('2 products set to A-01-02.'))
    expect(screen.queryByRole('toolbar', { name: 'Selected stock' })).not.toBeInTheDocument()
  })

  it('opens filtered from a location link; viewers get no bulk selection', async () => {
    const fetchMock = mockApi({
      'GET /auth/me': ok(viewer()),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stock': paged([{ store, variant: juice, quantity: '5.000', reorder_level: '0', is_low: false, value: null, updated_at: null, location: 'A-01-01' }]),
      'GET /inventory/stores/s-1/locations': ok(locations),
    })
    renderRoutes(routes, '/inventory?store_id=s-1&location_id=l-1')
    await screen.findByRole('row', { name: /Mango Juice/ })
    expect(queries(fetchMock, '/inventory/stock')[0]).toEqual({ page: '1', store_id: 's-1', location_id: 'l-1' })
    expect(screen.queryByRole('checkbox', { name: 'Select all on this page' })).not.toBeInTheDocument()
  })
})

describe('Product page — locations', () => {
  const product = {
    id: 'p-1', name: 'Mango Juice', description: null, type: 'standard', category: null, brand: null,
    unit: { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
    track_stock: true, track_batches: false, track_serials: false, max_discount_percent: null, options: null, is_active: true, archived_at: null, images: [],
    variants: [{ id: 'v-1', sku: 'JUICE-1L', name: null, option_values: {}, purchase_price: '18.50', selling_price: '25.00', wholesale_price: null, reorder_level: '0', barcodes: [], is_active: true }],
  }
  const catalog = {
    'GET /categories': ok([]),
    'GET /brands': ok([]),
    'GET /units': ok([{ id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true }]),
    'GET /tax-rates': ok([]),
    'GET /products/p-1': ok(product),
    'GET /branches': paged(branchesWithStores()),
    'GET /inventory/stores/s-1/locations': ok(locations),
  }

  it('shows the primary and overflow locations per store and saves a new set', async () => {
    const user = userEvent.setup()
    let saved: Record<string, unknown> | undefined
    const fetchMock = mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: [...CATALOG_MANAGER_PERMISSIONS, 'inventory.view', 'inventory.manage'] })),
      ...catalog,
      'GET /inventory/variant-locations': ok([home('v-1', 'l-1', 'A-01-01', true)]),
      'PUT /inventory/variants/v-1/locations': (init) => {
        saved = JSON.parse(String(init.body))
        return ok([])
      },
    })
    renderRoutes(routes, '/products/p-1')

    await user.click(await screen.findByRole('combobox', { name: 'Location store' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    expect(await screen.findByRole('combobox', { name: 'Primary location' })).toHaveTextContent('A-01-01 · Drinks')
    expect(queries(fetchMock, '/inventory/variant-locations')[0]).toEqual({ store_id: 's-1', variant_id: 'v-1' })
    expect(screen.getByRole('button', { name: 'Save locations' })).toBeDisabled()

    await user.click(screen.getByRole('checkbox', { name: 'A-01-02' }))
    await user.click(screen.getByRole('combobox', { name: 'Primary location' }))
    await user.click(await screen.findByRole('option', { name: 'A-01-02' }))
    // The new primary leaves the overflow list; the old one can be ticked there.
    expect(screen.queryByRole('checkbox', { name: 'A-01-02' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /A-01-01/ }))
    await user.click(screen.getByRole('button', { name: 'Save locations' }))
    await waitFor(() => expect(saved).toEqual({ store_id: 's-1', locations: [{ location_id: 'l-2', is_primary: true }, { location_id: 'l-1', is_primary: false }] }))
  })

  it('is read-only without inventory.manage', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: [...CATALOG_MANAGER_PERMISSIONS, 'inventory.view'] })),
      ...catalog,
      'GET /inventory/variant-locations': ok([
        home('v-1', 'l-1', 'A-01-01', true),
        home('v-1', 'l-2', 'A-01-02', false),
      ]),
    })
    renderRoutes(routes, '/products/p-1')
    await user.click(await screen.findByRole('combobox', { name: 'Location store' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    expect(await screen.findByTestId('primary-location')).toHaveTextContent('A-01-01')
    expect(screen.getByText('A-01-02')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save locations' })).not.toBeInTheDocument()
  })
})

describe('Put-away and pick lists', () => {
  const receipt = {
    id: 'gr-1', number: 'GRN-000001', purchase_order_id: null, supplier: { id: 'sup-1', name: 'Local Mills' }, store, currency: 'BDT', subtotal: '100.00', tax_total: '0.00', total: '100.00',
    notes: null, created_at: '2026-11-30T00:00:00Z', supplier_invoice_number: null, invoice_date: '2026-11-30', due_date: null,
    lines: [{ id: 'grl-1', variant: juice, quantity: '10.000', returned_quantity: '0.000', unit_cost: '10.0000', tax_rate: '0.0000', line_subtotal: '100.00', line_tax: '0.00', line_total: '100.00' }],
  }
  const transfer = (status: string) => ({
    id: 't-1', number: 'TRF-000001', status, from_store: { ...store, id: 's-2', name: 'Warehouse' }, to_store: store, note: null,
    can_receive: false, can_cancel: false, dispatched_at: status === 'requested' ? null : '2026-11-25T08:00:00Z', completed_at: status === 'received' ? '2026-11-26T08:00:00Z' : null,
    lines: [{ id: 'l-1', variant: juice, batch: null, quantity: '10.000', unit_cost: null }],
  })

  it('prints the put-away list of a posted receipt, not of one awaiting inspection', async () => {
    const user = userEvent.setup()
    let current: Record<string, unknown> = receipt
    const fetchMock = mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/receipts/gr-1': () => ok(current),
    })
    const { unmount } = renderRoutes(routes, '/purchasing/receipts/gr-1')
    await user.click(await screen.findByRole('button', { name: 'Put-away list' }))
    await waitFor(() => expect(calledPath(fetchMock, '/purchasing/receipts/gr-1/put-away?format=pdf')).toBe(true))
    unmount()

    current = { ...receipt, status: 'awaiting_inspection' }
    renderRoutes(routes, '/purchasing/receipts/gr-1')
    expect(await screen.findByText('Awaiting inspection')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Put-away list' })).not.toBeInTheDocument()
  })

  it('offers the pick list before receiving and the put-away list after', async () => {
    const user = userEvent.setup()
    let current = transfer('in_transit')
    const fetchMock = mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /inventory/transfers/t-1': () => ok(current),
    })
    const { unmount } = renderRoutes(routes, '/inventory/transfers/t-1')
    await user.click(await screen.findByRole('button', { name: 'Pick list' }))
    await waitFor(() => expect(calledPath(fetchMock, '/inventory/transfers/t-1/pick-list?format=pdf')).toBe(true))
    expect(screen.queryByRole('button', { name: 'Put-away list' })).not.toBeInTheDocument()
    unmount()

    current = transfer('received')
    renderRoutes(routes, '/inventory/transfers/t-1')
    await user.click(await screen.findByRole('button', { name: 'Put-away list' }))
    await waitFor(() => expect(calledPath(fetchMock, '/inventory/transfers/t-1/put-away?format=pdf')).toBe(true))
    expect(screen.queryByRole('button', { name: 'Pick list' })).not.toBeInTheDocument()
  })
})

describe('Stocktake by location', () => {
  it('counts the products homed at the chosen locations of the store', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    const draft = { id: 'st-1', number: 'ST-000001', status: 'draft', scope: 'location', scope_ids: ['l-2'], blind: false, notes: null, store, started_at: null, posted_at: null, posted_by: null, adjustment: null, uncounted_policy: null, created_by: null, created_at: '2026-11-30T00:00:00Z' }
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'inventory.stocktake'] })),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stocktakes': paged([]),
      'GET /inventory/stores/s-1/locations': ok(locations),
      'POST /inventory/stocktakes': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(draft)
      },
      'POST /inventory/stocktakes/st-1/start': ok({ ...draft, status: 'counting' }),
    })
    renderRoutes(routes, '/inventory/stocktakes')

    await user.click(await screen.findByRole('button', { name: /New stocktake/ }))
    const dialog = await screen.findByRole('dialog', { name: 'New stocktake' })
    await user.click(within(dialog).getByRole('combobox', { name: 'What to count' }))
    await user.click(await screen.findByRole('option', { name: 'By location' }))
    expect(within(dialog).getByText('Choose a store first.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('combobox', { name: 'Store' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    expect(await within(dialog).findByRole('checkbox', { name: 'A-01-02' })).toBeInTheDocument()
    expect(within(dialog).queryByRole('checkbox', { name: 'B-01-01' })).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Start counting' }))
    expect(within(dialog).getByText('Choose at least one location.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox', { name: 'A-01-02' }))
    await user.click(within(dialog).getByRole('button', { name: 'Start counting' }))
    await waitFor(() => expect(posted).toEqual({ store_id: 's-1', scope: 'location', scope_ids: ['l-2'], blind: false, notes: null }))
  })
})
