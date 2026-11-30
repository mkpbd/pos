import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { exactPackCount, packPrice, packQuantity, packUnitCost, packValues } from '@/components/common/line-values'
import { branchesWithStores, stockManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * SC8 (replaces the ST2c front-end "Pack" helper): purchase order and receipt lines entered in a
 * pack (carton of 24) are sent as packs — pack_barcode_id + pack_quantity (+ pack_unit_cost) —
 * and the server derives quantity and unit cost in stock units.
 */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const supplier = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills', is_active: true }
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const juiceProduct = {
  id: 'p-1', name: 'Mango Juice 1L', type: 'standard', track_stock: true, track_batches: false, is_active: true,
  unit: { id: 'u-1', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
  variants: [{
    id: 'v-1', sku: 'JUICE-1L', name: null, option_values: {}, purchase_price: '20.0000', is_active: true,
    barcodes: ['111', 'CARTON-24'], packs: [{ id: 'pk-24', barcode: 'CARTON-24', units: '24.000', pack_name: 'Carton' }],
  }],
}

describe('pack maths', () => {
  it('multiplies packs exactly and divides the pack price to 4 decimals, half up', () => {
    expect(packQuantity('2', '24.000')).toBe('48')
    expect(packQuantity('1.5', '12')).toBe('18')
    expect(packQuantity('', '24')).toBeNull()
    expect(packQuantity('x', '24')).toBeNull()
    expect(packUnitCost('480', '24.000')).toBe('20')
    expect(packUnitCost('100', '3')).toBe('33.3333')
    expect(packUnitCost('50', '3')).toBe('16.6667')
    expect(packUnitCost('1.00', '0')).toBeNull()
  })

  it('prices a pack from the unit cost and counts whole packs exactly', () => {
    expect(packPrice('20.8333', '24')).toBe('499.9992')
    expect(packPrice('1.2345', '2.5')).toBe('3.0863')
    expect(packPrice('', '24')).toBeNull()
    expect(exactPackCount('240', '24.000')).toBe('10')
    expect(exactPackCount('36', '24')).toBe('1.5')
    expect(exactPackCount('25', '24')).toBeNull()
    expect(exactPackCount('5', '0')).toBeNull()
  })

  it("takes an order line's pack for whole packs and pieces otherwise", () => {
    const line = { pack_barcode_id: 'pk-24', units_per_pack: '24.000', pack_name: 'Carton', pack_unit_cost: null, unit_cost: '20.0000' }
    expect(packValues(line, '240.000')).toEqual({ pack_barcode_id: 'pk-24', units_per_pack: '24', pack_name: 'Carton', pack_quantity: '10', pack_unit_cost: '480' })
    expect(packValues({ ...line, pack_unit_cost: '470.0000' }, '48')).toMatchObject({ pack_quantity: '2', pack_unit_cost: '470' })
    expect(packValues(line, '25.000')).toEqual({ pack_barcode_id: '' })
    expect(packValues({ ...line, pack_barcode_id: null }, '240')).toEqual({})
  })
})

function orderRoutes(onPost: (body: { lines: Record<string, unknown>[] }) => void) {
  return mockApi({
    'GET /auth/me': ok(stockManager()),
    'GET /suppliers': paged([supplier]),
    'GET /branches': paged(branchesWithStores()),
    'GET /products': ok([juiceProduct]),
    'GET /purchasing/supplier-products/lookup': ok([]),
    'POST /purchasing/orders': (init) => {
      onPost(JSON.parse(String(init.body)))
      return ok({ id: 'po-1', number: 'PO-000001', status: 'draft', supplier, store: null, lines: [] })
    },
    'GET /purchasing/orders/po-1': ok({ id: 'po-1', number: 'PO-000001', status: 'draft', supplier, lines: [] }),
  })
}

async function pickJuiceInCartons(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('combobox', { name: 'Product of line 1' }))
  await user.click(await screen.findByRole('option', { name: /Mango Juice 1L/ }))
  const unit = screen.getByRole('combobox', { name: 'Unit of line 1' })
  expect(unit).toHaveTextContent('Pieces (pcs)')
  expect(screen.queryByLabelText('Packs of line 1')).not.toBeInTheDocument()
  await user.click(unit)
  await user.click(await screen.findByRole('option', { name: 'Carton (24)' }))
}

async function saveDraft(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('combobox', { name: 'Supplier' }))
  await user.click(await screen.findByRole('option', { name: /Local Mills/ }))
  await user.click(screen.getByRole('combobox', { name: 'Store' }))
  await user.click(await screen.findByRole('option', { name: /Shop floor/ }))
  await user.click(screen.getByRole('button', { name: 'Save draft' }))
}

