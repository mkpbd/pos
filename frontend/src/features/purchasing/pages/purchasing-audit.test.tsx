import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { branchesWithStores, stockManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** Module audit 3a (docs/audit/modules/purchasing-core-audit.md): PU-01, PU-02, PU-04 — Idempotency-Key on retries. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const keyOf = (init: RequestInit) => new Headers(init.headers).get('Idempotency-Key')
const supplier = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const juice = { id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_batches: false }
const juiceLine = {
  id: 'pol-1', variant: juice, quantity: '10.000', received_quantity: '0.000', unit_cost: '100.0000', tax_rate: '0.0000',
  discount_percent: '0.0000', bonus_quantity: '0.000', line_subtotal: '1000.00', line_tax: '0.00', line_total: '1000.00',
}
const order = {
  id: 'po-1', number: 'PO-000001', status: 'ordered', supplier, store, currency: 'BDT', subtotal: '1000.00', tax_total: '0.00', total: '1000.00',
  notes: null, created_at: '2026-11-20T00:00:00Z', order_date: '2026-11-20', expected_date: null, ordered_at: '2026-11-20T00:00:00Z', lines: [juiceLine],
}
const receipt = {
  id: 'gr-1', number: 'GRN-000001', purchase_order_id: 'po-1', supplier, store, currency: 'BDT', subtotal: '1000.00', tax_total: '0.00', total: '1000.00',
  notes: null, created_at: '2026-11-21T00:00:00Z', supplier_invoice_number: null, invoice_date: '2026-11-21', due_date: null, status: 'posted',
  lines: [{ ...juiceLine, id: 'grl-1', received_quantity: undefined, accepted_quantity: '10.000', returned_quantity: '0.000', effective_unit_cost: '100.0000' }],
}

describe('Purchasing retries are idempotent (PU-01, PU-02, PU-04)', () => {
  it('resends a failed receipt with the same key, so the server can replay instead of posting twice', async () => {
    const user = userEvent.setup()
    const keys: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/orders/po-1': ok(order),
      'GET /suppliers': paged([{ ...supplier, is_active: true }]),
      'GET /branches': paged(branchesWithStores()),
      'POST /purchasing/receipts': (init) => {
        keys.push(keyOf(init))
        return keys.length === 1 ? fail(503, 'SERVICE_UNAVAILABLE', 'Try again.') : ok(receipt)
      },
      'GET /purchasing/receipts/gr-1': ok(receipt),
    })
    renderRoutes(routes, '/purchasing/receipts/new?order=po-1')

    expect(await screen.findByRole('heading', { name: 'Receive PO-000001' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    await waitFor(() => expect(keys).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Post receipt' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Post receipt' }))
    await waitFor(() => expect(keys).toHaveLength(2))
    expect(keys[0]).toMatch(/^[\w-]{8,}$/)
    expect(keys[1]).toBe(keys[0])
  })

  it('sends a key with a return against a receipt', async () => {
    const user = userEvent.setup()
    let key: string | null = null
    let body: unknown
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/receipts/gr-1': ok(receipt),
      'POST /purchasing/receipts/gr-1/returns': (init) => {
        key = keyOf(init)
        body = JSON.parse(String(init.body))
        return ok({ id: 'pr-1', number: 'PRN-000001' })
      },
    })
    renderRoutes(routes, '/purchasing/receipts/gr-1')

    await user.click(await screen.findByRole('button', { name: 'Return goods' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Return quantity of Mango Juice 1L'), '2')
    await user.type(within(dialog).getByLabelText('Reason'), 'Damaged')
    await user.click(within(dialog).getByRole('button', { name: 'Post return' }))
    await waitFor(() => expect(key).not.toBeNull())
    expect(key).toMatch(/^[\w-]{8,}$/)
    expect(body).toEqual({ reason: 'Damaged', notes: null, lines: [{ goods_receipt_line_id: 'grl-1', quantity: '2' }] })
  })

  it('sends a key when cancelling an order', async () => {
    const user = userEvent.setup()
    let key: string | null = null
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/orders/po-1': ok(order),
      'POST /purchasing/orders/po-1/cancel': (init) => {
        key = keyOf(init)
        return ok({ ...order, status: 'cancelled' })
      },
    })
    renderRoutes(routes, '/purchasing/orders/po-1')

    await user.click(await screen.findByRole('button', { name: 'Cancel order' }))
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Cancel order' }))
    await waitFor(() => expect(key).not.toBeNull())
    expect(key).toMatch(/^[\w-]{8,}$/)
  })
})
