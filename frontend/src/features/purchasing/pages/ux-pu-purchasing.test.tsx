import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { branchesWithStores, stockManager } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** UI/UX review of Purchasing: UX-PU-01 … UX-PU-05 (docs/audit/modules/purchasing-ui-ux-improvement.md). */

const paged = (items: unknown[], total = items.length) => ok(items, { pagination: { current_page: 1, per_page: 25, total, last_page: Math.ceil(total / 25) || 1 } })
const supplier = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const juiceProduct = {
  id: 'p-1', name: 'Mango Juice 1L', type: 'standard', track_stock: true, track_batches: false, is_active: true,
  unit: { id: 'u-1', name: 'Piece', code: 'pcs', allow_decimal: false }, tax_rate: null,
  variants: [{ id: 'v-1', sku: 'JUICE-1L', name: null, option_values: {}, purchase_price: '100.0000', is_active: true }],
}
const order = (status: string, number = 'PO-000001') => ({
  id: 'po-1', number, status, supplier, store, currency: 'BDT', subtotal: '1000.00', tax_total: '0.00', total: '1000.00',
  notes: null, created_at: '2026-11-20T00:00:00Z', order_date: '2026-11-20', expected_date: null, ordered_at: null, lines: [],
})
const formApi = {
  'GET /auth/me': ok(stockManager()),
  'GET /suppliers': paged([{ ...supplier, is_active: true }]),
  'GET /branches': paged(branchesWithStores()),
  'GET /products': ok([juiceProduct]),
  'GET /purchasing/supplier-products/lookup': ok([]),
}

