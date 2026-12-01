import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adminRequestHeaders } from '@/app/request-headers'
import { routes } from '@/app/routes'
import type { CurrentUser } from '@/features/auth/types'
import { useCartStore } from '@/features/pos/cart-store'
import { useTillLockStore } from '@/features/pos/till-lock'
import { setContextHeaderProvider } from '@/lib/api/client'
import { useSessionStore } from '@/stores/session-store'
import { branchesWithStores, loyaltyOff, makeCurrentUser, openSessionReport, posCashier } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { resetAdminLocale, setAdminLocale } from './runtime'

/**
 * BN1 end to end on mocked APIs: the sign-in switch, the user's own language, switching in place
 * (no reload, nothing typed is lost), the nav fully in Bangla, and the till's checkout in Bangla.
 */

const BENGALI = /[ঀ-৿]/
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 48, total: items.length, last_page: 1 } })
const withLocale = (me: CurrentUser, locale: string): CurrentUser => ({ ...me, user: { ...me.user, locale } })

const juice = {
  variant_id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false,
  price: '25.00', tax_rate: '0.0000', max_discount_percent: null, track_stock: true, track_batches: false, track_serials: false,
  category_id: null, image_url: null, on_hand: '12.000', sellable: true,
}

const priced = {
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' },
  customer: null, currency: 'BDT', tax_mode: 'exclusive',
  lines: [{
    position: 0, variant_id: 'v-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false,
    track_stock: true, track_serials: false, max_discount_percent: null, quantity: '1', unit_price: '25.00', tax_rate: '0.0000', discount: null,
    available: '12.000', line_subtotal: '25.00', discount_amount: '0.00', invoice_discount_share: '0.00', net_amount: '25.00', tax_amount: '0.00', line_total: '25.00',
  }],
  invoice_discount: null,
  subtotal: '25.00', item_discount_total: '0.00', invoice_discount_total: '0.00', discount_total: '0.00', net_total: '25.00', tax_total: '0.00', total: '25.00',
}

const sale = {
  id: 'sa-1', number: 'INV-MAIN-000001', status: 'completed', sold_at: '2026-12-01T06:00:00Z',
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, branch: { id: 'b-1', name: 'Main Branch' }, customer: null, cashier: { id: 'u-4', name: 'Pos Cashier' },
  tax_mode: 'exclusive', currency: 'BDT', subtotal: '25.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', total: '25.00',
  paid_total: '25.00', change_total: '75.00', due_total: '0.00', cancelled_at: null, cancelled_by: null, cancellation_reason: null,
  notes: null, invoice_discount: null, cost_total: null,
  lines: [{ id: 'sl-1', variant_id: 'v-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', quantity: '1.000', unit_price: '25.00', discount: null,
    line_subtotal: '25.00', discount_amount: '0.00', invoice_discount_share: '0.00', net_amount: '25.00', tax_rate: '0.0000', tax_amount: '0.00', line_total: '25.00', unit_cost: null, batches: [], serials: [],
    returned_serials: [], returned_quantity: '0.000', pending_return_quantity: '0.000' }],
  returns: [],
  payments: [{ id: 'pay-1', kind: 'payment', method: 'cash', method_label: 'Cash', amount: '25.00', tendered: '100.00', reference: null, created_at: '2026-12-01T06:00:00Z', created_by: 'Pos Cashier' }],
  receipt: { organization_name: 'Corner Shop', header: null, footer: null, branch: { id: 'b-1', code: 'MAIN', name: 'Main Branch', address: null, phone: null, email: null }, timezone: 'Asia/Dhaka' },
}

function tillApi(me: CurrentUser, overrides: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /auth/me': ok(me),
    'GET /branches': paged(branchesWithStores()),
    'GET /categories': ok([]),
    'GET /customers': paged([]),
    'GET /register-sessions/current': ok(openSessionReport()),
    'GET /loyalty/settings': ok(loyaltyOff()),
    'GET /pos/catalog': paged([juice]),
    'POST /pos/price': ok(priced),
    'POST /pos/checkout': { status: 201, body: { success: true, data: sale, meta: { request_id: 't' } } },
    ...overrides,
  })
}

beforeEach(() => {
  localStorage.clear()
  document.cookie = 'XSRF-TOKEN=t'
  useSessionStore.setState({ activeBranchId: null })
  useCartStore.setState({ carts: {} })
  useTillLockStore.setState({ lockedUserId: null })
  setContextHeaderProvider(adminRequestHeaders)
})

afterEach(() => {
  resetAdminLocale()
  setContextHeaderProvider(() => ({}))
})

