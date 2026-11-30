import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { branchesWithStores, makeCurrentUser, STOCK_MANAGER_PERMISSIONS } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* SC6 §4.1–4.2: the batch trace (cards, In / Now / Moves / Sold to), Recall batch, Lift recall, and the Recalls page. */

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const juice = { id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', track_batches: true, allow_decimal: false }
const floor = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const warehouse = { id: 's-2', code: 'WH', name: 'Warehouse', branch_id: 'b-1', branch_name: 'Main Branch' }
const user = (permissions: string[]) => makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, ...permissions] })

const activeRecall = {
  state: 'active', reason: 'Supplier notice', blocks_sales: true, recalled_at: '2026-11-30T05:00:00Z', recalled_by: { id: 'u-1', name: 'Rahim Uddin' },
  lifted_at: null, lifted_by: null, lift_note: null, notified: 2,
}
const list = <T,>(rows: T[], count = rows.length) => ({ count, rows })

/** GET /inventory/batches/{id}/trace as the backend answers it. */
function trace({ recall = null as Record<string, unknown> | null, customers = true, preview = true } = {}) {
  const buyer = (name: string | null, phone: string | null, id: string | null) => (customers ? { customer: { id, name: name ?? 'Walk-in', phone_masked: phone } } : {})
  return {
    batch: { id: 'bt-1', batch_number: 'L-7', manufactured_on: '2026-01-10', expires_on: '2027-01-31', variant: juice, recall },
    totals: { received: '40.000', sold: '7.000', returned_by_customers: '1.000', returned_to_supplier: '0.000', written_off: '1.000', on_hand: '30.000' },
    on_hand: [{ store: floor, quantity: '30.000' }],
    receipts: list([{ id: 'gr-1', number: 'GRN-000001', date: '2026-10-01T04:00:00Z', supplier: { id: 'sup-1', name: 'Local Mills' }, store: warehouse, quantity: '40.000' }]),
    moves: list([
      { type: 'transfer_in', reference_type: 'stock_transfer', reference_id: 't-1', number: 'TRF-000001', date: '2026-10-05T04:00:00Z', store: floor, quantity: '10.000', reason: null, supplier: null },
      { type: 'adjustment_out', reference_type: 'stock_adjustment', reference_id: 'a-1', number: 'ADJ-000001', date: '2026-10-20T04:00:00Z', store: floor, quantity: '-1.000', reason: 'damage', supplier: null },
    ]),
    sales: list([
      { id: 'sa-1', number: 'INV-MAIN-000001', date: '2026-11-02T04:00:00Z', store: floor, quantity: '2.000', ...buyer('Karim', '017******89', 'c-1') },
      { id: 'sa-3', number: 'INV-MAIN-000003', date: '2026-11-02T05:00:00Z', store: floor, quantity: '1.000', ...buyer(null, null, null) },
    ], 612),
    web_orders: list([{ id: 'wo-1', number: 'W-10025', date: '2026-11-03T04:00:00Z', store: floor, quantity: '1.000', ...buyer('Salma', '018******12', 'c-2') }]),
    returns: list([{ kind: 'sale_return', id: 'rt-1', number: 'RET-000001', date: '2026-11-04T04:00:00Z', store: floor, quantity: '1.000' }]),
    recall_preview: preview ? { sms_ready: true, template_enabled: true, recipients: 2, message: 'Corner Shop: Important - Mango Juice 1L, batch L-7, has been recalled. Call 01711-000000' } : null,
  }
}

