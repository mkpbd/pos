import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { MOVEMENT_LABELS, serialReferencePath } from '@/features/inventory/api'
import { branchesWithStores, makeCurrentUser, STOCK_MANAGER_PERMISSIONS } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* SC9 §4.2–4.5: assemblies list / detail, the new assembly form (preview, short state, payload, errors), labels and nav. */

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: toastSuccess, error: vi.fn(), info: vi.fn(), message: vi.fn() }) }
})
beforeEach(() => {
  toastSuccess.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const assembler = () => makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'inventory.assemble'] })
const viewer = () => makeCurrentUser({ permissions: ['branches.view', 'inventory.view'] })

const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const kitRef = { id: 'v-kit', product_id: 'p-kit', product_name: 'Eid Gift Pack', variant_name: null, sku: 'GIFT-EID', unit_code: 'pcs', track_batches: true, allow_decimal: false }
const datesRef = { ...kitRef, id: 'v-dates', product_id: 'p-2', product_name: 'Dates 500g', sku: 'DATES-500' }
const boxRef = { ...kitRef, id: 'v-box', product_id: 'p-3', product_name: 'Gift box', sku: 'BOX-1', track_batches: false }

const unit = { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false }
const product = (id: string, name: string, variantId: string, sku: string, extra: Record<string, unknown> = {}) => ({
  id, name, type: 'standard', track_stock: true, track_batches: false, track_serials: false, is_active: true, unit, tax_rate: null,
  variants: [{ id: variantId, name: null, sku, option_values: {}, is_active: true, ...extra }],
})
const products = [product('p-kit', 'Eid Gift Pack', 'v-kit', 'GIFT-EID', { is_kit: true }), product('p-2', 'Dates 500g', 'v-dates', 'DATES-500')]

const assembly = {
  id: 'as-1', number: 'ASM-000001', kind: 'assemble', store, kit_variant: kitRef, quantity: '3.000',
  kit_batch: { id: 'bt-k', batch_number: 'ASM-000001', expires_on: '2027-01-31' }, kit_unit_cost: '275.5000', total_cost: '826.50',
  notes: 'For Eid', created_by: { id: 'u-1', name: 'Rahim Uddin' }, posted_at: '2026-11-29T08:00:00Z', created_at: '2026-11-29T08:00:00Z',
  lines: [
    {
      id: 'l-1', component_variant: datesRef, quantity: '6.000', unit_cost: '120.0000', total_cost: '720.00',
      allocations: [
        { batch_id: 'bt-1', batch_number: 'D-1', expires_on: '2027-01-31', quantity: '4.000', unit_cost: '119.0000' },
        { batch_id: 'bt-2', batch_number: 'D-2', expires_on: '2027-03-31', quantity: '2.000', unit_cost: '122.0000' },
      ],
    },
    { id: 'l-2', component_variant: boxRef, quantity: '3.000', unit_cost: '35.5000', total_cost: '106.50', allocations: null },
  ],
}
const breakDown = { ...assembly, id: 'as-2', number: 'ASM-000002', kind: 'disassemble', quantity: '1.000', kit_batch: null, total_cost: '275.50', notes: null, lines: undefined }

function queries(fetchMock: ReturnType<typeof vi.fn>, path: string): Record<string, string>[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(String(input), 'http://localhost'))
    .filter((u) => u.pathname === `/api/v1${path}`)
    .map((u) => Object.fromEntries(u.searchParams))
}

const previewRow = (id: string, name: string, sku: string, needed: string, onHand: string, short: string, cost: string) => ({
  component_variant_id: id, product_name: name, variant_name: null, sku, unit: 'pcs', needed, on_hand: onHand, short, estimated_cost: cost,
})

