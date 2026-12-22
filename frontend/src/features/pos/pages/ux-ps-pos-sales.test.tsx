import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { useCartStore } from '@/features/pos/cart-store'
import { branchesWithStores, loyaltyOff, makeCurrentUser, openSessionReport, posCashier } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** UX-PS-01 – UX-PS-04: the POS & Sales UI/UX review (docs/audit/modules/pos-sales-ui-ux-improvement.md). */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 48, total: items.length, last_page: 1 } })

const juice = {
  variant_id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false,
  price: '25.00', tax_rate: '0.0000', max_discount_percent: null, track_stock: true, track_batches: false, track_serials: false,
  category_id: null, image_url: null, on_hand: '12.000', sellable: true,
}

const priced = {
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' },
  customer: null, currency: 'BDT', tax_mode: 'exclusive',
  lines: [{
    position: 0, variant_id: 'v-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false,
    track_stock: true, track_serials: false, max_discount_percent: null, quantity: '1', unit_price: '25.00', tax_rate: '0.0000', discount: null,
    available: '12.000', line_subtotal: '25.00', discount_amount: '0.00', invoice_discount_share: '0.00', net_amount: '25.00', tax_amount: '0.00', line_total: '25.00',
  }],
  invoice_discount: null, subtotal: '25.00', item_discount_total: '0.00', invoice_discount_total: '0.00', discount_total: '0.00', net_total: '25.00', tax_total: '0.00', total: '25.00',
}

function terminalApi(onHold: () => void) {
  mockApi({
    'GET /auth/me': ok(posCashier()),
    'GET /branches': paged(branchesWithStores()),
    'GET /categories': ok([]),
    'GET /customers': paged([]),
    'GET /register-sessions/current': ok(openSessionReport()),
    'GET /loyalty/settings': ok(loyaltyOff()),
    'GET /pos/catalog': paged([juice]),
    'POST /pos/price': ok(priced),
    'GET /pos/held': ok([]),
    'POST /pos/held': () => {
      onHold()
      return { status: 201, body: { success: true, data: { id: 'h-1' }, meta: {} } }
    },
  })
}

async function cartWithJuice(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Mango Juice/ }))
  await waitFor(() => expect(screen.getByTestId('cart-total')).toHaveTextContent('BDT 25.00'))
}

/** A stray click outside the open window: on the dimmed backdrop around it. */
async function pressOutside() {
  const backdrop = document.querySelector('[data-slot="dialog-overlay"]')
  if (!backdrop) throw new Error('no dialog backdrop')
  await userEvent.setup({ pointerEventsCheck: 0 }).click(backdrop)
}

describe('UX-PS POS terminal', () => {
  beforeEach(() => {
    localStorage.clear()
    useCartStore.setState({ carts: {} })
  })

  it('UX-PS-01: F8 does nothing while the payment window is open, and holds the sale once it is closed', async () => {
    const user = userEvent.setup()
    let holds = 0
    terminalApi(() => { holds += 1 })
    renderRoutes(routes, '/pos')
    await cartWithJuice(user)

    await user.keyboard('{F9}')
    const dialog = await screen.findByRole('dialog', { name: 'Payment' })
    await user.keyboard('{F8}')
    await user.keyboard('{F4}')
    expect(dialog).toBeInTheDocument()
    expect(screen.getByTestId('cart-total')).toHaveTextContent('BDT 25.00')
    expect(holds).toBe(0)

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Payment' })).not.toBeInTheDocument())
    await user.keyboard('{F8}')
    await waitFor(() => expect(holds).toBe(1))
  })

  it('UX-PS-02: a press outside the payment window keeps it and its amounts; Esc still closes it', async () => {
    const user = userEvent.setup()
    terminalApi(() => {})
    renderRoutes(routes, '/pos')
    await cartWithJuice(user)

    await user.keyboard('{F9}')
    const dialog = await screen.findByRole('dialog', { name: 'Payment' })
    const amount = within(dialog).getByRole('textbox', { name: 'Amount of payment 1' })
    await user.clear(amount)
    await user.type(amount, '100')
    await pressOutside()

    expect(screen.getByRole('dialog', { name: 'Payment' })).toBeInTheDocument()
    expect(within(dialog).getByRole('textbox', { name: 'Amount of payment 1' })).toHaveValue('100')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Payment' })).not.toBeInTheDocument())
  })
})

