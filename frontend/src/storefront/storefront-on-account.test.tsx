import { configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api/client'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { placementProblem } from './checkout/placement-errors'
import { bn } from './i18n/bn'
import { en } from './i18n/en'
import { createTranslator } from './i18n/translate'
import { paymentLine, paymentStateKey } from './payments/manual-methods'
import { storefrontRoutes } from './routes'
import { addressFixture, bootstrapFixture, cartFixture, cartLine, checkoutOptionsFixture, customerFixture, orderFixture, previewFixture, resetLocale, shippingMethodFixture } from './test-fixtures'
import type { CheckoutPreview, CustomerCredit } from './types'

/* CT3 (storefront): a signed-in customer with a credit limit buys on account. */

vi.setConfig({ testTimeout: 20_000 })
configure({ asyncUtilTimeout: 4_000 })

afterEach(() => {
  resetLocale()
  localStorage.clear()
  sessionStorage.clear()
})

const bodyOf = (init: RequestInit) => JSON.parse(String(init.body ?? 'null')) as Record<string, unknown>
const position = (overrides: Partial<CustomerCredit> = {}): CustomerCredit => ({
  outstanding: '1000.00', held: '0.00', credit_limit: '5000.00', available: '4000.00', overdue: '0.00', pay_by: '2027-02-05', credit_days: 30, ...overrides,
})
const onAccountMethod = { code: 'on_account' as const, display_name: 'On account' }

function checkout(credit: CheckoutPreview['credit'], options: { place?: ReturnType<typeof fail>; only?: boolean } = {}) {
  const placed: Record<string, unknown>[] = []
  mockApi({
    'GET /store/bootstrap': ok(bootstrapFixture()),
    'GET /store/account/me': ok(customerFixture()),
    'GET /store/account/addresses': ok([addressFixture('addr-1', { is_default_shipping: true })]),
    'GET /store/cart': ok(cartFixture([cartLine('l-1')])),
    'GET /store/wishlist': ok({ items: [] }),
    'GET /store/checkout/options': ok(checkoutOptionsFixture({ signed_in: true, payment_methods: options.only ? [onAccountMethod] : [{ code: 'cod', display_name: 'Cash on delivery' }, onAccountMethod] })),
    'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: null }]),
    'GET /store/geo/districts': ok([{ id: 47, division_id: 3, name: 'Dhaka', name_bn: null }]),
    'POST /store/checkout/preview': (init) => {
      const method = bodyOf(init).payment_method as 'cod' | 'on_account' | undefined
      return ok(previewFixture({
        shipping_methods: [shippingMethodFixture('sm-home')], shipping_method_id: 'sm-home', shipping_total: '60.00', total: '960.00', credit,
        payment_method: method === 'on_account' && credit?.problem !== null ? null : (method ?? null),
      }))
    },
    'POST /store/checkout': (init) => {
      placed.push(bodyOf(init))
      return options.place ?? ok({ order: orderFixture({ payment_method: 'on_account', payment_method_label: 'On account', on_account: { amount: '960.00', credit_days: 30, due_date: null } }), access_token: null })
    },
    'GET /store/orders/WEB-000001': ok(orderFixture({ payment_method: 'on_account', payment_method_label: 'On account', on_account: { amount: '960.00', credit_days: 30, due_date: null } })),
  })
  renderRoutes(storefrontRoutes, '/checkout')
  return placed
}

describe('checkout on account', () => {
  it('shows the credit left and the days to pay, and places the order on account', async () => {
    const placed = checkout({ ...position(), problem: null })
    const user = userEvent.setup()
    const option = await screen.findByRole('radio', { name: /On account/ })
    expect(option).not.toBeChecked()
    expect(await screen.findByTestId('credit-left')).toHaveTextContent('৳4,000.00 of your ৳5,000.00 credit is left.')
    expect(screen.getByText('Pay within 30 days of delivery.')).toBeInTheDocument()

    await user.click(option)
    await waitFor(() => expect(screen.getByRole('button', { name: /place order/i })).toBeEnabled())
    expect(option).toBeChecked()
    await user.click(screen.getByRole('button', { name: /place order/i }))
    expect(await screen.findByTestId('order-payment')).toHaveTextContent('On account · Pay within 30 days of delivery')
    expect(placed).toHaveLength(1)
    expect(placed[0]).toMatchObject({ payment_method: 'on_account', expected_total: '960.00' })
  })

  it('cannot be chosen when something is overdue or the order is more than what is left', async () => {
    checkout({ ...position({ overdue: '400.00' }), problem: 'overdue' })
    await waitFor(() => expect(screen.getByRole('radio', { name: /On account/ })).toBeDisabled())
    expect(screen.getByTestId('credit-problem')).toHaveTextContent('৳400.00 was due on Feb 5, 2027. Please pay the shop first, or choose another payment method.')
  })

  it('says how much credit is left when the order is more than that', async () => {
    checkout({ ...position({ available: '500.00' }), problem: 'limit' })
    await waitFor(() => expect(screen.getByRole('radio', { name: /On account/ })).toBeDisabled())
    expect(screen.getByTestId('credit-problem')).toHaveTextContent('This order is more than the credit you have left: ৳500.00 of ৳5,000.00.')
  })

  it('is never chosen for the shopper, even when it is the only way to pay', async () => {
    checkout({ ...position(), problem: null }, { only: true })
    expect(await screen.findByTestId('credit-left')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /On account/ })).not.toBeChecked()
  })

  it('explains a refusal at the payment method', async () => {
    checkout({ ...position(), problem: null }, { place: fail(422, 'CREDIT_LIMIT_EXCEEDED', 'Only 500.00 of the credit limit is left.') })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: /On account/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /place order/i })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: /place order/i }))
    const problem = await screen.findByTestId('checkout-problem')
    expect(problem).toHaveAttribute('data-code', 'CREDIT_LIMIT_EXCEEDED')
    expect(problem).toHaveTextContent('This order is more than the credit you have left. Please choose another payment method.')
  })

  const changed = (preview: Partial<CheckoutPreview>) =>
    fail(409, 'TOTAL_CHANGED', 'The order total changed.', { expected_total: '960.00', total: '1010.00', preview: previewFixture({ shipping_methods: [shippingMethodFixture('sm-home')], shipping_method_id: 'sm-home', shipping_total: '60.00', total: '1010.00', payment_method: 'on_account', ...preview }) })

  it.each([
    // As a server that leaves `credit` out would answer.
    ['without credit', { credit: undefined }],
    ['with credit', { credit: { ...position(), problem: null } }],
  ] as [string, Partial<CheckoutPreview>][])('keeps the choice when the total changed (%s), so the shopper only confirms the new one', async (_, preview) => {
    const placed = checkout({ ...position(), problem: null }, { place: changed(preview) })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: /On account/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /place order/i })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: /place order/i }))
    expect(await screen.findByTestId('checkout-problem')).toHaveAttribute('data-code', 'TOTAL_CHANGED')
    expect(screen.getByRole('radio', { name: /On account/ })).toBeChecked()
    await user.click(screen.getByRole('button', { name: /place order/i }))
    await waitFor(() => expect(placed).toHaveLength(2))
    expect(placed[1]).toMatchObject({ payment_method: 'on_account', expected_total: '1010.00' })
  })

  it('drops the choice when the new total is more than the credit left', async () => {
    checkout({ ...position(), problem: null }, { place: changed({ payment_method: null, credit: { ...position({ available: '1000.00' }), problem: 'limit' } }) })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: /On account/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /place order/i })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: /place order/i }))
    await waitFor(() => expect(screen.getByRole('radio', { name: /On account/ })).not.toBeChecked())
  })

  it('has every refusal in both languages', () => {
    const t = createTranslator(en, { locale: 'en', banglaDigits: false })
    const tBn = createTranslator(bn, { locale: 'bn', banglaDigits: false })
    for (const code of ['CREDIT_NOT_AVAILABLE', 'CREDIT_OVERDUE', 'CREDIT_LIMIT_EXCEEDED']) {
      const error = new ApiError(422, code, 'server text')
      expect(placementProblem(error, t)).toMatchObject({ code, field: 'payment_method' })
      expect(placementProblem(error, tBn).message).toMatch(/[ঀ-৿]/)
      expect(placementProblem(error, t).message).not.toBe('server text')
    }
    expect(t(paymentStateKey('unpaid', 'on_account'))).toBe('Pay later')
    expect(t(paymentStateKey('partially_refunded', 'on_account'))).toBe('Pay later')
    expect(t(paymentStateKey('refunded', 'on_account'))).toBe('Refunded')
    expect(paymentLine('On account', 'Pay later', { status: 'confirmed', payment_method: 'on_account' })).toBe('On account · Pay later')
    expect(paymentLine('On account', 'Pay later', { status: 'cancelled', payment_method: 'on_account' })).toBe('On account')
  })
})