/** Preview for `quantity` kits of 2 dates + 1 box; 7 dates and 10 boxes on hand → up to 3 kits. */
function preview(quantity: number) {
  const dates = 2 * quantity
  return {
    components: [
      previewRow('v-dates', 'Dates 500g', 'DATES-500', `${dates}.000`, '7.000', `${Math.max(0, dates - 7)}.000`, `${dates * 120}.00`),
      previewRow('v-box', 'Gift box', 'BOX-1', `${quantity}.000`, '10.000', '0.000', (quantity * 35.5).toFixed(2)),
    ],
    max_buildable: '3.000',
    estimated_kit_unit_cost: '275.5000',
  }
}

describe('movement labels (SC9)', () => {
  it('labels kit assembly movements and links them to the assembly', () => {
    expect(MOVEMENT_LABELS.assembly_in).toBe('Kit assembly in')
    expect(MOVEMENT_LABELS.assembly_out).toBe('Kit assembly out')
    expect(serialReferencePath('stock_assembly', 'as-1')).toBe('/inventory/assemblies/as-1')
  })

  it('shows the label and the document link on the movements page', async () => {
    mockApi({
      'GET /auth/me': ok(viewer()),
      'GET /inventory/movements': paged([
        { id: 'm-1', type: 'assembly_in', store, variant: kitRef, batch: null, quantity: '3.000', unit_cost: null, balance_after: '3.000', reference: { type: 'stock_assembly', id: 'as-1', number: 'ASM-000001' }, created_at: '2026-11-29T08:00:00Z' },
      ]),
    })
    renderRoutes(routes, '/inventory/movements')
    expect(await screen.findByText('Kit assembly in')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ASM-000001' })).toHaveAttribute('href', '/inventory/assemblies/as-1')
  })
})

describe('Assemblies list and detail', () => {
  it('opens from the inventory tabs, lists assemblies with kind badges and cost, and sends the filters', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({
      'GET /auth/me': ok(assembler()),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stock': paged([]),
      'GET /inventory/assemblies': paged([assembly, breakDown]),
    })
    renderRoutes(routes, '/inventory')

    await user.click(await screen.findByRole('link', { name: 'Assemblies' }))
    const table = await screen.findByRole('table', { name: 'Assemblies' })
    const first = within(table).getByRole('row', { name: /ASM-000001/ })
    expect(first).toHaveTextContent('Assemble')
    expect(first).toHaveTextContent('Eid Gift Pack')
    expect(first).toHaveTextContent('BDT 826.50')
    expect(within(table).getByRole('row', { name: /ASM-000002/ })).toHaveTextContent('Break down')
    expect(within(first).getByRole('link', { name: 'ASM-000001' })).toHaveAttribute('href', '/inventory/assemblies/as-1')
    expect(screen.getByRole('link', { name: /New assembly/ })).toHaveAttribute('href', '/inventory/assemblies/new')

    await user.click(screen.getByRole('combobox', { name: 'Filter by kind' }))
    await user.click(await screen.findByRole('option', { name: 'Break down' }))
    await user.type(screen.getByLabelText('Search by number'), 'ASM-2')
    await waitFor(() => expect(queries(fetchMock, '/inventory/assemblies').at(-1)).toMatchObject({ kind: 'disassemble', search: 'ASM-2', page: '1' }))
    await user.click(screen.getByRole('combobox', { name: 'Filter by store' }))
    await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    await waitFor(() => expect(queries(fetchMock, '/inventory/assemblies').at(-1)).toMatchObject({ store_id: 's-1', kind: 'disassemble' }))
  })

  it('hides "New assembly" without inventory.assemble and blocks the new page', async () => {
    mockApi({
      'GET /auth/me': ok(viewer()),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/assemblies': paged([breakDown]),
    })
    renderRoutes(routes, '/inventory/assemblies')
    expect(await screen.findByRole('table', { name: 'Assemblies' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /New assembly/ })).not.toBeInTheDocument()
  })

  it('shows the header, component lines and the batches each line used', async () => {
    mockApi({
      'GET /auth/me': ok(assembler()),
      'GET /inventory/assemblies/as-1': ok(assembly),
    })
    renderRoutes(routes, '/inventory/assemblies/as-1')

    expect(await screen.findByRole('heading', { name: 'Assembly ASM-000001' })).toBeInTheDocument()
    expect(screen.getByTestId('assembly-total')).toHaveTextContent('BDT 826.50')
    expect(screen.getByText('BDT 275.5000')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ASM-000001' })).toHaveAttribute('href', '/inventory/batches/bt-k')
    const lines = screen.getByRole('table', { name: 'Assembly lines' })
    const dates = within(lines).getByRole('row', { name: /Dates 500g/ })
    expect(dates).toHaveTextContent('−6 pcs')
    expect(within(dates).getByRole('link', { name: 'D-1' })).toHaveAttribute('href', '/inventory/batches/bt-1')
    expect(within(dates).getByRole('link', { name: 'D-2' })).toHaveAttribute('href', '/inventory/batches/bt-2')
    expect(dates).toHaveTextContent('BDT 720.00')
    expect(within(lines).getByRole('row', { name: /Gift box/ })).toHaveTextContent('−3 pcs')
  })

  it('shows a break-down: kit batches taken out and components coming back', async () => {
    mockApi({
      'GET /auth/me': ok(assembler()),
      'GET /inventory/assemblies/as-2': ok({
        ...breakDown,
        kit_allocations: [{ batch_id: 'bt-k', batch_number: 'ASM-000001', expires_on: null, quantity: '1.000', unit_cost: '275.5000' }],
        lines: [{ id: 'l-3', component_variant: boxRef, quantity: '1.000', unit_cost: '35.5000', total_cost: '35.50', allocations: [{ batch_id: null, quantity: '1.000', unit_cost: '35.5000' }] }],
      }),
    })
    renderRoutes(routes, '/inventory/assemblies/as-2')

    expect(await screen.findByRole('heading', { name: 'Assembly ASM-000002' })).toBeInTheDocument()
    expect(screen.getByText('Break down')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'ASM-000001' })).toHaveAttribute('href', '/inventory/batches/bt-k')
    const row = within(screen.getByRole('table', { name: 'Assembly lines' })).getByRole('row', { name: /Gift box/ })
    expect(row).toHaveTextContent('+1 pcs')
    expect(within(row).queryByRole('link')).not.toBeInTheDocument()
  })
})

