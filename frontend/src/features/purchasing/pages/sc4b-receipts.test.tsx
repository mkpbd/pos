import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { branchesWithStores, makeCurrentUser, STOCK_MANAGER_PERMISSIONS, stockManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** SC4b: whole-bill discount and the receipt ↔ purchase order price check. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const approver = () => makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'purchases.approve'] })

const supplier = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const juice = { id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_batches: false }
const rice = { id: 'v-2', product_name: 'Miniket Rice', variant_name: null, sku: 'RICE-KG', unit_code: 'kg', allow_decimal: true, track_batches: false }

// Ordered nets: juice 100 less 5 % = 95; rice 60.
const juiceLine = {
  id: 'pol-1', variant: juice, quantity: '10.000', received_quantity: '0.000', unit_cost: '100.0000', tax_rate: '15.0000',
  discount_percent: '5.0000', bonus_quantity: '1.000', line_subtotal: '950.00', line_tax: '142.50', line_total: '1092.50',
}
const riceLine = {
  id: 'pol-2', variant: rice, quantity: '50.000', received_quantity: '20.000', unit_cost: '60.0000', tax_rate: '0.0000',
  discount_percent: '0.0000', bonus_quantity: '2.000', line_subtotal: '3000.00', line_tax: '0.00', line_total: '3000.00',
}
const order = {
  id: 'po-1', number: 'PO-000001', status: 'ordered', supplier, store, currency: 'BDT', subtotal: '3950.00', tax_total: '142.50', total: '4092.50',
  notes: null, created_at: '2026-11-20T00:00:00Z', order_date: '2026-11-20', expected_date: null, ordered_at: '2026-11-20T00:00:00Z',
  lines: [juiceLine, riceLine],
}
const receipt = {
  id: 'gr-1', number: 'GRN-000001', purchase_order_id: 'po-1', supplier, store, currency: 'BDT', subtotal: '2475.00', tax_total: '128.25', total: '2603.25',
  notes: null, created_at: '2026-11-21T00:00:00Z', supplier_invoice_number: 'LM-1', invoice_date: '2026-11-21', due_date: null,
  bill_discount_type: 'percent', bill_discount_value: '10.00', bill_discount_total: '275.00', variance_approved_by: null, variance_approved_at: null,
  lines: [
    { ...juiceLine, id: 'grl-1', received_quantity: undefined, returned_quantity: '0.000', effective_unit_cost: '77.7273', bill_discount_amount: '95.00', ordered_unit_cost: '95.0000', price_variance_percent: '0.00', line_subtotal: '855.00', line_tax: '128.25', line_total: '983.25' },
    { ...riceLine, id: 'grl-2', quantity: '30.000', received_quantity: undefined, bonus_quantity: '0.000', returned_quantity: '0.000', effective_unit_cost: '54.0000', bill_discount_amount: '180.00', ordered_unit_cost: '60.0000', price_variance_percent: '0.00', line_subtotal: '1620.00', line_tax: '0.00', line_total: '1620.00' },
  ],
}
const settings = { auto_approve_limit: '10000.00', manager_limit: '100000.00', require_po_approval: true, price_tolerance_percent: '2.00', currency: 'BDT' }

function receiveRoutes(onPost: (body: Record<string, unknown>) => ReturnType<typeof ok>, user = stockManager()) {
  return mockApi({
    'GET /auth/me': ok(user),
    'GET /purchasing/orders/po-1': ok(order),
    'GET /purchasing/approval-settings': ok(settings),
    'GET /suppliers': paged([{ ...supplier, is_active: true }]),
    'GET /branches': paged(branchesWithStores()),
    'POST /purchasing/receipts': (init) => onPost(JSON.parse(String(init.body))),
    'GET /purchasing/receipts/gr-1': ok(receipt),
  })
}

async function priceJuiceAt(user: ReturnType<typeof userEvent.setup>, cost: string) {
  const field = await screen.findByLabelText('Unit cost of line 1')
  await user.clear(field)
  await user.type(field, cost)
}

