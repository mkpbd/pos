import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { salesManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2a: the sales list and a sale document in Bangla, with no English UI words left. */

const sale = {
  id: 'sa-1', number: 'INV-MAIN-000007', status: 'completed', sold_at: '2026-10-31T06:00:00Z', is_exchange: false,
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, branch: { id: 'b-1', name: 'Main Branch' },
  customer: { id: 'c-1', code: 'CUS-000001', name: 'Rahman Traders', phone: null }, cashier: { id: 'u-4', name: 'Pos Cashier' },
  tax_mode: 'exclusive', currency: 'BDT', subtotal: '200.00', item_discount_total: '0.00', invoice_discount_total: '10.00', tax_total: '28.50', total: '218.50',
  paid_total: '200.00', change_total: '0.00', due_total: '18.50', cancelled_at: null, cancelled_by: null, cancellation_reason: null,
  notes: null, invoice_discount: { type: 'percent', value: '5.00', source: 'customer_group' }, cost_total: '120.00',
  lines: [{ id: 'sl-1', variant_id: 'v-1', product_name: 'Cough Syrup', variant_name: null, sku: 'SYR', unit_code: 'pcs', quantity: '2.000', unit_price: '100.00', discount: null,
    line_subtotal: '200.00', discount_amount: '0.00', invoice_discount_share: '10.00', net_amount: '190.00', tax_rate: '15.0000', tax_amount: '28.50', line_total: '218.50',
    unit_cost: '60.0000', batches: [{ batch_number: 'B-12', expires_on: '2027-03-31', quantity: '2.000' }], serials: [],
    returned_serials: [], returned_quantity: '0.000', pending_return_quantity: '0.000' }],
  returns: [],
  payments: [{ id: 'p-1', kind: 'payment', method: 'card', method_label: 'Card', amount: '200.00', tendered: null, reference: 'VISA 4242', created_at: '2026-10-31T06:00:00Z', created_by: 'Pos Cashier' }],
  receipt: { organization_name: 'Corner Shop', header: null, footer: null, branch: null, timezone: 'Asia/Dhaka' },
}

const summary = {
  date: '2026-10-31', timezone: 'Asia/Dhaka', branch_id: null, currency: 'BDT', sales_count: 3, gross_sales: '500.00', discounts: '10.00', net_sales: '490.00',
  tax: '28.50', total: '518.50', average_sale: '172.83', cost: '200.00', gross_profit: '290.00', paid: '500.00', due: '18.50', cancelled_count: 1, cancelled_total: '50.00',
  payments: [{ method: 'cash', label: 'Cash', amount: '300.00' }, { method: 'card', label: 'Card', amount: '200.00' }],
}

afterEach(() => {
  resetAdminLocale()
  vi.restoreAllMocks()
})

describe('Sales in Bangla (BN2a)', () => {
  it('shows the day summary and the list in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(salesManager()),
      'GET /sales/summary': ok(summary),
      'GET /sales': ok([sale], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
    })
    renderRoutes(routes, '/sales')

    expect(await screen.findByRole('heading', { name: 'বিক্রি' })).toBeInTheDocument()
    expect(await screen.findByText('৳518.50')).toBeInTheDocument()
    expect(screen.getByText('মোট লাভ')).toBeInTheDocument()
    expect(screen.getByLabelText('পেমেন্টের ধরন অনুযায়ী')).toHaveTextContent('কার্ড: ৳200.00')
    expect(screen.getByRole('columnheader', { name: 'ইনভয়েস' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows a sale in Bangla and the server refusal to cancel it in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const error = vi.spyOn(toast, 'error')
    mockApi({
      'GET /auth/me': ok(salesManager()),
      'GET /sales/sa-1': ok(sale),
      'POST /sales/sa-1/cancel': fail(422, 'SALE_HAS_RETURNS', 'This sale has returns.'),
    })
    renderRoutes(routes, '/sales/sa-1')

    expect(await screen.findByRole('heading', { name: 'INV-MAIN-000007' })).toBeInTheDocument()
    expect(screen.getByText('সম্পন্ন')).toBeInTheDocument()
    expect(screen.getByText('ভ্যাট (দামের বাইরে)')).toBeInTheDocument()
    expect(screen.getByText(/B-12 \(2, মেয়াদ 2027-03-31\)/)).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'বিক্রি বাতিল করুন' }))
    const dialog = await screen.findByRole('dialog', { name: 'INV-MAIN-000007 বাতিল করবেন?' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.type(within(dialog).getByLabelText('কারণ'), 'ভুল বিল')
    await user.click(within(dialog).getByRole('button', { name: 'বিক্রি বাতিল করুন' }))

    await waitFor(() => expect(error).toHaveBeenCalledWith(bn['errors.SALE_HAS_RETURNS']))
  })
})