describe('UX-PS register close', () => {
  it('UX-PS-02: a press outside the close window keeps the note count; Cancel still closes it', async () => {
    const user = userEvent.setup()
    const report = openSessionReport({
      cash: { opening_float: '500.00', cash_in: '1250.00', cash_out: '100.00', safe_drops: '0.00', expected: '1650.00', counted: null, variance: null },
      blind: false,
    })
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ ...posCashier(), permissions: ['cash_registers.operate'] })),
      'GET /register-sessions/current': ok(report),
      'GET /register-sessions/ses-1': ok(report),
    })
    renderRoutes(routes, '/cash-registers/sessions/ses-1')

    await user.click(await screen.findByRole('button', { name: 'Close session' }))
    const dialog = await screen.findByRole('dialog', { name: 'Close SES-MAIN-000001' })
    await user.click(within(dialog).getByRole('button', { name: 'Count notes and coins' }))
    await user.type(within(dialog).getByLabelText('Number of 500 notes'), '3')
    await user.type(within(dialog).getByLabelText('Number of 100 notes'), '1')
    await pressOutside()

    expect(screen.getByRole('dialog', { name: 'Close SES-MAIN-000001' })).toBeInTheDocument()
    expect(within(dialog).getByTestId('denomination-total')).toHaveTextContent('Counted: BDT 1,600.00')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Close SES-MAIN-000001' })).not.toBeInTheDocument())
  })
})

const saleLine = (overrides: Record<string, unknown>) => ({
  id: 'sl-1', variant_id: 'v-1', product_name: 'Cough Syrup', variant_name: null, sku: 'SYR', unit_code: 'pcs', quantity: '2.000', unit_price: '100.00', discount: null,
  line_subtotal: '200.00', discount_amount: '0.00', invoice_discount_share: '0.00', net_amount: '200.00', tax_rate: '0.0000', tax_amount: '0.00', line_total: '200.00',
  unit_cost: null, batches: [], serials: [], returned_serials: [], returned_quantity: '0.000', pending_return_quantity: '0.000',
  ...overrides,
})

const sale = {
  id: 'sa-1', number: 'INV-MAIN-000007', status: 'completed', sold_at: '2026-10-31T06:00:00Z',
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, branch: { id: 'b-1', name: 'Main Branch' },
  customer: null, cashier: { id: 'u-4', name: 'Pos Cashier' },
  tax_mode: 'exclusive', currency: 'BDT', subtotal: '200.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', total: '200.00',
  paid_total: '200.00', change_total: '0.00', due_total: '0.00', cancelled_at: null, cancelled_by: null, cancellation_reason: null,
  notes: null, invoice_discount: null, cost_total: null,
  lines: [
    saleLine({}),
    // One of two phones already came back: the other one is all that is left.
    saleLine({ id: 'sl-2', product_name: 'Phone', sku: 'PH', serials: ['IMEI-1', 'IMEI-2'], returned_serials: ['IMEI-1'], returned_quantity: '1.000' }),
    // One of these two is waiting on another return: which serial is the cashier's call.
    saleLine({ id: 'sl-3', product_name: 'Tablet', sku: 'TB', serials: ['TAB-1', 'TAB-2'], pending_return_quantity: '1.000' }),
    // Already fully returned.
    saleLine({ id: 'sl-4', product_name: 'Soap', sku: 'SP', returned_quantity: '2.000' }),
  ],
  payments: [{ id: 'p-1', kind: 'payment', method: 'cash', method_label: 'Cash', amount: '200.00', tendered: null, reference: null, created_at: '2026-10-31T06:00:00Z', created_by: 'Pos Cashier' }],
  returns: [],
  receipt: { organization_name: 'Corner Shop', header: null, footer: null, branch: null, timezone: 'Asia/Dhaka' },
}