describe('Purchase order lines in cartons', () => {
  it('enters cartons and the price per carton, shows the pieces, and posts the pack', async () => {
    const user = userEvent.setup()
    let posted: { lines: Record<string, unknown>[] } | undefined
    orderRoutes((body) => (posted = body))
    renderRoutes(routes, '/purchasing/orders/new')

    await pickJuiceInCartons(user)
    // The product's cost (20 / pc) becomes the price per carton (480).
    expect(screen.getByLabelText('Price per pack of line 1')).toHaveValue('480')
    expect(screen.queryByLabelText('Quantity of line 1')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Unit cost of line 1')).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Packs of line 1'), '3')
    const price = screen.getByLabelText('Price per pack of line 1')
    await user.clear(price)
    await user.type(price, '500')
    expect(screen.getByLabelText('In pieces, line 1')).toHaveTextContent('= 72 pcs @ 20.8333 / pcs')

    await saveDraft(user)
    await waitFor(() => expect(posted?.lines[0]).toMatchObject({ variant_id: 'v-1', pack_barcode_id: 'pk-24', pack_quantity: '3', pack_unit_cost: '500' }))
    expect(posted?.lines[0]).not.toHaveProperty('quantity')
    expect(posted?.lines[0]).not.toHaveProperty('unit_cost')
  })

  it('keeps the derived pieces when switching back, and posts pieces explicitly', async () => {
    const user = userEvent.setup()
    let posted: { lines: Record<string, unknown>[] } | undefined
    orderRoutes((body) => (posted = body))
    renderRoutes(routes, '/purchasing/orders/new')

    await pickJuiceInCartons(user)
    await user.type(screen.getByLabelText('Packs of line 1'), '2')
    await user.click(screen.getByRole('combobox', { name: 'Unit of line 1' }))
    await user.click(await screen.findByRole('option', { name: 'Pieces (pcs)' }))
    expect(screen.getByLabelText('Quantity of line 1')).toHaveValue('48')
    expect(screen.getByLabelText('Unit cost of line 1')).toHaveValue('20')

    await saveDraft(user)
    await waitFor(() => expect(posted?.lines[0]).toMatchObject({ variant_id: 'v-1', quantity: '48', unit_cost: '20', pack_barcode_id: null }))
    expect(posted?.lines[0]).not.toHaveProperty('pack_quantity')
  })

  it('asks for the number of cartons', async () => {
    const user = userEvent.setup()
    let posted: unknown
    orderRoutes((body) => (posted = body))
    renderRoutes(routes, '/purchasing/orders/new')

    await pickJuiceInCartons(user)
    await saveDraft(user)
    expect(await screen.findByText('A positive number of packs (up to 3 decimals).')).toBeInTheDocument()
    expect(posted).toBeUndefined()
  })
})