describe('an order on account', () => {
  it.each([
    ['unpaid', '960.00', 'On account · Pay by Feb 5, 2027'],
    // A return took a part off it: the rest must still be paid by that day.
    ['partially_refunded', '760.00', 'On account · Pay by Feb 5, 2027'],
    ['refunded', '0.00', 'On account · Refunded'],
  ])('once delivered and %s it says what is still to be done', async (payment_status, amount, text) => {
    mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture()),
      'GET /store/account/me': ok(null),
      'GET /store/cart': ok(cartFixture()),
      'GET /store/wishlist': ok({ items: [] }),
      'GET /store/orders/WEB-000001': ok(orderFixture({ status: 'delivered', status_label: 'Delivered', payment_method: 'on_account', payment_method_label: 'On account', payment_status, on_account: { amount, credit_days: 30, due_date: '2027-02-05' } })),
    })
    renderRoutes(storefrontRoutes, '/order/WEB-000001?token=secret-token')
    expect(await screen.findByTestId('order-payment')).toHaveTextContent(text)
  })
})

describe('my credit on the account page', () => {
  const account = (credit: CustomerCredit | null) => {
    mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture()),
      'GET /store/account/me': ok(customerFixture()),
      'GET /store/account/orders': ok([]),
      'GET /store/account/credit': ok({ credit }),
      'GET /store/cart': ok(cartFixture()),
      'GET /store/wishlist': ok({ items: [] }),
    })
    renderRoutes(storefrontRoutes, '/account')
  }

  it('shows what is owed, by when, and what can still be bought', async () => {
    account(position({ held: '960.00', available: '3040.00' }))
    const card = await screen.findByTestId('account-credit')
    expect(within(card).getByRole('heading', { name: 'You owe the shop ৳1,000.00' })).toBeInTheDocument()
    expect(card).toHaveTextContent('Next payment by Feb 5, 2027.')
    expect(card).toHaveTextContent('৳960.00 more is in orders on the way.')
    expect(card).toHaveTextContent('You can still buy for ৳3,040.00 on account (limit ৳5,000.00).')
  })

  it('warns when something is overdue', async () => {
    account(position({ overdue: '400.00', pay_by: '2026-12-20' }))
    expect(await screen.findByTestId('account-credit-overdue')).toHaveTextContent('৳400.00 is overdue since Dec 20, 2026.')
    // Nothing can be bought on credit until it is paid.
    expect(screen.getByTestId('account-credit')).not.toHaveTextContent('You can still buy')
  })

  it('shows nothing to customers without credit', async () => {
    account(null)
    expect(await screen.findByTestId('recent-orders')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('account-credit')).not.toBeInTheDocument())
  })
})
