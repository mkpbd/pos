import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { candidate, candidatesReply } from '@/features/cod-remittances/test-data'
import { couriers, remitter } from '@/features/web-orders/test-data'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2a: COD remittances and recording one in Bangla, with no English UI words left. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

const remittance = {
  id: 'rem-1', number: 'REM-000001', courier_id: 'c-1', courier: { id: 'c-1', name: 'Pathao' }, reference: 'PTH-STMT-77', received_at: '2026-11-01',
  method: 'bank_transfer', method_label: 'Bank transfer', gross_amount: '2560.00', fee_amount: '50.00', net_amount: '2510.00', order_count: 2, currency: 'BDT',
}

const delivered = [
  candidate({ id: 'wo-1', number: 'WEB-000001', amount: '1560.00', total: '1560.00' }),
  candidate({ id: 'wo-3', number: 'WEB-000003', amount: '500.50', total: '500.50' }),
]

beforeEach(() => setAdminLocale('bn'))
afterEach(() => resetAdminLocale())

describe('COD remittances in Bangla (BN2a)', () => {
  it('lists remittances in Bangla', async () => {
    mockApi({
      'GET /auth/me': ok(remitter()),
      'GET /shipping/couriers': ok(couriers()),
      'GET /cod-remittances/outstanding': ok([]),
      'GET /cod-remittances': paged([remittance]),
    })
    renderRoutes(routes, '/cod-remittances')

    expect(await screen.findByRole('heading', { name: 'COD জমা' })).toBeInTheDocument()
    await screen.findByRole('link', { name: 'REM-000001' })
    const row = screen.getAllByRole('row')[1]!
    expect(row).toHaveTextContent('ব্যাংক ট্রান্সফার · 2টি অর্ডার')
    expect(row).toHaveTextContent('৳2,510.00')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('records a remittance in Bangla and shows the refused orders in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(remitter()),
      'GET /shipping/couriers': ok(couriers()),
      'GET /cod-remittances/candidates': candidatesReply(delivered),
      'POST /cod-remittances': fail(422, 'REMITTANCE_INVALID', 'Some orders cannot be remitted.', { orders: [{ id: 'wo-3', number: 'WEB-000003', reason: 'already_paid' }] }),
    })
    renderRoutes(routes, '/cod-remittances/new')

    expect(await screen.findByRole('heading', { name: 'নতুন COD জমা' })).toBeInTheDocument()
    await user.click(await screen.findByLabelText('যে কুরিয়ার টাকা দিয়েছে'))
    await user.click(await screen.findByRole('option', { name: 'Pathao' }))
    const table = await screen.findByRole('table', { name: 'জমার অর্ডার' })
    await user.click(within(table).getByRole('checkbox', { name: 'এই পেজের সব অর্ডার বাছাই করুন' }))
    expect(screen.getByTestId('running-total')).toHaveTextContent('2টি অর্ডার বাছাই করা · আদায় ৳2,060.50')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'জমা লিখুন' }))
    const confirm = await screen.findByRole('dialog', { name: 'এই জমা লিখবেন?' })
    expect(englishLeftovers(screenText(confirm))).toEqual([])
    await user.click(within(confirm).getByRole('button', { name: 'জমা লিখুন' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('কিছুই লেখা হয়নি: একটি অর্ডারের টাকা আর জমা নেওয়া যাবে না।')
    expect(within(table).getByTestId('invalid-reason')).toHaveTextContent('আগেই পরিশোধিত')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})
