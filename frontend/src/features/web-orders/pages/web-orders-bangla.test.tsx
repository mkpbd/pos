import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { WebOrder } from '@/features/web-orders/api'
import { districts, divisions, orderClerk } from '@/features/web-orders/order-entry-test-data'
import { couriers, orderManager, orderRow, shipment, webOrder } from '@/features/web-orders/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2a: the web orders board, an order, its cancel dialog and the order entry form in Bangla, with no English UI words left. */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), message: vi.fn() }) }
})

const paged = (items: unknown[]) =>
  ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 }, status_counts: { pending_payment: 1, confirmed: 1, processing: 0, shipped: 0, delivered: 0, cancelled: 0, cod_unremitted: 0 } })

beforeEach(async () => {
  toastError.mockReset()
  await setAdminLocale('bn')
})
afterEach(() => resetAdminLocale())

describe('Web orders in Bangla (BN2a)', () => {
  it('shows the board in Bangla and a refused bulk step in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': ok(couriers()),
      'GET /geography/districts': ok(districts),
      'GET /web-orders': paged([orderRow(), orderRow({ id: 'wo-2', number: 'WEB-000002', status: 'confirmed', payment_status: 'unpaid', payment_method: 'cod', item_count: 1, courier_name: 'Pathao' })]),
      'POST /web-orders/bulk/process': fail(409, 'PAYMENT_CLAIM_PENDING', 'The customer sent a transaction ID for WEB-000001; confirm or reject it instead.'),
    })
    renderRoutes(routes, '/web-orders')

    expect(await screen.findByRole('heading', { name: 'অনলাইন অর্ডার' })).toBeInTheDocument()
    await screen.findByRole('link', { name: 'WEB-000001' })
    const tabs = screen.getByRole('tablist', { name: 'অর্ডারের অবস্থা' })
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['সব2', 'পেমেন্ট বাকি1', 'কনফার্মড1', 'প্রসেসিং চলছে0', 'পাঠানো হয়েছে0', 'ডেলিভারি হয়েছে0', 'বাতিল0', 'COD আদায় বাকি0'])
    const row = screen.getAllByRole('row')[1]!
    expect(row).toHaveTextContent('পেমেন্টের অপেক্ষায়')
    expect(row).toHaveTextContent('ব্যাংক ট্রান্সফার')
    expect(row).toHaveTextContent('2টি পণ্য')
    expect(row).toHaveTextContent('৳1,560.00')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('checkbox', { name: 'WEB-000002 বাছাই করুন' }))
    const toolbar = screen.getByRole('toolbar', { name: 'বাছাই করা অর্ডার' })
    expect(englishLeftovers(screenText(toolbar))).toEqual([])
    // WO2: the steps sit in one "কাজ" menu, in Bangla too.
    await user.click(within(toolbar).getByRole('button', { name: 'কাজ' }))
    expect(englishLeftovers(screenText(screen.getByRole('menu')))).toEqual([])
    await user.click(screen.getByRole('menuitem', { name: 'প্রসেসিং শুরু (1)' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.PAYMENT_CLAIM_PENDING']))
  })

  it('shows an order and its cancel dialog in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': ok(couriers()),
      'GET /web-orders/wo-1': ok(webOrder({
        status: 'shipped',
        status_label: 'Shipped',
        payment_method: 'cod',
        payment_method_label: 'Cash on delivery',
        expires_at: null,
        shipment: shipment(),
        history: [{ status: 'shipped', label: 'Shipped', at: '2026-10-31T08:00:00Z', actor: { id: 'u-1', name: 'Rahim Uddin' }, note: null }],
        allowed_actions: ['deliver', 'cancel', 'add_shipment_event'] as WebOrder['allowed_actions'],
      })),
    })
    renderRoutes(routes, '/web-orders/wo-1')

    expect(await screen.findByRole('heading', { name: 'WEB-000001' })).toBeInTheDocument()
    const main = screen.getByRole('main')
    expect(within(main).getAllByText('পাঠানো হয়েছে').length).toBeGreaterThan(0)
    expect(within(main).getByText('ক্যাশ অন ডেলিভারি')).toBeInTheDocument()
    expect(screen.getByTestId('order-total')).toHaveTextContent('৳1,560.00')
    expect(screen.getByRole('list', { name: 'ট্র্যাকিং আপডেট' })).toHaveTextContent('কুরিয়ারকে দেওয়া হয়েছে')
    expect(englishLeftovers(screenText(main))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'অর্ডার বাতিল করুন' }))
    const dialog = await screen.findByRole('dialog', { name: 'WEB-000001 বাতিল করবেন?' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
  })

  it('shows the order entry form in Bangla', async () => {
    mockApi({
      'GET /auth/me': ok(orderClerk()),
      'GET /geography/divisions': ok(divisions),
      'GET /geography/districts': ok(districts),
    })
    renderRoutes(routes, '/web-orders/new')

    expect(await screen.findByRole('heading', { name: 'নতুন অর্ডার' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'বিভাগ' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'অর্ডার দিন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})
