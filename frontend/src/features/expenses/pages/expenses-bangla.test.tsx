import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2a: the expenses screen and a new expense in Bangla, with no English UI words left. */

const accountant = () => makeCurrentUser({ permissions: ['branches.view', 'expenses.manage', 'expenses.view'] })
const entry = {
  id: 'e-1', number: 'EXP-000001', type: 'expense', occurred_on: '2026-11-02', category: { id: 'ec-1', name: 'Utilities' }, party: 'DESCO',
  method: 'cash', method_label: 'Cash', reference: 'BILL-77', notes: null, amount: '1200.00', currency: 'BDT', voided_at: null, voided_by: null, void_reason: null,
}

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))
afterEach(() => resetAdminLocale())

describe('Expenses in Bangla (BN2a)', () => {
  it('lists expenses and shows a refused cash expense in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /expense-categories': ok([{ id: 'ec-1', type: 'expense', name: 'Utilities', is_active: true }]),
      'GET /expenses': ok([entry], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 }, totals: { amount: '1200.00' }, by_category: [{ id: 'ec-1', name: 'Utilities', total: '1200.00', entries: 1 }] }),
      'POST /expenses': fail(422, 'CASH_SESSION_REQUIRED', 'Open a register session first.'),
    })
    renderRoutes(routes, '/expenses')

    expect(await screen.findByRole('heading', { name: 'খরচ' })).toBeInTheDocument()
    expect(await screen.findByTestId('expense-total')).toHaveTextContent('৳1,200.00')
    expect(screen.getByText('মোট খরচ')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'অন্যান্য আয়' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: /ক্যাশ/ })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন খরচ' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন খরচ' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('combobox', { name: 'খাত' }))
    await user.click(await screen.findByRole('option', { name: 'Utilities' }))
    await user.type(within(dialog).getByLabelText('টাকার পরিমাণ'), '1200')
    await user.click(within(dialog).getByRole('button', { name: 'খরচ লিখুন' }))

    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent(bn['errors.CASH_SESSION_REQUIRED'])
    expect(within(alert).getByRole('link', { name: 'ক্যাশ রেজিস্টার' })).toBeInTheDocument()
  })
})
