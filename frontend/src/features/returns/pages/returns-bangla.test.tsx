import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { salesManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2a: the returns list and a return waiting for approval in Bangla, with no English UI words left. */

const pendingReturn = {
  id: 'ret-1', number: 'RET-MAIN-000001', status: 'pending', sale: { id: 'sa-1', number: 'INV-MAIN-000007' },
  branch: { id: 'b-1', name: 'Main Branch' }, store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, customer: { id: 'c-1', name: 'Rina Akter' },
  reason: { id: 'rr-1', name: 'Torn box' }, notes: null, currency: 'BDT', subtotal: '100.00', tax_total: '0.00', total: '100.00',
  credited_total: '0.00', refunded_total: '0.00', requested_by: { id: 'u-4', name: 'Pos Cashier' }, requested_at: '2026-10-31T08:00:00Z',
  decided_by: null, decided_at: null, rejection_reason: null, exchange_sale: null, exchange_sale_number: null,
  lines: [{ id: 'rl-1', sale_line_id: 'sl-1', variant_id: 'v-1', product_name: 'Cough Syrup', variant_name: null, sku: 'SYR', unit_code: 'pcs',
    quantity: '1.000', restock: true, net_amount: '100.00', tax_amount: '0.00', line_total: '100.00', serials: [], batches: [{ batch_number: null, quantity: '1.000' }] }],
  refunds: [],
  settlement: { credit: '0.00', refund_due: '100.00', refundable: [{ method: 'cash', label: 'Cash', max: null }] },
}

afterEach(() => resetAdminLocale())

describe('Sales returns in Bangla (BN2a)', () => {
  it('lists returns in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(salesManager()),
      'GET /returns': ok([pendingReturn], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
    })
    renderRoutes(routes, '/returns')

    expect(await screen.findByRole('heading', { name: 'বিক্রি ফেরত' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'RET-MAIN-000001' })).toBeInTheDocument()
    expect(screen.getByText('অনুমোদনের অপেক্ষায়')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'কারণসমূহ' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows a pending return and a refused approval in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(salesManager()),
      'GET /returns/ret-1': ok(pendingReturn),
      'POST /returns/ret-1/approve': fail(422, 'REFUND_MISMATCH', 'The refunds must add up.'),
    })
    renderRoutes(routes, '/returns/ret-1')

    expect(await screen.findByRole('heading', { name: 'RET-MAIN-000001' })).toBeInTheDocument()
    expect(screen.getByText('এখন অনুমোদন দিলে নিষ্পত্তি')).toBeInTheDocument()
    expect(screen.getByText(/ব্যাচ নেই/)).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'অনুমোদন দিন' }))
    const dialog = await screen.findByRole('dialog', { name: 'RET-MAIN-000001 অনুমোদন দিন' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'ফেরত অনুমোদন দিন' }))

    expect(await within(dialog).findByText(bn['errors.REFUND_MISMATCH'])).toBeInTheDocument()
  })
})
