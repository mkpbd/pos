import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { acceptedQuantity, emptyLine, withAcceptedQuantity } from '@/components/common/line-values'
import { linesSchema, toApiLine } from '@/features/inventory/lines'
import { rejectionErrors } from '@/features/purchasing/quality'
import { owner } from '@/features/procurement/test-data'
import { branchesWithStores, makeCurrentUser, STOCK_MANAGER_PERMISSIONS, stockManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** SC5 §3: the quality check at receiving — rejected quantities, two-step inspection, the rejection note and the setting. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const inspector = () => makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'purchases.inspect'] })

const supplier = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const juice = { id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_batches: false }
const rice = { id: 'v-2', product_name: 'Miniket Rice', variant_name: null, sku: 'RICE-KG', unit_code: 'kg', allow_decimal: true, track_batches: false }

// Juice: 10 at 100 less 5 % = 95 net, VAT 15 %; rice: 30 open at 60, no VAT.
const juiceLine = {
  id: 'pol-1', variant: juice, quantity: '10.000', received_quantity: '0.000', unit_cost: '100.0000', tax_rate: '15.0000',
  discount_percent: '5.0000', bonus_quantity: '0.000', line_subtotal: '950.00', line_tax: '142.50', line_total: '1092.50',
}
const riceLine = {
  id: 'pol-2', variant: rice, quantity: '50.000', received_quantity: '20.000', unit_cost: '60.0000', tax_rate: '0.0000',
  discount_percent: '0.0000', bonus_quantity: '0.000', line_subtotal: '3000.00', line_tax: '0.00', line_total: '3000.00',
}
const order = {
  id: 'po-1', number: 'PO-000001', status: 'ordered', supplier, store, currency: 'BDT', subtotal: '3950.00', tax_total: '142.50', total: '4092.50',
  notes: null, created_at: '2026-11-20T00:00:00Z', order_date: '2026-11-20', expected_date: null, ordered_at: '2026-11-20T00:00:00Z',
  lines: [juiceLine, riceLine],
}
const receipt = {
  id: 'gr-1', number: 'GRN-000001', purchase_order_id: 'po-1', supplier, store, currency: 'BDT', subtotal: '2560.00', tax_total: '114.00', total: '2674.00',
  notes: null, created_at: '2026-11-21T00:00:00Z', supplier_invoice_number: 'LM-1', invoice_date: '2026-11-21', due_date: null, status: 'posted',
  bill_discount_total: '0.00',
  lines: [
    { ...juiceLine, id: 'grl-1', received_quantity: undefined, returned_quantity: '0.000', rejected_quantity: '2.000', rejection_reason: 'damaged', rejection_note: 'Crushed cartons', line_subtotal: '760.00', line_tax: '114.00', line_total: '874.00' },
    { ...riceLine, id: 'grl-2', quantity: '30.000', received_quantity: undefined, returned_quantity: '0.000', rejected_quantity: '0.000', rejection_reason: null, rejection_note: null, line_subtotal: '1800.00', line_tax: '0.00', line_total: '1800.00' },
  ],
}
const awaiting = {
  ...receipt, status: 'awaiting_inspection', subtotal: '2750.00', tax_total: '142.50', total: '2892.50',
  lines: receipt.lines.map((l) => ({ ...l, rejected_quantity: '0.000', rejection_reason: null, rejection_note: null })),
}
const settings = (over: Record<string, unknown> = {}) => ({ auto_approve_limit: '10000.00', manager_limit: '100000.00', require_po_approval: true, price_tolerance_percent: '2.00', inspection_required: false, currency: 'BDT', ...over })

function receiveRoutes(onPost: (body: Record<string, unknown>) => ReturnType<typeof ok>, inspection = false, after: unknown = receipt) {
  return mockApi({
    'GET /auth/me': ok(stockManager()),
    'GET /purchasing/orders/po-1': ok(order),
    'GET /purchasing/approval-settings': ok(settings({ inspection_required: inspection })),
    'GET /suppliers': paged([{ ...supplier, is_active: true }]),
    'GET /branches': paged(branchesWithStores()),
    'POST /purchasing/receipts': (init) => onPost(JSON.parse(String(init.body))),
    'GET /purchasing/receipts/gr-1': ok(after),
  })
}

