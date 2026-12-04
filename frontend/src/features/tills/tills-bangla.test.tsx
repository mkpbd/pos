import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Till } from '@/features/tills/api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: the tills page in Bangla (till and store names are data). */

const branches = ok(
  [{ id: 'b-1', code: 'MAIN', name: 'Main Branch', email: null, phone: null, address: null, timezone: null, is_active: true, allow_negative_stock: false, created_at: '',
    stores: [{ id: 's-1', branch_id: 'b-1', code: 'SHOP', name: 'Main shop', type: 'store', is_active: true }] }],
  { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } },
)
const till = (overrides: Partial<Till> = {}): Till => ({
  id: 't-1', name: 'Counter 1', store: { id: 's-1', name: 'Main shop' }, created_by: { id: 'u-1', name: 'Rahim Uddin' },
  created_at: '2026-11-20T04:00:00Z', last_used_at: null, revoked_at: null, is_this_device: true, ...overrides,
})

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('Tills in Bangla (BN3a)', () => {
  it('shows this device and every till in Bangla, and a refused set-up in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'pos.terminals.manage'] })),
      'GET /branches': branches,
      'GET /pos/terminals': ok([till(), till({ id: 't-9', name: 'Old till', is_this_device: false, revoked_at: '2026-11-21T04:00:00Z' })]),
      'POST /pos/terminals': fail(403, 'FORBIDDEN', 'This action is unauthorized.'),
    })
    renderRoutes(routes, '/settings/tills')

    expect(await screen.findByRole('heading', { name: 'টিল' })).toBeInTheDocument()
    expect(await screen.findByTestId('this-device-till')).toHaveTextContent('এই ডিভাইস Main shop-এর টিল Counter 1।')
    const table = screen.getByRole('table', { name: 'টিল' })
    expect(within(table).getByText('বাতিল')).toBeInTheDocument()
    expect(within(table).getAllByText('কখনো না')).toHaveLength(2)
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'আবার সেট আপ করুন' }))
    const form = screen.getByRole('form', { name: 'এই ডিভাইসটি টিল হিসেবে সেট আপ করুন' })
    await user.click(within(form).getByRole('button', { name: 'এই ডিভাইসটি টিল হিসেবে সেট আপ করুন' }))
    expect(within(form).getByText('এই টিল কোন স্টোর থেকে বিক্রি করবে তা বেছে নিন।')).toBeInTheDocument()
    expect(englishLeftovers(screenText(form))).toEqual([])

    await user.click(within(form).getByRole('combobox', { name: 'স্টোর' }))
    await user.click(await screen.findByRole('option', { name: /Main shop/ }))
    await user.type(within(form).getByLabelText('টিলের নাম'), 'Front desk')
    await user.click(within(form).getByRole('button', { name: 'এই ডিভাইসটি টিল হিসেবে সেট আপ করুন' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(bn['errors.FORBIDDEN'])
  })
})
