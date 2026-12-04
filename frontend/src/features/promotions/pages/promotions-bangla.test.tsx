import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { coupon, promotion, promotionManager, promotionRow, welcomePromotion } from '@/features/promotions/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: the promotions list, the editor and the coupon codes in Bangla. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

afterEach(() => resetAdminLocale())

describe('Promotions in Bangla (BN3a)', () => {
  it('lists promotions in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(promotionManager()), 'GET /promotions': paged([promotionRow(), promotionRow({ id: 'pr-2', name: 'Welcome 50', type: 'fixed', value: '50.00', scope: 'order', trigger: 'coupon', coupon_count: 4, show_countdown: false, state: 'scheduled' })]) })
    renderRoutes(routes, '/promotions')

    expect(await screen.findByRole('heading', { name: 'অফার' })).toBeInTheDocument()
    const row = (await screen.findByRole('link', { name: 'Juice week' })).closest('tr') as HTMLElement
    expect(row).toHaveTextContent('10% ছাড়')
    expect(row).toHaveTextContent('বাছাই করা ব্র্যান্ড')
    expect(row).toHaveTextContent('ফ্ল্যাশ সেল')
    expect(row).toHaveTextContent('3টি অর্ডার')
    expect(within(row).getByText('চালু')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Welcome 50' }).closest('tr')).toHaveTextContent('৳50.00 ছাড়')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows the editor in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(promotionManager()), 'GET /promotions/pr-1': ok(promotion()), 'GET /promotions/pr-1/redemptions': paged([]) })
    renderRoutes(routes, '/promotions/pr-1')

    expect(await screen.findByLabelText('নাম')).toHaveValue('Juice week')
    expect(screen.getByRole('switch', { name: 'ফ্ল্যাশ সেল কাউন্টডাউন' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'অফার সেভ করুন' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'ব্যবহার (3)' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows the coupon codes in Bangla and a refused code from the server in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(promotionManager()),
      'GET /promotions/pr-2': ok(welcomePromotion()),
      'GET /promotions/pr-2/redemptions': paged([]),
      'GET /promotions/pr-2/coupons': paged([coupon()]),
      'POST /promotions/pr-2/coupons': fail(422, 'NOT_A_COUPON_PROMOTION', 'Codes can only be added to coupon promotions.'),
    })
    renderRoutes(routes, '/promotions/pr-2?tab=coupons')

    const table = await screen.findByRole('table', { name: 'কুপন কোড' })
    expect(within(table).getByText('WELCOME50')).toBeInTheDocument()
    expect(within(table).getByText('সীমা নেই')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.type(screen.getByLabelText('নতুন কোড'), 'EID25')
    await user.click(screen.getByRole('button', { name: 'কোড যোগ করুন' }))
    expect(await screen.findByText(bn['errors.NOT_A_COUPON_PROMOTION'])).toBeInTheDocument()
  })
})