describe('Accepted quantity maths', () => {
  it('accepted = delivered − rejected, exactly; invalid or too many rejected → null', () => {
    expect(acceptedQuantity('10', '2.5')).toBe('7.5')
    expect(acceptedQuantity('10.000', '')).toBe('10')
    expect(acceptedQuantity('3', '3')).toBe('0')
    expect(acceptedQuantity('2', '3')).toBeNull()
    expect(acceptedQuantity('10', 'x')).toBeNull()
    expect(withAcceptedQuantity({ quantity: '10', rejected_quantity: '4' }).quantity).toBe('6')
    expect(withAcceptedQuantity({ quantity: '10', rejected_quantity: '' }).quantity).toBe('10')
  })

  it('checks a rejection: a quantity up to the delivered one, whole units, and a reason', () => {
    expect(rejectionErrors({ quantity: '10', rejected: '', reason: '', note: '' })).toEqual({})
    expect(rejectionErrors({ quantity: '10', rejected: '11', reason: 'damaged', note: '' })).toEqual({ rejected_quantity: 'At most the delivered quantity.' })
    expect(rejectionErrors({ quantity: '10', rejected: '1.5', reason: 'damaged', note: '', allowDecimal: false, unit: 'pcs' })).toEqual({ rejected_quantity: 'Whole pcs only.' })
    expect(rejectionErrors({ quantity: '10', rejected: '2', reason: '', note: '' })).toEqual({ rejection_reason: 'Choose a reason.' })
    expect(rejectionErrors({ quantity: '10', rejected: '0', reason: '', note: '' })).toEqual({})
  })

  it('asks serials for the accepted units (plus free ones) and sends the rejection with the line', () => {
    const variant = { id: 'v-9', label: 'Phone X', sku: 'PX', unit_code: 'pcs', allow_decimal: false, track_stock: true, track_batches: false, track_serials: true, tax_rate: null }
    const line = { ...emptyLine(), variant, quantity: '3', unit_cost: '100', bonus_quantity: '1', rejected_quantity: '1', rejection_reason: 'damaged', rejection_note: '', serials: ['A', 'B', 'C'] }
    const options = { cost: 'required', discount: true, serials: 'in', quality: true } as const
    expect(linesSchema(options).safeParse([line]).success).toBe(true)
    const short = linesSchema(options).safeParse([{ ...line, serials: ['A', 'B'] }])
    expect(short.success).toBe(false)
    expect(short.error?.issues[0]?.message).toBe('Enter 3 serial numbers (2 entered).')

    expect(toApiLine(line, options)).toMatchObject({ quantity: '3', rejected_quantity: '1', rejection_reason: 'damaged', rejection_note: null })
    expect(toApiLine({ ...line, rejected_quantity: '0' }, options)).not.toHaveProperty('rejected_quantity')
    expect(toApiLine(line, { ...options, quality: false })).not.toHaveProperty('rejected_quantity')
  })
})

describe('Receive form — quality check (one step)', () => {
  it('shows the accepted quantity, previews totals on it, needs a reason and posts the rejection', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    receiveRoutes((body) => {
      posted = body
      return ok(receipt)
    })
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    expect(await screen.findByRole('heading', { name: 'Receive PO-000001' })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: 'Quality check of line 1' })).toHaveTextContent('Quality check')
    expect(screen.getByLabelText('Accepted of line 1')).toHaveTextContent('Accepted: 10 pcs')
    await user.type(screen.getByLabelText('Rejected of line 1'), '2')
    expect(screen.getByLabelText('Accepted of line 1')).toHaveTextContent('Accepted: 8 pcs')

    // 8 × 95 = 760 + 15 % VAT 114 = 874; rice 30 × 60 = 1800.
    const preview = screen.getByRole('table', { name: 'Line totals' })
    expect(within(preview).getByRole('row', { name: 'Mango Juice 1L' })).toHaveTextContent('874.00')
    expect(screen.getByLabelText('Previewed total')).toHaveTextContent('BDT 2,674.00')

    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    expect(await screen.findByText('Choose a reason.')).toBeInTheDocument()
    expect(posted).toBeUndefined()

    await user.click(screen.getByRole('combobox', { name: 'Rejection reason of line 1' }))
    await user.click(await screen.findByRole('option', { name: 'Damaged' }))
    await user.type(screen.getByLabelText('Rejection note of line 1'), 'Crushed cartons')
    await user.click(screen.getByRole('button', { name: 'Post receipt' }))

    await waitFor(() => expect(posted).toBeDefined())
    const lines = posted?.lines as Record<string, unknown>[]
    expect(lines[0]).toMatchObject({ purchase_order_line_id: 'pol-1', quantity: '10', rejected_quantity: '2', rejection_reason: 'damaged', rejection_note: 'Crushed cartons' })
    expect(lines[1]).not.toHaveProperty('rejected_quantity')
    expect(await screen.findByRole('heading', { name: 'GRN-000001' })).toBeInTheDocument()
  })

  it('refuses rejecting more than was delivered', async () => {
    const user = userEvent.setup()
    let posted: unknown
    receiveRoutes((body) => {
      posted = body
      return ok(receipt)
    })
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    await user.type(await screen.findByLabelText('Rejected of line 2'), '30.5')
    expect(screen.getByLabelText('Accepted of line 2')).toHaveTextContent('Accepted: — kg')
    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    expect(await screen.findByText('At most the delivered quantity.')).toBeInTheDocument()
    expect(posted).toBeUndefined()
  })
})

