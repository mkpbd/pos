import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2a: the gift card list and voiding a card in Bangla, with no English UI words left. */

const card = {
  id: 'gc-1', code_last4: 'K7QP', kind: 'gift_card', initial_value: '1000.00', balance: '650.00', currency: 'BDT', status: 'active',
  expires_at: '2027-11-25T00:00:00Z', expired: false, customer: { id: 'c-1', name: 'Rina Akter' }, issued_by: { id: 'u-4', name: 'Pos Cashier' },
  issued_at: '2026-11-25T06:00:00Z',
}
const manager = () => makeCurrentUser({ permissions: ['branches.view', 'customers.view', 'gift_cards.view', 'gift_cards.manage'] })

afterEach(() => resetAdminLocale())

describe('Gift cards in Bangla (BN2a)', () => {
  it('lists cards and shows a refused void in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /gift-cards': ok([card], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
      'POST /gift-cards/gc-1/void': fail(422, 'GIFT_CARD_INVALID', 'Gift card ••••K7QP is already void.'),
    })
    renderRoutes(routes, '/gift-cards')

    const table = await screen.findByRole('table', { name: 'গিফট কার্ড' })
    expect(within(table).getByRole('row', { name: /••••K7QP/ })).toHaveTextContent('৳650.00')
    expect(within(table).getByText('চালু')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ভাউচার দিন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(within(table).getByRole('button', { name: '••••K7QP বাতিল করুন' }))
    const dialog = await screen.findByRole('dialog', { name: 'গিফট কার্ড ••••K7QP বাতিল করবেন?' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.type(within(dialog).getByLabelText('কারণ'), 'হারিয়ে গেছে')
    await user.click(within(dialog).getByRole('button', { name: 'বাতিল করুন' }))
    expect(await within(dialog).findByText('নিশ্চিত করতে “এখনই বাতিল” চাপুন।')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'এখনই বাতিল' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(bn['errors.GIFT_CARD_INVALID'])
  })
})