describe('Bill discount on a receipt', () => {
  it('previews the discount spread over the lines before VAT and posts it', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    receiveRoutes((body) => {
      posted = body
      return ok(receipt)
    })
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    expect(await screen.findByRole('heading', { name: 'Receive PO-000001' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Bill discount'), '10')
    await user.click(screen.getByRole('combobox', { name: 'Bill discount as' }))
    await user.click(await screen.findByRole('option', { name: 'Percent (%)' }))

    // Nets 950 + 1800 = 2750; 10 % = 275 → 95 / 180; VAT on 855 = 128.25.
    expect(screen.getByLabelText('Previewed bill discount')).toHaveTextContent('275.00')
    const preview = screen.getByRole('table', { name: 'Line totals' })
    expect(within(preview).getByRole('row', { name: 'Mango Juice 1L' })).toHaveTextContent('855.00')
    expect(within(preview).getByRole('row', { name: 'Mango Juice 1L' })).toHaveTextContent('128.25')
    expect(screen.getByTestId('effective-cost-0')).toHaveTextContent('77.7273')
    expect(screen.getByTestId('effective-cost-1')).toHaveTextContent('54.0000')
    expect(screen.getByLabelText('Previewed total')).toHaveTextContent('BDT 2,603.25')

    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    await waitFor(() => expect(posted?.bill_discount).toEqual({ type: 'percent', value: '10' }))
    expect(posted).not.toHaveProperty('approve_variance')
    expect(await screen.findByRole('heading', { name: 'GRN-000001' })).toBeInTheDocument()
  })

  it('refuses a discount above the lines’ net total before posting', async () => {
    const user = userEvent.setup()
    let posted: unknown
    receiveRoutes((body) => {
      posted = body
      return ok(receipt)
    })
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    await user.type(await screen.findByLabelText('Bill discount'), '2750.01')
    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    expect(await screen.findByText("The bill discount is more than the lines' net total.")).toBeInTheDocument()
    expect(posted).toBeUndefined()
  })
})

describe('Price check against the order', () => {
  it('shows the ordered price and a red badge above the tolerance; an approver confirms and posts with approve_variance', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    receiveRoutes((body) => {
      posted = body
      return ok(receipt)
    }, approver())
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    expect(await screen.findByTestId('ordered-price-0')).toHaveTextContent('95.0000')
    expect(screen.queryByText(/over order/)).not.toBeInTheDocument()
    // 102 less 5 % = 96.90: +2.00 %, within the tolerance.
    await priceJuiceAt(user, '102')
    expect(screen.queryByText(/over order/)).not.toBeInTheDocument()
    // 104 less 5 % = 98.80: +4.00 %.
    await priceJuiceAt(user, '104')
    expect(screen.getByTestId('ordered-price-0')).toHaveTextContent('+4.00 % over order')

    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    const dialog = await screen.findByRole('dialog', { name: 'Approve prices above the order?' })
    expect(within(dialog).getByRole('list', { name: 'Prices above the order' })).toHaveTextContent('Mango Juice 1L: ordered 95.0000, received 98.8000 (+4.00 %)')
    expect(posted).toBeUndefined()
    await user.click(within(dialog).getByRole('button', { name: 'Approve and post' }))
    await waitFor(() => expect(posted?.approve_variance).toBe(true))
  })

  it('tells a user without purchases.approve that a manager must approve, and posts nothing', async () => {
    const user = userEvent.setup()
    let posted: unknown
    receiveRoutes((body) => {
      posted = body
      return ok(receipt)
    })
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    await priceJuiceAt(user, '104')
    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('A manager must approve prices above the order')
    expect(within(alert).getByRole('list', { name: 'Prices above the order' })).toHaveTextContent('Mango Juice 1L')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(posted).toBeUndefined()

    // A lower price is fine.
    await priceJuiceAt(user, '90')
    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    await waitFor(() => expect(posted).toBeDefined())
  })

  it('shows a PRICE_VARIANCE refusal from the server with its lines', async () => {
    const user = userEvent.setup()
    receiveRoutes(() => fail(422, 'PRICE_VARIANCE', "Prices above the purchase order by more than 2.00 % need a manager's approval.", {
      lines: [{ line: 1, variant_id: 'v-2', ordered: '60.0000', received: '62.0000', variance_percent: '3.33' }],
    }))
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    await screen.findByRole('heading', { name: 'Receive PO-000001' })
    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('A manager must approve prices above the order')
    expect(alert).toHaveTextContent('Miniket Rice: ordered 60.0000, received 62.0000 (+3.33 %)')
  })
})

describe('Receipt detail (SC4b)', () => {
  it('shows the bill discount, ordered prices with the variance, and who approved it', async () => {
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/receipts/gr-1': ok({
        ...receipt,
        variance_approved_by: { id: 'u-8', name: 'Babul Manager' },
        variance_approved_at: '2026-11-21T06:00:00Z',
        lines: [{ ...receipt.lines[0], unit_cost: '104.0000', price_variance_percent: '4.00' }, receipt.lines[1]],
      }),
    })
    renderRoutes(routes, '/purchasing/receipts/gr-1')

    expect(await screen.findByRole('row', { name: 'Bill discount' })).toHaveTextContent('Bill discount (10 %)')
    expect(screen.getByRole('row', { name: 'Bill discount' })).toHaveTextContent('275.00')
    expect(screen.getByRole('columnheader', { name: 'Ordered price' })).toBeInTheDocument()
    const juiceRow = screen.getAllByRole('row').find((r) => r.textContent?.includes('Mango Juice 1L')) as HTMLElement
    expect(juiceRow).toHaveTextContent('95.0000')
    expect(juiceRow).toHaveTextContent('+4.00 %')
    expect(juiceRow).toHaveTextContent('95.00')
    expect(screen.getByText(/Price variance approved by/)).toHaveTextContent('Price variance approved by Babul Manager on')
  })

  it('shows the catalog warnings of a direct receipt as a notice after posting', async () => {
    const user = userEvent.setup()
    const direct = { ...receipt, purchase_order_id: null, bill_discount_type: null, bill_discount_value: null, bill_discount_total: '0.00', lines: [{ ...receipt.lines[0], ordered_unit_cost: null, price_variance_percent: null, bill_discount_amount: '0.00' }] }
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers': paged([{ ...supplier, is_active: true }]),
      'GET /branches': paged(branchesWithStores()),
      'GET /products': ok([{
        id: 'p-1', name: 'Mango Juice 1L', type: 'standard', track_stock: true, track_batches: false, is_active: true,
        unit: { id: 'u-1', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
        variants: [{ id: 'v-1', sku: 'JUICE-1L', name: null, option_values: {}, purchase_price: '100.0000', is_active: true }],
      }]),
      'GET /purchasing/supplier-products/lookup': ok([]),
      'POST /purchasing/receipts': ok({ ...direct, warnings: [{ code: 'ABOVE_CATALOG_PRICE', line: 0, variant_id: 'v-1', catalog_unit_cost: '90.0000', received: '100.0000', variance_percent: '11.11', message: "Mango Juice 1L: 100.0000 is 11.11 % above the supplier's catalog price 90.0000." }] }),
      'GET /purchasing/receipts/gr-1': ok(direct),
    })
    renderRoutes(routes, '/purchasing/receipts/new')

    await user.click(await screen.findByRole('combobox', { name: 'Product of line 1' }))
    await user.click(await screen.findByRole('option', { name: /Mango Juice 1L/ }))
    await user.type(screen.getByLabelText('Quantity of line 1'), '10')
    await priceJuiceAt(user, '100')
    await user.click(screen.getByRole('combobox', { name: 'Supplier' }))
    await user.click(await screen.findByRole('option', { name: /Local Mills/ }))
    await user.click(screen.getByRole('combobox', { name: 'Store' }))
    await user.click(await screen.findByRole('option', { name: /Shop floor/ }))
    // No order: no ordered-price column.
    expect(screen.queryByRole('columnheader', { name: 'Ordered price' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Post receipt' }))

    expect(await screen.findByRole('heading', { name: 'GRN-000001' })).toBeInTheDocument()
    expect(screen.getByText(/Posted, with notes to check/).closest('[role="status"]')).toHaveTextContent("Mango Juice 1L: 100.0000 is 11.11 % above the supplier's catalog price 90.0000.")
  })
})
