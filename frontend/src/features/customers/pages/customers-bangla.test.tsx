import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { catalogManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2a: the customer list and the customer form in Bangla, with no English UI words left. */

const customer = {
  id: 'c-1', code: 'CUS-000001', name: 'Rina Akter', phone: '01711-000000', email: null, address: null, tax_number: null, notes: null,
  group: { id: 'g-1', name: 'Traders', discount_percent: '5.00' }, credit_limit: '5000.00', opening_balance: '0.00', is_active: true, archived_at: null,
}

afterEach(() => {
  resetAdminLocale()
  vi.restoreAllMocks()
})

describe('Customers in Bangla (BN2a)', () => {
  it('lists customers and shows the form and a refused phone number in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const error = vi.spyOn(toast, 'error')
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /customers': ok([customer], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
      'GET /customer-groups': ok([{ id: 'g-1', name: 'Traders', description: null, discount_percent: '5.00', price_level: 'retail', customers_count: 1 }]),
      'POST /customers': fail(422, 'PHONE_IN_USE', 'Another customer already has this phone number.'),
    })
    renderRoutes(routes, '/customers')

    expect(await screen.findByRole('heading', { name: 'কাস্টমার' })).toBeInTheDocument()
    expect(await screen.findByText('Rina Akter')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'বাকির সীমা' })).toBeInTheDocument()
    expect(screen.getByText('চালু')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নতুন কাস্টমার' }))
    const dialog = await screen.findByRole('dialog', { name: 'নতুন কাস্টমার' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'কাস্টমার তৈরি করুন' }))
    expect(await within(dialog).findByText('আবশ্যক।')).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('নাম'), 'Rina Akter')
    await user.type(within(dialog).getByLabelText('ফোন'), '01711-000000')
    await user.click(within(dialog).getByRole('button', { name: 'কাস্টমার তৈরি করুন' }))
    await waitFor(() => expect(error).toHaveBeenCalledWith(bn['errors.PHONE_IN_USE']))
  })
})