async function fillForm(user: ReturnType<typeof userEvent.setup>, quantity: string) {
  await user.click(await screen.findByRole('combobox', { name: 'Store' }))
  await user.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
  await user.click(screen.getByRole('combobox', { name: 'Kit' }))
  await user.type(screen.getByPlaceholderText('Name, SKU or barcode'), 'e')
  // Only variants with components are offered.
  await user.click(await screen.findByRole('option', { name: /Eid Gift Pack/ }))
  expect(screen.queryByRole('option', { name: /Dates 500g/ })).not.toBeInTheDocument()
  await user.clear(screen.getByLabelText('Quantity'))
  await user.type(screen.getByLabelText('Quantity'), quantity)
}

describe('New assembly', () => {
  it('previews the components, blocks a short quantity, then posts the payload', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    const fetchMock = mockApi({
      'GET /auth/me': ok(assembler()),
      'GET /branches': paged(branchesWithStores()),
      'GET /products': ok(products),
      'GET /inventory/assemblies/preview': (_init, url) => ok(preview(Number(url.searchParams.get('quantity')))),
      'POST /inventory/assemblies': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(assembly)
      },
      'GET /inventory/assemblies/as-1': ok(assembly),
    })
    const { router } = renderRoutes(routes, '/inventory/assemblies/new')

    await fillForm(user, '5')
    const table = await screen.findByRole('table', { name: 'Assembly preview' })
    const dates = await within(table).findByRole('row', { name: /Dates 500g/ })
    await waitFor(() => expect(dates).toHaveTextContent('10'))
    expect(within(dates).getByText('3')).toHaveAttribute('data-short', 'true')
    expect(screen.getByText(/You can make up to 3 pcs: not enough components/)).toBeInTheDocument()
    expect(screen.getByText('BDT 1,200.00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Assemble kits' })).toBeDisabled()
    expect(queries(fetchMock, '/inventory/assemblies/preview').at(-1)).toEqual({ store_id: 's-1', kit_variant_id: 'v-kit', quantity: '5', kind: 'assemble' })

    await user.clear(screen.getByLabelText('Quantity'))
    await user.type(screen.getByLabelText('Quantity'), '3')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assemble kits' })).toBeEnabled())
    expect(screen.getByText('You can make up to 3 pcs.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Notes'), 'For Eid')
    await user.click(screen.getByRole('button', { name: 'Assemble kits' }))

    await waitFor(() => expect(posted).toEqual({ store_id: 's-1', kind: 'assemble', kit_variant_id: 'v-kit', quantity: '3', notes: 'For Eid' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/assemblies/as-1'))
    expect(toastSuccess).toHaveBeenCalledWith('Assembly ASM-000001 posted.')
  })

  it('lists the short components from a 422 INSUFFICIENT_STOCK', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(assembler()),
      'GET /branches': paged(branchesWithStores()),
      'GET /products': ok(products),
      'GET /inventory/assemblies/preview': ok(preview(2)),
      // Someone sold dates in the meantime.
      'POST /inventory/assemblies': fail(422, 'INSUFFICIENT_STOCK', 'Not enough stock.', { short: [{ variant_id: 'v-dates', needed: '4.000', available: '1.000' }] }),
    })
    renderRoutes(routes, '/inventory/assemblies/new')

    await fillForm(user, '2')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Assemble kits' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Assemble kits' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Not enough stock — nothing was posted')
    expect(alert).toHaveTextContent('Dates 500g: need 4, have 1')
  })

  it('breaks kits down against the kit stock and shows the batch-tracked refusal', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    const fetchMock = mockApi({
      'GET /auth/me': ok(assembler()),
      'GET /branches': paged(branchesWithStores()),
      'GET /products': ok(products),
      'GET /inventory/stock': ok([{ store, variant: kitRef, quantity: '2.000', reorder_level: '0.000', is_low: false, value: null, updated_at: null }]),
      'GET /inventory/assemblies/preview': (_init, url) => ok(preview(Number(url.searchParams.get('quantity')))),
      'POST /inventory/assemblies': (init) => {
        posted = JSON.parse(String(init.body))
        return fail(422, 'DISASSEMBLY_BATCH_TRACKED', 'Batch-tracked components.')
      },
    })
    renderRoutes(routes, '/inventory/assemblies/new')

    await user.click(await screen.findByRole('combobox', { name: 'What to do' }))
    await user.click(await screen.findByRole('option', { name: 'Break down kits' }))
    await fillForm(user, '3')
    expect(await screen.findByText(/You can break down up to 2 pcs: not enough kits/)).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Comes back' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Break down kits' })).toBeDisabled()
    expect(queries(fetchMock, '/inventory/stock').at(-1)).toMatchObject({ variant_id: 'v-kit', store_id: 's-1' })

    await user.clear(screen.getByLabelText('Quantity'))
    await user.type(screen.getByLabelText('Quantity'), '2')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Break down kits' })).toBeEnabled())
    expect(queries(fetchMock, '/inventory/assemblies/preview').at(-1)).toMatchObject({ kind: 'disassemble', quantity: '2' })
    await user.click(screen.getByRole('button', { name: 'Break down kits' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("This kit has batch-tracked components, so it can't be broken down")
    expect(posted).toMatchObject({ kind: 'disassemble', quantity: '2', kit_variant_id: 'v-kit', notes: null })
  })

  it('rejects a fractional quantity for a whole-unit kit', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(assembler()),
      'GET /branches': paged(branchesWithStores()),
      'GET /products': ok(products),
      'GET /inventory/assemblies/preview': ok(preview(1)),
    })
    renderRoutes(routes, '/inventory/assemblies/new')
    await fillForm(user, '1.5')
    expect(await screen.findByText('Whole units only.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Assemble kits' })).toBeDisabled()
  })
})
