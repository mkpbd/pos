import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: the loyalty program settings in Bangla. */

const manager = () => makeCurrentUser({ permissions: ['loyalty.view', 'loyalty.manage', 'customers.view'] })

afterEach(() => resetAdminLocale())

describe('Loyalty in Bangla (BN3a)', () => {
  it('shows the program rules in Bangla and a refused save in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /loyalty/settings': ok({ is_enabled: true, spend_amount: '100.00', points_per_spend: 2, point_value: '0.50', min_redeem_points: 10 }),
      'PUT /loyalty/settings': fail(403, 'FORBIDDEN', 'This action is unauthorized.'),
    })
    renderRoutes(routes, '/loyalty')

    expect(await screen.findByRole('heading', { name: 'লয়্যালটি প্রোগ্রাম' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'প্রোগ্রাম চালু (পয়েন্ট পাওয়া ও খরচ করা যাবে)' })).toBeChecked()
    expect(screen.getByTestId('loyalty-example')).toHaveTextContent('উদাহরণ: ৳100.00 কেনাকাটায় 2 পয়েন্ট, টিলে যার মূল্য ৳1.00।')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.clear(screen.getByLabelText('…কাস্টমার পাবেন (পয়েন্ট)'))
    await user.click(screen.getByRole('button', { name: 'সেভ করুন' }))
    expect(await screen.findByText('অন্তত 1, পূর্ণ সংখ্যা।')).toBeInTheDocument()

    await user.type(screen.getByLabelText('…কাস্টমার পাবেন (পয়েন্ট)'), '3')
    await user.click(screen.getByRole('button', { name: 'সেভ করুন' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(bn['errors.FORBIDDEN'])
  })
})