describe('admin in Bangla (BN1)', () => {
  it('switches the sign-in page to Bangla and sends X-Locale with the sign-in', async () => {
    const user = userEvent.setup()
    const locales: (string | null)[] = []
    mockApi({
      'GET /auth/me': fail(401, 'UNAUTHENTICATED'),
      'GET /auth/options': ok({ registration_enabled: false }),
      'GET /pos/terminal': fail(404, 'TERMINAL_NOT_FOUND'),
      'POST /auth/login': (init) => {
        locales.push(new Headers(init.headers).get('X-Locale'))
        return fail(422, 'INVALID_CREDENTIALS', 'These credentials do not match our records.')
      },
    })
    renderRoutes(routes, '/login')

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'বাংলা' }))

    expect(await screen.findByRole('heading', { name: 'সাইন ইন' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('bn')
    await user.type(screen.getByLabelText('ই-মেইল'), 'karim@corner.test')
    await user.type(screen.getByLabelText('পাসওয়ার্ড'), 'secret123')
    await user.click(screen.getByRole('button', { name: 'সাইন ইন' }))

    // The refusal comes back as its code: shown from the Bangla dictionary.
    expect(await screen.findByRole('alert')).toHaveTextContent('ই-মেইল বা পাসওয়ার্ড ভুল।')
    expect(locales).toEqual(['bn'])
    // Client-side validation messages are dictionary keys shown in the current language.
    await user.clear(screen.getByLabelText('ই-মেইল'))
    await user.click(screen.getByRole('button', { name: 'সাইন ইন' }))
    expect(await screen.findByText('সঠিক ই-মেইল ঠিকানা দিন।')).toBeInTheDocument()
  })

  it('shows a signed-in user’s Bangla: every navigation entry reads in Bangla', async () => {
    const admin = makeCurrentUser({ user: { ...makeCurrentUser().user, is_platform_admin: true, locale: 'bn' } })
    mockApi({ 'GET /auth/me': ok(admin), 'GET /branches': paged([]) })
    renderRoutes(routes, '/profile')

    expect(await screen.findByRole('heading', { name: 'প্রোফাইল ও নিরাপত্তা' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'প্রধান মেনু' })
    const labels = within(nav).getAllByRole('link').map((link) => link.textContent ?? '')
    expect(labels.length).toBeGreaterThan(30)
    expect(labels.filter((label) => !BENGALI.test(label) && label !== 'SMS')).toEqual([])
    // User-entered names are never translated.
    expect(screen.getByText(/Rahim Uddin/)).toBeInTheDocument()
  })

  it('switches from the user menu in place: no reload, typed input kept, saved on the user', async () => {
    const user = userEvent.setup()
    const saved: unknown[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /branches': paged([]),
      'PATCH /profile/locale': (init) => {
        saved.push(JSON.parse(String(init.body)))
        return ok({ locale: 'bn' })
      },
    })
    renderRoutes(routes, '/profile')

    const current = await screen.findByLabelText('Current password')
    await user.type(current, 'half-typed')
    await user.click(screen.getByRole('button', { name: 'Account menu' }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'বাংলা' }))

    expect(await screen.findByLabelText('বর্তমান পাসওয়ার্ড')).toBe(current)
    expect(current).toHaveValue('half-typed')
    expect(screen.getByRole('heading', { name: 'প্রোফাইল ও নিরাপত্তা' })).toBeInTheDocument()
    await waitFor(() => expect(saved).toEqual([{ locale: 'bn' }]))
  })

  it('rings up a sale at the till in Bangla, keeping the cart through the switch', async () => {
    const user = userEvent.setup()
    tillApi(posCashier())
    renderRoutes(routes, '/pos')

    await user.click(await screen.findByRole('button', { name: /Mango Juice/ }))
    await waitFor(() => expect(screen.getByTestId('cart-total')).toHaveTextContent('BDT 25.00'))

    await act(() => setAdminLocale('bn'))
    const cart = screen.getByRole('complementary', { name: 'চলতি বিক্রি' })
    // The unsaved cart is still there; product names stay as entered.
    expect(within(cart).getByRole('list', { name: 'কার্ট' })).toHaveTextContent('Mango Juice')
    expect(within(cart).getByTestId('cart-total')).toHaveTextContent('৳25.00')
    expect(within(cart).getByText('সাবটোটাল')).toBeInTheDocument()

    await user.click(within(cart).getByRole('button', { name: /টাকা নিন ৳25.00/ }))
    const dialog = await screen.findByRole('dialog', { name: 'পেমেন্ট' })
    const amount = within(dialog).getByRole('textbox', { name: 'পেমেন্ট 1-এর টাকা' })
    await user.clear(amount)
    await user.type(amount, '100')
    expect(within(dialog).getByTestId('change-due')).toHaveTextContent('৳75.00')
    expect(within(dialog).getByText('ফেরত')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'বিক্রি সম্পন্ন করুন' }))

    const done = await screen.findByRole('dialog', { name: 'বিক্রি INV-MAIN-000001 সম্পন্ন' })
    expect(done).toHaveTextContent('ফেরত দিন: ৳75.00')
    expect(within(done).getByRole('button', { name: 'নতুন বিক্রি' })).toBeInTheDocument()
  })

  it('shows a till refusal’s error code in Bangla', async () => {
    const user = userEvent.setup()
    tillApi(withLocale(posCashier(), 'bn'), {
      'POST /pos/price': fail(422, 'INSUFFICIENT_STOCK', 'Not enough stock of Mango Juice (JUICE-1L) in Shop floor.', { sku: 'JUICE-1L', available: '0.000', requested: '1.000' }),
    })
    renderRoutes(routes, '/pos')

    await user.click(await screen.findByRole('button', { name: /Mango Juice/ }))
    const cart = screen.getByRole('complementary', { name: 'চলতি বিক্রি' })
    expect(await within(cart).findByRole('alert')).toHaveTextContent('JUICE-1L পণ্যের স্টক কম: আছে 0.000, লাগবে 1.000।')
    expect(within(cart).getByRole('button', { name: /হোল্ড/ })).toBeInTheDocument()
  })
})