describe('Two-step inspection', () => {
  it('with inspection on, the form says so, hides the rejection fields and saves the receipt as awaiting', async () => {
    const user = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    receiveRoutes((body) => {
      posted = body
      return ok(awaiting)
    }, true, awaiting)
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    expect(await screen.findByText('Goes to inspection — stock is added after the check.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Rejected of line 1')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save for inspection' }))

    await waitFor(() => expect(posted).toBeDefined())
    expect((posted as { lines: Record<string, unknown>[] }).lines[0]).not.toHaveProperty('rejected_quantity')
    expect(await screen.findByRole('heading', { name: 'GRN-000001' })).toBeInTheDocument()
    expect(screen.getByText('Awaiting inspection')).toBeInTheDocument()
    expect(screen.getByText(/Nothing is in stock or owed/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Return goods' })).not.toBeInTheDocument()
    // Only an inspector can inspect; a receiver can still discard.
    expect(screen.queryByRole('button', { name: 'Inspect' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument()
  })

  it('lists receipts awaiting inspection on their own tab', async () => {
    const user = userEvent.setup()
    const statuses: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/receipts': (_init, url) => {
        statuses.push(url.searchParams.get('status'))
        return paged(url.searchParams.get('status') === 'awaiting_inspection' ? [awaiting] : [receipt])
      },
    })
    renderRoutes(routes, '/purchasing/receipts')

    expect(await screen.findByRole('link', { name: 'GRN-000001' })).toBeInTheDocument()
    expect(screen.queryByText('Awaiting inspection', { selector: '[data-slot=badge]' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Awaiting inspection' }))
    await waitFor(() => expect(statuses).toContain('awaiting_inspection'))
    expect(await screen.findByText('Awaiting inspection', { selector: '[data-slot=badge]' })).toBeInTheDocument()
    expect(statuses[0]).toBeNull()
  })

  it('inspects: checks the rejections, then accepts and posts once with an idempotency key', async () => {
    const user = userEvent.setup()
    let current: Record<string, unknown> = awaiting
    let posted: Record<string, unknown> | undefined
    let key: string | null = null
    mockApi({
      'GET /auth/me': ok(inspector()),
      'GET /purchasing/receipts/gr-1': () => ok(current),
      'POST /purchasing/receipts/gr-1/inspect': (init) => {
        posted = JSON.parse(String(init.body))
        key = new Headers(init.headers).get('Idempotency-Key')
        current = receipt
        return ok(receipt)
      },
    })
    renderRoutes(routes, '/purchasing/receipts/gr-1')

    await user.click(await screen.findByRole('button', { name: 'Inspect' }))
    const dialog = await screen.findByRole('dialog', { name: 'Inspect GRN-000001' })
    const rejected = within(dialog).getByLabelText('Rejected of line 1')
    await user.type(rejected, '11')
    await user.click(within(dialog).getByRole('button', { name: 'Accept and post' }))
    expect(await within(dialog).findByText('At most the delivered quantity.')).toBeInTheDocument()
    await user.clear(rejected)
    await user.type(rejected, '2')
    expect(within(dialog).getByLabelText('Accepted of line 1')).toHaveTextContent('Accepted: 8 pcs')
    await user.click(within(dialog).getByRole('button', { name: 'Accept and post' }))
    expect(await within(dialog).findByText('Choose a reason.')).toBeInTheDocument()
    expect(posted).toBeUndefined()

    await user.click(within(dialog).getByRole('combobox', { name: 'Rejection reason of line 1' }))
    await user.click(await screen.findByRole('option', { name: 'Expired' }))
    await user.click(within(dialog).getByRole('button', { name: 'Accept and post' }))

    await waitFor(() => expect(posted).toBeDefined())
    // Lines left out are accepted in full.
    expect(posted).toEqual({ lines: [{ line_id: 'grl-1', rejected_quantity: '2', rejection_reason: 'expired', rejection_note: null }] })
    expect(key).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByRole('button', { name: 'Return goods' })).toBeInTheDocument()
    expect(screen.queryByText(/Nothing is in stock or owed/)).not.toBeInTheDocument()
  })

  it('asks which serials of a serial-tracked line are accepted when part of it is rejected', async () => {
    const user = userEvent.setup()
    let posted: unknown
    const phone = { ...juice, id: 'v-3', product_name: 'Phone X', sku: 'PX', track_serials: true }
    mockApi({
      'GET /auth/me': ok(inspector()),
      'GET /purchasing/receipts/gr-1': ok({ ...awaiting, lines: [{ ...awaiting.lines[0], variant: phone, quantity: '3.000', serials: ['S1', 'S2', 'S3'] }] }),
      'POST /purchasing/receipts/gr-1/inspect': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(receipt)
      },
    })
    renderRoutes(routes, '/purchasing/receipts/gr-1')

    await user.click(await screen.findByRole('button', { name: 'Inspect' }))
    const dialog = await screen.findByRole('dialog', { name: 'Inspect GRN-000001' })
    expect(within(dialog).queryByRole('button', { name: 'Accepted serials of line 1' })).not.toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Rejected of line 1'), '1')
    await user.click(within(dialog).getByRole('combobox', { name: 'Rejection reason of line 1' }))
    await user.click(await screen.findByRole('option', { name: 'Damaged' }))
    expect(within(dialog).getByRole('button', { name: 'Accepted serials of line 1' })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Accept and post' }))
    expect(await within(dialog).findByText('Keep the 2 accepted serial numbers (3 chosen).')).toBeInTheDocument()
    expect(posted).toBeUndefined()
  })

  it('discards a receipt awaiting inspection and goes back to the list', async () => {
    const user = userEvent.setup()
    let discarded = false
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/receipts/gr-1': ok(awaiting),
      'POST /purchasing/receipts/gr-1/discard': () => {
        discarded = true
        return ok(null)
      },
      'GET /purchasing/receipts': paged([]),
    })
    renderRoutes(routes, '/purchasing/receipts/gr-1')

    await user.click(await screen.findByRole('button', { name: 'Discard' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Discard GRN-000001?' })
    await user.click(within(confirm).getByRole('button', { name: 'Discard receipt' }))
    await waitFor(() => expect(discarded).toBe(true))
    expect(await screen.findByText('No goods received yet')).toBeInTheDocument()
  })
})

describe('Receipt detail — rejected lines and the rejection note', () => {
  it('shows the rejected quantity with its reason and prints the rejection note', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/receipts/gr-1': ok(receipt),
    })
    renderRoutes(routes, '/purchasing/receipts/gr-1')

    expect(await screen.findByRole('columnheader', { name: 'Rejected' })).toBeInTheDocument()
    const juiceRow = screen.getAllByRole('row').find((r) => r.textContent?.includes('Mango Juice 1L')) as HTMLElement
    expect(juiceRow).toHaveTextContent('2 · Damaged (Crushed cartons)')
    await user.click(screen.getByRole('button', { name: 'Print rejection note' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/purchasing/receipts/gr-1/rejection-note'))).toBe(true))
  })

  it('has no rejection note without rejected lines', async () => {
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/receipts/gr-1': ok({ ...receipt, lines: awaiting.lines }),
    })
    renderRoutes(routes, '/purchasing/receipts/gr-1')

    expect(await screen.findByRole('heading', { name: 'GRN-000001' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Print rejection note' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Rejected' })).not.toBeInTheDocument()
  })
})

describe('Purchasing settings — inspection', () => {
  it('turns on "Inspect deliveries before adding stock"', async () => {
    const user = userEvent.setup()
    let body: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(owner()),
      'GET /purchasing/approval-settings': ok(settings()),
      'PATCH /purchasing/approval-settings': (init) => {
        body = JSON.parse(String(init.body))
        return ok({ ...settings(), ...body })
      },
    })
    renderRoutes(routes, '/purchasing/settings')

    const toggle = await screen.findByRole('switch', { name: /Inspect deliveries before adding stock/ })
    expect(toggle).not.toBeChecked()
    await user.click(toggle)
    await user.click(screen.getByRole('button', { name: 'Save limits' }))
    await waitFor(() => expect(body).toMatchObject({ inspection_required: true }))
  })
})
