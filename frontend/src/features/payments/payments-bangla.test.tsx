import { screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: the payments ledger and customer payments in Bangla. */

const cashier = () => makeCurrentUser({ permissions: ['branches.view', 'payments.view', 'sales.view'] })
const entry = {
  id: 'p-1', branch_id: 'b-1', direction: 'in', method: 'mobile_banking', method_label: 'Mobile banking', currency: 'BDT', amount: '1500.00',
  source_type: 'sale', source_label: 'Sales', source_id: 's-1', source_number: 'INV-MAIN-000001', customer_id: null, reference: 'TRX9K2', description: null,
  session: { id: 'rs-1', number: 'RS-000001' }, created_by: { id: 'u-1', name: 'Rahim Uddin' }, created_at: '2026-11-02T05:00:00Z',
}
const pagination = { current_page: 1, per_page: 25, total: 1, last_page: 1 }

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))
afterEach(() => resetAdminLocale())

describe('Payments in Bangla (BN3a)', () => {
  it('lists the payments ledger in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(cashier()), 'GET /payments': ok([entry], { pagination, totals: { in: '1500.00', out: '0.00', net: '1500.00' } }) })
    renderRoutes(routes, '/payments')

    expect(await screen.findByRole('heading', { name: 'পেমেন্ট' })).toBeInTheDocument()
    const totals = await screen.findByLabelText('মোট হিসাব')
    expect(totals).toHaveTextContent('টাকা এসেছে')
    expect(totals).toHaveTextContent('৳1,500.00')
    const row = screen.getByRole('link', { name: 'INV-MAIN-000001' }).closest('tr') as HTMLElement
    expect(row).toHaveTextContent('বিক্রি')
    expect(within(row).getByText('মোবাইল ব্যাংকিং')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows a refused list in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(cashier()), 'GET /customer-payments': fail(403, 'FORBIDDEN', 'This action is unauthorized.') })
    renderRoutes(routes, '/payments/customers')

    expect(await screen.findByRole('alert')).toHaveTextContent(bn['errors.FORBIDDEN'])
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})
