import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { reportViewer } from '@/features/reports/test-data'
import { useSessionStore } from '@/stores/session-store'
import { makeCurrentUser, stockManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** SC4b: the purchase return detail with its debit note (print / e-mail), and the price variance report. */

const supplier = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const supplierRow = { ...supplier, contact_person: null, email: 'accounts@mills.test', phone: null, address: null, tax_number: null, payment_terms_days: 30, opening_balance: '0.00', notes: null, is_active: true, archived_at: null }
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const juice = { id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_batches: false }
const purchaseReturn = {
  id: 'pr-1', number: 'PR-000001', goods_receipt_id: 'gr-1', reason: 'Damaged', supplier, store, currency: 'BDT', subtotal: '190.00', tax_total: '28.50', total: '218.50',
  notes: null, created_at: '2026-11-22T04:00:00Z', emailed_at: null, emailed_to: null,
  lines: [{ id: 'prl-1', variant: juice, quantity: '2.000', goods_receipt_line_id: 'grl-1', unit_cost: '95.0000', tax_rate: '15.0000', line_subtotal: '190.00', line_tax: '28.50', line_total: '218.50', serials: [] }],
}
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

describe('Purchase return detail and debit note', () => {
  it('opens from the returns list and prints the debit note PDF', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/returns': paged([purchaseReturn]),
      'GET /purchasing/returns/pr-1': ok(purchaseReturn),
    })
    renderRoutes(routes, '/purchasing/returns')

    await user.click(await screen.findByRole('link', { name: 'PR-000001' }))
    expect(await screen.findByRole('heading', { name: 'PR-000001' })).toBeInTheDocument()
    expect(screen.getByText('Damaged')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View receipt' })).toHaveAttribute('href', '/purchasing/receipts/gr-1')
    expect(screen.getByRole('row', { name: /Mango Juice 1L/ })).toHaveTextContent('218.50')

    await user.click(screen.getByRole('button', { name: 'Print debit note' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/purchasing/returns/pr-1/document'))).toBe(true))
  })

  it('e-mails the debit note with a message to the supplier address, then shows when it was sent', async () => {
    const user = userEvent.setup()
    let current: Record<string, unknown> = purchaseReturn
    let posted: unknown
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/returns/pr-1': () => ok(current),
      'GET /suppliers/sup-1': ok(supplierRow),
      'POST /purchasing/returns/pr-1/email': (init) => {
        posted = JSON.parse(String(init.body))
        current = { ...purchaseReturn, emailed_at: '2026-11-26T10:00:00Z', emailed_to: 'accounts@mills.test' }
        return ok({ emailed_at: '2026-11-26T10:00:00Z', emailed_to: 'accounts@mills.test' })
      },
    })
    renderRoutes(routes, '/purchasing/returns/pr-1')

    await user.click(await screen.findByRole('button', { name: 'E-mail to supplier' }))
    const dialog = await screen.findByRole('dialog', { name: 'E-mail debit note PR-000001' })
    await waitFor(() => expect(within(dialog).getByLabelText('To')).toHaveValue('accounts@mills.test'))
    await user.type(within(dialog).getByLabelText('Message (optional)'), 'Please credit our account.')
    await user.click(within(dialog).getByRole('button', { name: 'Send e-mail' }))

    await waitFor(() => expect(posted).toEqual({ to: 'accounts@mills.test', message: 'Please credit our account.' }))
    expect(await screen.findByText(/E-mailed to/)).toHaveTextContent('E-mailed to accounts@mills.test on')
  })

  it('shows the missing address error under the field', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/returns/pr-1': ok(purchaseReturn),
      'GET /suppliers/sup-1': ok({ ...supplierRow, email: null }),
      'POST /purchasing/returns/pr-1/email': fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', { to: ['The supplier has no e-mail address; enter one.'] }),
    })
    renderRoutes(routes, '/purchasing/returns/pr-1')

    await user.click(await screen.findByRole('button', { name: 'E-mail to supplier' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Send e-mail' }))
    expect(await within(dialog).findByText('The supplier has no e-mail address; enter one.')).toBeInTheDocument()
  })

  it('offers e-mail only to users who handle returns; viewers can still print', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['purchases.view'] })),
      'GET /purchasing/returns/pr-1': ok(purchaseReturn),
    })
    renderRoutes(routes, '/purchasing/returns/pr-1')

    expect(await screen.findByRole('button', { name: 'Print debit note' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'E-mail to supplier' })).not.toBeInTheDocument()
  })
})