const returnDoc = {
  id: 'ret-1', number: 'RET-MAIN-000001', status: 'pending', sale: { id: 'sa-1', number: 'INV-MAIN-000007' },
  branch: { id: 'b-1', name: 'Main Branch' }, store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, customer: null,
  reason: null, notes: null, currency: 'BDT', subtotal: '300.00', tax_total: '0.00', total: '300.00',
  credited_total: '0.00', refunded_total: '0.00', requested_by: { id: 'u-4', name: 'Pos Cashier' }, requested_at: '2026-10-31T08:00:00Z',
  decided_by: null, decided_at: null, rejection_reason: null, lines: [], refunds: [], settlement: null,
}

function returnApi(onCreate: (body: Record<string, unknown>) => void = () => {}) {
  mockApi({
    'GET /auth/me': ok(posCashier()),
    'GET /sales/sa-1': ok(sale),
    'GET /return-reasons': ok([]),
    'POST /returns/preview': ok({
      lines: [], subtotal: '300.00', tax_total: '0.00', total: '300.00',
      settlement: { credit: '0.00', refund_due: '300.00', refundable: [{ method: 'cash', label: 'Cash', max: null }] },
      completes_immediately: false,
    }),
    'POST /returns': (init) => {
      onCreate(JSON.parse(String(init.body)) as Record<string, unknown>)
      return { status: 201, body: { success: true, data: returnDoc, meta: {} } }
    },
    'GET /returns/ret-1': ok(returnDoc),
  })
}

describe('UX-PS new return', () => {
  it('UX-PS-04: Return all fills what can still come back, leaving the cashier the lines only they can decide', async () => {
    const user = userEvent.setup()
    let created: Record<string, unknown> | undefined
    returnApi((body) => { created = body })
    renderRoutes(routes, '/sales/sa-1/return')

    await user.click(await screen.findByRole('button', { name: 'Return all' }))
    expect(screen.getByLabelText('Quantity to return of line 1')).toHaveValue('2')
    expect(within(screen.getByRole('group', { name: 'Serials to return for Phone' })).getByRole('checkbox')).toBeChecked()
    for (const box of within(screen.getByRole('group', { name: 'Serials to return for Tablet' })).getAllByRole('checkbox')) expect(box).not.toBeChecked()

    // The cashier can lower a line after.
    await user.clear(screen.getByLabelText('Quantity to return of line 1'))
    await user.type(screen.getByLabelText('Quantity to return of line 1'), '1')
    await user.click(screen.getByRole('button', { name: 'Calculate refund' }))
    await user.click(await screen.findByRole('button', { name: 'Send for approval' }))

    // Saved: no leave question on the way to the return.
    expect(await screen.findByText('Awaiting approval')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(created?.lines).toEqual([
      { sale_line_id: 'sl-1', quantity: '1', restock: true },
      { sale_line_id: 'sl-2', quantity: '1', restock: true, serials: ['IMEI-2'] },
    ])
  })

  it('UX-PS-03: asks before leaving a return with chosen lines; Cancel in the question keeps them', async () => {
    const user = userEvent.setup()
    returnApi()
    const { router } = renderRoutes(routes, '/sales/sa-1/return')

    await screen.findByRole('heading', { name: 'Return items from INV-MAIN-000007' })
    await user.type(screen.getByLabelText('Quantity to return of line 1'), '1')
    await user.click(screen.getByRole('link', { name: 'Back to the invoice' }))
    let dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/sales/sa-1/return')
    expect(screen.getByLabelText('Quantity to return of line 1')).toHaveValue('1')

    await user.click(screen.getByRole('link', { name: 'Back to the invoice' }))
    dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(dialog).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/sa-1'))
  })

  it('UX-PS-03: an untouched return is left without a question', async () => {
    const user = userEvent.setup()
    returnApi()
    const { router } = renderRoutes(routes, '/sales/sa-1/return')

    await user.click(await screen.findByRole('link', { name: 'Back to the invoice' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/sa-1'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
