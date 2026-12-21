import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { useHoldMutation } from '@/features/pos/api'
import { salesManager } from '@/test/fixtures'
import { createTestQueryClient, fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** Module audit 5 (docs/audit/modules/pos-sales-audit.md): PS-01 – PS-03. */

const page = (items: unknown[] = []) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

const sale = {
  id: 'sa-1', number: 'INV-MAIN-000007', status: 'completed', sold_at: '2026-10-31T06:00:00Z',
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, branch: { id: 'b-1', name: 'Main Branch' },
  customer: null, cashier: { id: 'u-4', name: 'Pos Cashier' },
  tax_mode: 'exclusive', currency: 'BDT', subtotal: '100.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', total: '100.00',
  paid_total: '100.00', change_total: '0.00', due_total: '0.00', cancelled_at: null, cancelled_by: null, cancellation_reason: null,
  notes: null, invoice_discount: null, cost_total: null,
  lines: [{ id: 'sl-1', variant_id: 'v-1', product_name: 'Soap', variant_name: null, sku: 'SOAP', unit_code: 'pcs', quantity: '1.000', unit_price: '100.00', discount: null,
    line_subtotal: '100.00', discount_amount: '0.00', invoice_discount_share: '0.00', net_amount: '100.00', tax_rate: '0.0000', tax_amount: '0.00', line_total: '100.00',
    unit_cost: null, batches: [], serials: [], returned_serials: [], returned_quantity: '0.000', pending_return_quantity: '0.000' }],
  returns: [],
  payments: [{ id: 'p-1', kind: 'payment', method: 'cash', method_label: 'Cash', amount: '100.00', tendered: null, reference: null, created_at: '2026-10-31T06:00:00Z', created_by: 'Pos Cashier' }],
  receipt: { organization_name: 'Corner Shop', header: null, footer: null, branch: { id: 'b-1', code: 'MAIN', name: 'Main Branch', address: null, phone: null, email: null }, timezone: 'Asia/Dhaka' },
}

const summary = {
  date: '2026-10-30', timezone: 'Asia/Dhaka', branch_id: null, currency: 'BDT', sales_count: 1, gross_sales: '100.00', discounts: '0.00', net_sales: '100.00',
  tax: '0.00', total: '100.00', average_sale: '100.00', cost: null, gross_profit: null, paid: '100.00', due: '0.00', cancelled_count: 0, cancelled_total: '0.00', payments: [],
}

describe('PS-01: holding a cart sends an Idempotency-Key', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>

  it('reuses the key when a hold is retried after a server error, and takes a new one after success', async () => {
    const keys: (string | null)[] = []
    mockApi({
      'POST /pos/held': (init) => {
        keys.push(new Headers(init.headers).get('Idempotency-Key'))
        return keys.length === 1 ? fail(503, 'SERVICE_UNAVAILABLE', 'Try again.') : ok({ id: 'h-1' })
      },
    })
    const { result } = renderHook(() => useHoldMutation(), { wrapper })
    const input = { store_id: 's-1', lines: [{ variant_id: 'v-1', quantity: '1' }], label: 'Rina' } as never

    await act(async () => { await result.current.mutateAsync(input).catch(() => undefined) })
    await act(async () => { await result.current.mutateAsync(input) })
    await act(async () => { await result.current.mutateAsync(input) })

    expect(keys).toHaveLength(3)
    expect(keys[0]).toMatch(/^[\w-]{8,}$/)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })
})

describe('PS-02: list filters live in the URL', () => {
  it('sales: the URL drives the query, a filter change updates the URL, and the back arrow returns to it', async () => {
    const user = userEvent.setup()
    const queries: string[] = []
    mockApi({
      'GET /auth/me': ok(salesManager()),
      'GET /sales/summary': ok(summary),
      'GET /sales': (_init, url) => { queries.push(url.search); return page([sale]) },
      'GET /sales/sa-1': ok(sale),
    })
    const { router } = renderRoutes(routes, '/sales?date=2026-10-30&status=completed&page=2')

    await waitFor(() => expect(queries.at(-1)).toContain('page=2'))
    expect(queries.at(-1)).toContain('from=2026-10-30')
    expect(queries.at(-1)).toContain('status=completed')

    await user.type(screen.getByRole('textbox', { name: 'Search invoices' }), 'INV')
    await waitFor(() => expect(router.state.location.search).toContain('search=INV'))
    // A new search goes back to page 1, so page leaves the URL; the day and status stay.
    expect(router.state.location.search).not.toContain('page=')
    expect(router.state.location.search).toContain('date=2026-10-30')

    const filtered = router.state.location.pathname + router.state.location.search
    await user.click(await screen.findByRole('link', { name: 'INV-MAIN-000007' }))
    expect(await screen.findByRole('heading', { name: 'INV-MAIN-000007' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Back to sales' }))
    await waitFor(() => expect(router.state.location.pathname + router.state.location.search).toBe(filtered))
  })

  it('sales detail opened directly: the back arrow goes to the plain list', async () => {
    mockApi({ 'GET /auth/me': ok(salesManager()), 'GET /sales/sa-1': ok(sale) })
    renderRoutes(routes, '/sales/sa-1')

    expect(await screen.findByRole('link', { name: 'Back to sales' })).toHaveAttribute('href', '/sales')
  })

  it.each([
    ['returns', '/returns?status=pending&page=3', 'GET /returns', ['status=pending', 'page=3']],
    ['register sessions', '/cash-registers/sessions?status=closed&page=2', 'GET /register-sessions', ['status=closed', 'page=2']],
    ['layaways', '/layaways?status=all&search=Rina&page=2', 'GET /layaways', ['q=Rina', 'page=2']],
  ])('%s: the URL drives the query', async (_name, path, route, expected) => {
    const queries: string[] = []
    mockApi({
      'GET /auth/me': ok(salesManager()),
      [route]: (_init, url) => { queries.push(url.search); return page() },
    })
    renderRoutes(routes, path)

    await waitFor(() => expect(queries.length).toBeGreaterThan(0))
    for (const part of expected) expect(queries.at(-1)).toContain(part)
  })

  it('layaways: the default status (open) stays out of the URL but is still sent', async () => {
    const queries: string[] = []
    mockApi({
      'GET /auth/me': ok(salesManager()),
      'GET /layaways': (_init, url) => { queries.push(url.search); return page() },
    })
    const { router } = renderRoutes(routes, '/layaways')

    await waitFor(() => expect(queries.at(-1)).toContain('status=open'))
    expect(router.state.location.search).toBe('')
  })
})

describe('PS-03: no Cancel on a sale paid with layaway deposits', () => {
  it('hides Cancel sale when a payment is a layaway deposit, and keeps it otherwise', async () => {
    const pickup = { ...sale, id: 'sa-2', number: 'INV-MAIN-000008', payments: [{ ...sale.payments[0], method: 'layaway', method_label: 'Layaway deposits' }] }
    mockApi({ 'GET /auth/me': ok(salesManager()), 'GET /sales/sa-2': ok(pickup), 'GET /sales/sa-1': ok(sale) })
    const { router } = renderRoutes(routes, '/sales/sa-2')

    expect(await screen.findByRole('heading', { name: 'INV-MAIN-000008' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel sale' })).not.toBeInTheDocument()

    await act(() => router.navigate('/sales/sa-1'))
    expect(await screen.findByRole('heading', { name: 'INV-MAIN-000007' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel sale' })).toBeInTheDocument()
  })
})