describe('Purchase price variance report', () => {
  beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

  const col = (key: string, label: string, type: string, cost = false) => ({ key, label, type, cost_sensitive: cost, sortable: false })
  const definition = {
    key: 'purchase_price_variance', title: 'Purchase price variance', description: 'Receipt lines priced differently from their purchase order.',
    group: 'purchasing', group_label: 'Purchasing', permission: 'reports.view', financial: false, time_based: true, granularity: null, max_range_days: null,
    params: [
      { name: 'date_from', label: 'From', type: 'date', required: true },
      { name: 'date_to', label: 'To', type: 'date', required: true },
      { name: 'branch_id', label: 'Branch', type: 'entity', required: false, entity: 'branch' },
      { name: 'only_over_tolerance', label: 'Only over tolerance', type: 'boolean', required: false, default: false },
    ],
    columns: [
      col('date', 'Date', 'date'), col('receipt_number', 'Receipt', 'text'), col('supplier_name', 'Supplier', 'text'), col('product', 'Product', 'text'),
      col('ordered', 'Ordered unit cost', 'money', true), col('received', 'Received unit cost', 'money', true), col('variance_percent', 'Variance %', 'percent'),
      col('quantity', 'Quantity', 'quantity'), col('extra_cost', 'Extra cost', 'money', true), col('approved_by', 'Approved by', 'text'),
    ],
    default_sort: '-date', totals: true, paginated: true, omitted_columns: [],
  }
  const row = {
    id: 'grl-1', date: '2026-11-21', receipt_number: 'GRN-000001', receipt_number_type: 'goods_receipt', receipt_number_id: 'gr-1', goods_receipt_id: 'gr-1', supplier_name: 'Local Mills', product: 'Mango Juice 1L',
    ordered: '95.0000', received: '98.8000', variance_percent: '4.00', quantity: '10.000', extra_cost: '38.00', approved_by: 'Babul Manager',
  }

  it('renders through the standard report page and sends the over-tolerance filter', async () => {
    const user = userEvent.setup()
    const fetchMock = mockApi({
      'GET /auth/me': ok(reportViewer(['products.view_cost', 'purchases.view'])),
      'GET /reports': ok([definition]),
      'GET /reports/purchase_price_variance': ok([row], {
        pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 },
        totals: { quantity: '10.000', extra_cost: '38.00' },
        params: { date_from: '2026-11-01', date_to: '2026-11-30', only_over_tolerance: false },
        generated_at: '2026-11-30T06:00:00Z', omitted_columns: [],
      }),
    })
    renderRoutes(routes, '/reports/purchase_price_variance?date_from=2026-11-01&date_to=2026-11-30')

    const table = await screen.findByRole('table', { name: 'Purchase price variance' })
    const line = within(table).getByRole('row', { name: /GRN-000001/ })
    expect(within(line).getByRole('link', { name: 'GRN-000001' })).toHaveAttribute('href', '/purchasing/receipts/gr-1')
    expect(line).toHaveTextContent('Babul Manager')
    expect(line).toHaveTextContent('38.00')
    expect(within(table).getByTestId('report-totals')).toHaveTextContent('38.00')

    await user.click(screen.getByRole('switch', { name: 'Only over tolerance' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => {
      const u = new URL(String(url), 'http://localhost')
      return u.pathname === '/api/v1/reports/purchase_price_variance' && u.searchParams.get('only_over_tolerance') === '1'
    })).toBe(true))
  })
})
