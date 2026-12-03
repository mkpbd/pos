import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2b: the supplier performance list and the supplier page's Performance tab in Bangla. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const buyer = () => makeCurrentUser({ permissions: ['branches.view', 'suppliers.view', 'purchases.view'] })
const mills = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const metrics = (overrides: Record<string, unknown> = {}) => ({
  orders: 6, spend: '48250.50', on_time_rate: '83.33', fill_rate: '97.5', avg_lead_days: '3.25', return_rate: '1.2', quality_rate: '96', price_change_pct: '4.04',
  quote_response_rate: '100', quotes_won: 2, score: '88.6', ...overrides,
})

afterEach(() => resetAdminLocale())

describe('Supplier performance in Bangla (BN2b)', () => {
  it('scores suppliers in Bangla with no English UI words', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(buyer()),
      'GET /purchasing/supplier-performance': paged([{ supplier: mills, ...metrics() }, { supplier: { ...mills, id: 'sup-2', name: 'Fresh Foods' }, ...metrics({ score: null, avg_lead_days: '1' }) }]),
    })
    renderRoutes(routes, '/purchasing/supplier-performance')

    expect(await screen.findByText('Local Mills')).toBeInTheDocument()
    expect(screen.getByText('89 · ভালো')).toBeInTheDocument()
    expect(screen.getByText('তথ্য নেই')).toBeInTheDocument()
    expect(screen.getByText('3.3 দিন')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /স্কোর/ })).toHaveAttribute('aria-sort', 'descending')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows a refused list in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(buyer()), 'GET /purchasing/supplier-performance': fail(403, 'FORBIDDEN', 'This action is unauthorized.') })
    renderRoutes(routes, '/purchasing/supplier-performance')
    expect(await screen.findByText(bn['errors.FORBIDDEN'])).toBeInTheDocument()
  })

  it('shows the Performance tab of a supplier in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(buyer()),
      'GET /suppliers/sup-1': ok({ ...mills, contact_person: null, phone: null, email: null, address: null, tax_number: null, payment_terms_days: 30, opening_balance: '0.00', notes: null, is_active: true, archived_at: null }),
      'GET /purchasing/supplier-products': paged([]),
      'GET /purchasing/suppliers/sup-1/performance': ok({
        supplier: mills, date_from: '2026-08-09', date_to: '2026-11-06', metrics: metrics(),
        trend: [{ month: '2026-10', orders: 2, on_time_rate: '75', fill_rate: '100', spend: '20000.00' }],
        problem_deliveries: [{ purchase_order: { id: 'po-4', number: 'PO-000004' }, expected_date: '2026-10-10', received_date: null, days_late: 4, short_quantity: '2.000' }],
        rejections: [{ id: 'rj-1', goods_receipt: { id: 'gr-1', number: 'GRN-000001' }, date: '2026-10-12', product: 'Miniket Rice', rejected_quantity: '2.000', delivered_quantity: '10.000', reason: 'damaged', note: null }],
      }),
    })
    renderRoutes(routes, '/suppliers/sup-1?tab=performance')

    expect(await screen.findByTestId('kpi-spend')).toHaveTextContent('৳48,250.50')
    expect(screen.getByText('মোট কেনা · 6টি অর্ডার')).toBeInTheDocument()
    expect(screen.getByText('এখনো আসেনি')).toBeInTheDocument()
    expect(screen.getByText('নষ্ট')).toBeInTheDocument()
    const panel = screen.getByRole('tabpanel')
    expect(panel).not.toHaveTextContent('Oct 2026')
    expect(englishLeftovers(screenText(panel))).toEqual([])
  })
})