describe('Batch trace page', () => {
  it('opens from Batches & expiry and shows the cards, the stock, the moves and who bought it', async () => {
    const u = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(user(['customers.view'])),
      'GET /inventory/batches': ok([{ store: floor, variant: juice, batch: { id: 'bt-1', batch_number: 'L-7', expires_on: '2027-01-31' }, quantity: '30.000', is_expired: false }]),
      'GET /inventory/batches/bt-1/trace': ok(trace({ preview: false })),
    })
    const { router } = renderRoutes(routes, '/inventory/batches')

    await u.click(await screen.findByRole('link', { name: 'L-7' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/batches/bt-1'))
    expect(await screen.findByRole('heading', { name: 'Batch L-7' })).toBeInTheDocument()
    expect(screen.getByText(/Mango Juice 1L · JUICE-1L · made 2026-01-10 · expires 2027-01-31/)).toBeInTheDocument()
    expect(screen.queryByText(/Recalled/)).not.toBeInTheDocument()
    expect(screen.getByTestId('trace-received')).toHaveTextContent('40')
    expect(screen.getByTestId('trace-sold')).toHaveTextContent('7')
    expect(screen.getByTestId('trace-returned')).toHaveTextContent('1by customers · 0 to the supplier')
    expect(screen.getByTestId('trace-written-off')).toHaveTextContent('1')
    expect(screen.getByTestId('trace-on-hand')).toHaveTextContent('30')
    // No inventory.recall → no recall action.
    expect(screen.queryByRole('button', { name: /Recall batch/ })).not.toBeInTheDocument()

    const receipts = screen.getByRole('table', { name: 'Goods receipts' })
    expect(within(receipts).getByRole('link', { name: 'GRN-000001' })).toHaveAttribute('href', '/purchasing/receipts/gr-1')
    expect(within(receipts).getByRole('row', { name: /Local Mills/ })).toHaveTextContent('Warehouse40')

    await u.click(screen.getByRole('tab', { name: 'Now' }))
    expect(within(await screen.findByRole('table', { name: 'Stock per store' })).getByRole('row', { name: /Shop floor/ })).toHaveTextContent('30')

    await u.click(screen.getByRole('tab', { name: 'Moves' }))
    const moves = await screen.findByRole('table', { name: 'Transfers, adjustments and returns to the supplier' })
    expect(within(moves).getByRole('link', { name: 'TRF-000001' })).toHaveAttribute('href', '/inventory/transfers/t-1')
    expect(within(moves).getByRole('row', { name: /TRF-000001/ })).toHaveTextContent('Transfer in')
    expect(within(moves).getByRole('row', { name: /ADJ-000001/ })).toHaveTextContent(/Damage.*−1/)

    await u.click(screen.getByRole('tab', { name: 'Sold to' }))
    const sales = await screen.findByRole('table', { name: 'Till sales' })
    expect(within(sales).getByRole('row', { name: /INV-MAIN-000001/ })).toHaveTextContent('Karim017******89')
    expect(within(sales).getByRole('row', { name: /INV-MAIN-000003/ })).toHaveTextContent('Walk-in')
    expect(screen.getByText('Showing the newest 2 of 612.')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'Web orders' })).getByRole('link', { name: 'W-10025' })).toHaveAttribute('href', '/web-orders/wo-1')
    expect(within(screen.getByRole('table', { name: 'Returned by customers' })).getByRole('link', { name: 'RET-000001' })).toHaveAttribute('href', '/returns/rt-1')
  })

  it('leaves customers out without customers.view', async () => {
    const u = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(user([])), 'GET /inventory/batches/bt-1/trace': ok(trace({ customers: false, preview: false })) })
    renderRoutes(routes, '/inventory/batches/bt-1')

    await u.click(await screen.findByRole('tab', { name: 'Sold to' }))
    const sales = await screen.findByRole('table', { name: 'Till sales' })
    expect(within(sales).queryByRole('columnheader', { name: 'Customer' })).not.toBeInTheDocument()
    expect(within(sales).queryByRole('columnheader', { name: 'Phone' })).not.toBeInTheDocument()
    expect(screen.getByText('Customer names and phones need permission to view customers.')).toBeInTheDocument()
  })

  it('recalls the batch: needs a reason, blocks sales, texts customers with the preview or a typed message', async () => {
    const u = userEvent.setup()
    const posts: { body: Record<string, unknown>; key: string | null }[] = []
    let recalled = false
    mockApi({
      'GET /auth/me': ok(user(['customers.view', 'inventory.recall'])),
      'GET /inventory/batches/bt-1/trace': () => ok(trace({ recall: recalled ? activeRecall : null })),
      'POST /inventory/batches/bt-1/recall': (init) => {
        posts.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') })
        recalled = true
        return ok({ batch: trace({ recall: activeRecall }).batch, notices: { recipients: 2, queued: 2, skipped: 0, failed: 0, already_notified: 0 } })
      },
    })
    renderRoutes(routes, '/inventory/batches/bt-1')

    await u.click(await screen.findByRole('button', { name: 'Recall batch' }))
    const dialog = await screen.findByRole('dialog', { name: 'Recall batch L-7' })
    expect(within(dialog).getByRole('switch', { name: 'Block sales' })).toBeChecked()
    expect(within(dialog).getByTestId('recall-notify-count')).toHaveTextContent('2 customers will get an SMS')
    await u.click(within(dialog).getByRole('button', { name: 'Recall batch' }))
    expect(within(dialog).getByText('Give a reason.')).toBeInTheDocument()
    expect(posts).toHaveLength(0)

    await u.type(within(dialog).getByLabelText('Reason'), 'Supplier notice')
    await u.click(within(dialog).getByRole('switch', { name: 'Text customers' }))
    expect(within(dialog).getByTestId('recall-preview')).toHaveTextContent('Corner Shop: Important - Mango Juice 1L, batch L-7, has been recalled.')
    await u.type(within(dialog).getByLabelText('Message (optional)'), 'Do not use the L-7 juice. Bring it back for a refund.')
    expect(within(dialog).getByTestId('recall-preview')).toHaveTextContent('Do not use the L-7 juice. Bring it back for a refund.')
    await u.click(within(dialog).getByRole('button', { name: 'Recall batch' }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]?.body).toEqual({ reason: 'Supplier notice', block_sales: true, notify_customers: true, message: 'Do not use the L-7 juice. Bring it back for a refund.' })
    expect(posts[0]?.key).toBeTruthy()
    expect(await screen.findByText('Recalled · sales blocked')).toBeInTheDocument()
    expect(screen.getByTestId('recall-summary')).toHaveTextContent('by Rahim Uddin: Supplier notice')
    expect(screen.getByTestId('recall-summary')).toHaveTextContent('2 customers texted.')
    expect(screen.getByRole('button', { name: 'Lift recall' })).toBeInTheDocument()
  })

  it('will not text customers while SMS is off, and shows the server error', async () => {
    const u = userEvent.setup()
    const t = trace()
    mockApi({
      'GET /auth/me': ok(user(['inventory.recall'])),
      'GET /inventory/batches/bt-1/trace': ok({ ...t, recall_preview: { ...t.recall_preview, sms_ready: false } }),
      'POST /inventory/batches/bt-1/recall': fail(422, 'BATCH_RECALLED', 'This batch is already recalled.'),
    })
    renderRoutes(routes, '/inventory/batches/bt-1')

    await u.click(await screen.findByRole('button', { name: 'Recall batch' }))
    const dialog = await screen.findByRole('dialog', { name: 'Recall batch L-7' })
    await u.type(within(dialog).getByLabelText('Reason'), 'Supplier notice')
    await u.click(within(dialog).getByRole('switch', { name: 'Text customers' }))
    expect(within(dialog).getByText(/Text messages are not set up/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Recall batch' })).toBeDisabled()
    await u.click(within(dialog).getByRole('switch', { name: 'Text customers' }))
    await u.click(within(dialog).getByRole('button', { name: 'Recall batch' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This batch is already recalled.')
  })

  it('lifts a recall with a note (idempotent), and shows the lifted recall', async () => {
    const u = userEvent.setup()
    let lifted: { body: unknown; key: string | null } | undefined
    const liftedRecall = { ...activeRecall, state: 'lifted', lifted_at: '2026-11-30T08:00:00Z', lifted_by: { id: 'u-1', name: 'Rahim Uddin' }, lift_note: 'Lab test clean' }
    mockApi({
      'GET /auth/me': ok(user(['inventory.recall'])),
      'GET /inventory/batches/bt-1/trace': () => ok(trace({ recall: lifted ? liftedRecall : activeRecall })),
      'POST /inventory/batches/bt-1/lift-recall': (init) => {
        lifted = { body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') }
        return ok({ batch: trace({ recall: liftedRecall }).batch })
      },
    })
    renderRoutes(routes, '/inventory/batches/bt-1')

    await u.click(await screen.findByRole('button', { name: 'Lift recall' }))
    const dialog = await screen.findByRole('dialog', { name: 'Lift the recall of L-7' })
    await u.type(within(dialog).getByLabelText('Reason'), 'Lab test clean')
    await u.click(within(dialog).getByRole('button', { name: 'Lift recall' }))

    await waitFor(() => expect(lifted?.body).toEqual({ note: 'Lab test clean' }))
    expect(lifted?.key).toBeTruthy()
    expect(await screen.findByText('Recall lifted')).toBeInTheDocument()
    expect(screen.getByTestId('recall-summary')).toHaveTextContent('by Rahim Uddin: Lab test clean')
    expect(screen.getByRole('button', { name: 'Recall batch' })).toBeInTheDocument()
  })
})

describe('Recalls page', () => {
  it('lists recalled batches with on hand, texted count and the block, from the Inventory tabs', async () => {
    const u = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(user([])),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/stock': paged([]),
      'GET /inventory/recalls': ok([
        { batch: { id: 'bt-1', batch_number: 'L-7', expires_on: '2027-01-31' }, variant: juice, reason: 'Supplier notice', recalled_at: '2026-11-30T05:00:00Z', recalled_by: { id: 'u-1', name: 'Rahim Uddin' }, blocks_sales: true, state: 'active', lifted_at: null, on_hand: '30.000', notified: 2 },
        { batch: { id: 'bt-2', batch_number: 'L-9', expires_on: null }, variant: juice, reason: 'Label misprint', recalled_at: '2026-11-29T05:00:00Z', recalled_by: null, blocks_sales: false, state: 'active', lifted_at: null, on_hand: '0.000', notified: 0 },
        { batch: { id: 'bt-3', batch_number: 'L-1', expires_on: null }, variant: juice, reason: 'False alarm', recalled_at: '2026-11-20T05:00:00Z', recalled_by: null, blocks_sales: true, state: 'lifted', lifted_at: '2026-11-21T05:00:00Z', on_hand: '5.000', notified: 0 },
      ]),
    })
    renderRoutes(routes, '/inventory')

    await u.click(await screen.findByRole('link', { name: 'Recalls' }))
    const table = await screen.findByRole('table', { name: 'Recalls' })
    const first = within(table).getByRole('row', { name: /Supplier notice/ })
    expect(within(first).getByRole('link', { name: 'L-7' })).toHaveAttribute('href', '/inventory/batches/bt-1')
    expect(first).toHaveTextContent('by Rahim Uddin')
    expect(first).toHaveTextContent('30 pcs')
    expect(first).toHaveTextContent('Blocked')
    expect(within(table).getByRole('row', { name: /Label misprint/ })).toHaveTextContent('Not blocked')
    expect(within(table).getByRole('row', { name: /False alarm/ })).toHaveTextContent('Lifted')
    expect(screen.getByRole('link', { name: 'Near expiry' })).toHaveAttribute('href', '/inventory/near-expiry')
  })
})