const juice = { id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_batches: false }
const tea = { id: 'v-2', product_name: 'Tea 200g', variant_name: null, sku: 'TEA-200', unit_code: 'pcs', allow_decimal: false, track_batches: false }
const lineTotals = { tax_rate: '0.0000', discount_percent: '0.0000', bonus_quantity: '0.000', line_subtotal: '4800.00', line_tax: '0.00', line_total: '4800.00' }
const order = {
  id: 'po-1', number: 'PO-000001', status: 'ordered', supplier, store, currency: 'BDT', subtotal: '5760.00', tax_total: '0.00', total: '5760.00',
  notes: null, created_at: '2026-11-20T00:00:00Z', order_date: '2026-11-20', expected_date: null, ordered_at: '2026-11-20T00:00:00Z',
  lines: [
    // 10 cartons of 24 at 480 a carton, nothing received yet.
    { ...lineTotals, id: 'pol-1', variant: juice, quantity: '240.000', received_quantity: '0.000', unit_cost: '20.0000', pack_barcode_id: 'pk-24', pack_quantity: '10.000', units_per_pack: '24.000', pack_name: 'Carton', pack_unit_cost: '480.0000' },
    // 4 boxes of 12; 31 pieces received, 17 open — not whole boxes, so pieces.
    { ...lineTotals, id: 'pol-2', variant: tea, quantity: '48.000', received_quantity: '31.000', unit_cost: '20.0000', pack_barcode_id: 'pk-12', pack_quantity: '4.000', units_per_pack: '12.000', pack_name: 'Box', pack_unit_cost: null },
  ],
}
const receipt = {
  id: 'gr-1', number: 'GRN-000001', purchase_order_id: 'po-1', status: 'posted', supplier, store, currency: 'BDT', subtotal: '4800.00', tax_total: '0.00', total: '4800.00',
  notes: null, created_at: '2026-11-21T00:00:00Z', supplier_invoice_number: null, invoice_date: '2026-11-21', due_date: null,
  lines: [{ ...order.lines[0], id: 'grl-1', received_quantity: undefined, returned_quantity: '0.000', purchase_order_line_id: 'pol-1' }],
}

describe('Receiving against an order in cartons', () => {
  it("defaults to the order's carton, falls back to pieces for part packs, and shows cartons on the receipt", async () => {
    const user = userEvent.setup()
    let posted: { lines: Record<string, unknown>[] } | undefined
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/orders/po-1': ok(order),
      'GET /purchasing/approval-settings': ok({ auto_approve_limit: '10000.00', manager_limit: '100000.00', require_po_approval: true, price_tolerance_percent: '2.00', inspection_required: false }),
      'GET /suppliers': paged([supplier]),
      'GET /branches': paged(branchesWithStores()),
      'POST /purchasing/receipts': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(receipt)
      },
      'GET /purchasing/receipts/gr-1': ok(receipt),
    })
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    expect(await screen.findByRole('combobox', { name: 'Unit of line 1' })).toHaveTextContent('Carton (24)')
    expect(screen.getByLabelText('Packs of line 1')).toHaveValue('10')
    expect(screen.getByLabelText('Price per pack of line 1')).toHaveValue('480')
    expect(screen.getByLabelText('In pieces, line 1')).toHaveTextContent('= 240 pcs @ 20.0000 / pcs · max 240')
    expect(screen.getByLabelText('Quantity of line 2')).toHaveValue('17')
    expect(screen.queryByRole('combobox', { name: 'Unit of line 2' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    await waitFor(() => expect(posted?.lines).toHaveLength(2))
    expect(posted?.lines[0]).toMatchObject({ variant_id: 'v-1', purchase_order_line_id: 'pol-1', pack_barcode_id: 'pk-24', pack_quantity: '10', pack_unit_cost: '480' })
    expect(posted?.lines[0]).not.toHaveProperty('quantity')
    expect(posted?.lines[1]).toMatchObject({ variant_id: 'v-2', purchase_order_line_id: 'pol-2', quantity: '17', unit_cost: '20', pack_barcode_id: null })

    expect(await screen.findByText('10 Carton × 24 = 240 pcs')).toBeInTheDocument()
    expect(screen.getByText('480.00 / carton')).toBeInTheDocument()
  })
})