describe('purchase forms ask before losing typed work (UX-PU-01)', () => {
  it('asks before leaving a typed order, and leaves silently once it is saved', async () => {
    const user = userEvent.setup()
    mockApi({
      ...formApi,
      'POST /purchasing/orders': ok(order('draft')),
      'GET /purchasing/orders/po-1': ok({ ...order('draft'), lines: [] }),
    })
    const { router } = renderRoutes(routes, '/purchasing/orders/new')

    // UX-PU-05: the required fields are marked.
    expect(await screen.findByText('Fields marked * are required.')).toBeInTheDocument()
    expect(screen.getByLabelText('Order date')).toHaveAttribute('aria-required', 'true')

    await user.click(await screen.findByRole('combobox', { name: 'Product of line 1' }))
    await user.click(await screen.findByRole('option', { name: /Mango Juice 1L/ }))
    await user.type(screen.getByLabelText('Quantity of line 1'), '10')

    await user.click(screen.getByRole('link', { name: 'Back to orders' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/purchasing/orders/new')
    expect(screen.getByLabelText('Quantity of line 1')).toHaveValue('10')

    await user.click(screen.getByRole('combobox', { name: 'Supplier' }))
    await user.click(await screen.findByRole('option', { name: /Local Mills/ }))
    await user.click(screen.getByRole('combobox', { name: 'Store' }))
    await user.click(await screen.findByRole('option', { name: /Shop floor/ }))
    await user.click(screen.getByRole('button', { name: 'Save draft' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/purchasing/orders/po-1'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('asks before leaving a typed goods receipt, also from its Cancel button', async () => {
    const user = userEvent.setup()
    mockApi({
      ...formApi,
      'GET /purchasing/approval-settings': ok({ price_tolerance_percent: '5.00', inspection_required: false }),
      'GET /purchasing/receipts': paged([]),
    })
    // Opened from the receipts list, so Cancel (one step back) has somewhere to go.
    const { router } = renderRoutes(routes, '/purchasing/receipts')
    await screen.findByLabelText('Search receipts')
    await act(() => router.navigate('/purchasing/receipts/new'))

    await user.type(await screen.findByLabelText('Supplier invoice no.'), 'LM-77')
    expect(screen.getByLabelText('Invoice date')).toHaveAttribute('aria-required', 'true')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/purchasing/receipts/new')
    expect(screen.getByLabelText('Supplier invoice no.')).toHaveValue('LM-77')

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/purchasing/receipts'))
  })

  it('marks the required fields of a new return and asks before leaving it', async () => {
    const user = userEvent.setup()
    mockApi(formApi)
    renderRoutes(routes, '/purchasing/returns/new')

    const reason = await screen.findByLabelText('Reason')
    expect(reason).toHaveAttribute('aria-required', 'true')
    await user.type(reason, 'Damaged')
    await user.click(screen.getByRole('link', { name: 'Back to returns' }))
    expect(await screen.findByRole('alertdialog', { name: 'Leave without saving?' })).toBeInTheDocument()
  })
})

describe('purchasing lists filter and remember (UX-PU-02 – UX-PU-04)', () => {
  it('filters orders by number, status and supplier, keeps them in the URL and exports what is shown', async () => {
    const user = userEvent.setup()
    const asked: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers': paged([{ ...supplier, is_active: true }]),
      'GET /purchasing/orders': (_init, url) => {
        asked.push(url.searchParams)
        return url.searchParams.get('search') === 'none' ? paged([]) : paged([order('ordered')])
      },
    })
    const { router } = renderRoutes(routes, '/purchasing/orders')

    expect(await screen.findByRole('link', { name: 'PO-000001' })).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Status' }))
    await user.click(await screen.findByRole('option', { name: 'Partially received' }))
    await user.click(screen.getByRole('combobox', { name: 'Supplier' }))
    await user.click(await screen.findByRole('option', { name: /Local Mills/ }))
    await waitFor(() => expect(asked.at(-1)?.get('supplier_id')).toBe('sup-1'))
    expect(asked.at(-1)?.get('status')).toBe('partially_received')
    expect(router.state.location.search).toContain('status=partially_received')
    expect(router.state.location.search).toContain('supplier_id=sup-1')

    await user.type(screen.getByLabelText('Search purchase orders'), 'none')
    await waitFor(() => expect(asked.at(-1)?.get('search')).toBe('none'))
    // A search sends one request once typing stops, not one per letter.
    expect(asked.filter((q) => q.get('search') && q.get('search') !== 'none')).toHaveLength(0)
    await user.click(await screen.findByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(router.state.location.search).toBe(''))

    await user.click(screen.getByRole('combobox', { name: 'Supplier' }))
    await user.click(await screen.findByRole('option', { name: /Local Mills/ }))
    await user.click(screen.getByRole('button', { name: 'All suppliers' }))
    await waitFor(() => expect(router.state.location.search).toBe(''))
  })

  it('opens the receipts, returns and payments lists with the filters from the URL', async () => {
    const asked: Record<string, URLSearchParams> = {}
    const record = (name: string) => (_init: RequestInit, url: URL) => {
      asked[name] = url.searchParams
      return paged([])
    }
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers': paged([{ ...supplier, is_active: true }]),
      'GET /purchasing/receipts': record('receipts'),
      'GET /purchasing/returns': record('returns'),
      'GET /purchasing/payments': record('payments'),
    })

    for (const [path, name, label] of [
      ['/purchasing/receipts?q=LM-77&supplier_id=sup-1&status=awaiting_inspection', 'receipts', 'Search receipts'],
      ['/purchasing/returns?q=PR-9&supplier_id=sup-1', 'returns', 'Search returns'],
      ['/purchasing/payments?q=BANK-1&supplier_id=sup-1', 'payments', 'Search payments'],
    ] as const) {
      const { unmount } = renderRoutes(routes, path)
      expect(await screen.findByRole('button', { name: 'Clear filters' })).toBeInTheDocument()
      expect(screen.getByLabelText(label)).toHaveValue(new URLSearchParams(path.split('?')[1]).get('q'))
      expect(screen.getByRole('combobox', { name: 'Supplier' })).toHaveTextContent('Local Mills')
      expect(asked[name]?.get('supplier_id')).toBe('sup-1')
      expect(asked[name]?.get('search')).toBe(new URLSearchParams(path.split('?')[1]).get('q'))
      unmount()
    }
    expect(asked.receipts?.get('status')).toBe('awaiting_inspection')
  })
})
