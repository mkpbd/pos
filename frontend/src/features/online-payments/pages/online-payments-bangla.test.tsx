import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { PaymentGateway } from '@/features/online-payments/api'
import { orderManager } from '@/features/web-orders/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3b: Online store → Payments in Bangla (method names typed by staff are data). */

const gateways = (): PaymentGateway[] => [
  { code: 'cod', display_name: 'COD', is_enabled: true, instructions: null, settings: { max_order_total: null }, sort_order: 0 },
  { code: 'bank_transfer', display_name: 'Bank', is_enabled: false, instructions: null, settings: { hold_hours: 48 }, sort_order: 1 },
  { code: 'bkash_manual', display_name: 'bKash', is_enabled: false, instructions: null, settings: { hold_hours: 24, account_type: 'personal' }, sort_order: 2 },
]

afterEach(() => resetAdminLocale())

describe('Online payments in Bangla (BN3b)', () => {
  it('shows the payment methods, Send Money and the Bangla section in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(orderManager()), 'GET /payment-gateways': ok(gateways()) })
    renderRoutes(routes, '/storefront/payments')

    const forms = await screen.findAllByRole('form')
    expect(forms.map((f) => f.getAttribute('aria-label'))).toEqual(['ক্যাশ অন ডেলিভারি সেটিংস', 'ব্যাংক ট্রান্সফার সেটিংস', 'বিকাশ (সেন্ড মানি) সেটিংস'])
    const bank = screen.getByRole('form', { name: 'ব্যাংক ট্রান্সফার সেটিংস' })
    const offerBank = within(bank).getByRole('switch', { name: 'চেকআউটে ব্যাংক ট্রান্সফার দিন' })
    expect(offerBank).not.toBeChecked()
    await user.click(offerBank)
    expect(within(bank).getByLabelText('অপরিশোধিত অর্ডার ধরে রাখুন (ঘণ্টা)')).toHaveValue('48')
    expect(within(bank).getByRole('button', { name: 'ব্যাংক ট্রান্সফার সেভ করুন' })).toBeEnabled()
    expect(screen.getByRole('heading', { name: 'বিকাশ, নগদ ও রকেট — সেন্ড মানি' })).toBeInTheDocument()
    const wallet = screen.getByRole('form', { name: 'বিকাশ (সেন্ড মানি) সেটিংস' })
    await user.click(within(wallet).getByRole('switch'))
    expect(within(wallet).getByRole('radio', { name: 'পার্সোনাল' })).toBeChecked()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    // The shared Bangla section (translations): its chrome in Bangla, the English text as placeholder.
    await user.click(within(bank).getByRole('button', { name: /বাংলা অনুবাদ/ }))
    expect(within(bank).getByText('অনুবাদ হয়নি')).toBeInTheDocument()
    expect(within(bank).getByLabelText('চেকআউটে নাম (বাংলায়)')).toHaveAttribute('placeholder', 'Bank')
    expect(within(bank).getByText(/কোনো ঘর খালি রাখলে ইংরেজি লেখাটি দেখানো হবে।/)).toBeInTheDocument()
  })

  it('checks a method in Bangla and shows a refused list in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(orderManager()), 'GET /payment-gateways': ok(gateways()) })
    const { unmount } = renderRoutes(routes, '/storefront/payments')

    const bank = await screen.findByRole('form', { name: 'ব্যাংক ট্রান্সফার সেটিংস' })
    await user.click(within(bank).getByRole('switch', { name: 'চেকআউটে ব্যাংক ট্রান্সফার দিন' }))
    await user.clear(within(bank).getByLabelText('অপরিশোধিত অর্ডার ধরে রাখুন (ঘণ্টা)'))
    await user.click(within(bank).getByRole('button', { name: 'ব্যাংক ট্রান্সফার সেভ করুন' }))
    expect(await within(bank).findByText('1 থেকে 168-এর মধ্যে পূর্ণ ঘণ্টা।')).toBeInTheDocument()
    expect(within(bank).getByText('কাস্টমারকে জানান কোথায় টাকা পাঠাতে হবে।')).toBeInTheDocument()
    unmount()

    mockApi({ 'GET /auth/me': ok(orderManager()), 'GET /payment-gateways': fail(403, 'FORBIDDEN', 'This action is unauthorized.') })
    renderRoutes(routes, '/storefront/payments')
    expect(await screen.findByRole('alert')).toHaveTextContent(bn['errors.FORBIDDEN'])
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})
