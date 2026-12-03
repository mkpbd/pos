import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { returnRow, returnsManager, webReturn } from '@/features/web-returns/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2a: the web returns list, a return and its refund step in Bangla, with no English UI words left. */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), message: vi.fn() }) }
})

beforeEach(async () => {
  toastError.mockReset()
  await setAdminLocale('bn')
})
afterEach(() => resetAdminLocale())

describe('Web returns in Bangla (BN2a)', () => {
  it('lists returns in Bangla', async () => {
    mockApi({
      'GET /auth/me': ok(returnsManager()),
      'GET /web-order-returns': ok([returnRow()], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 }, status_counts: { requested: 1, approved: 0, received: 0, refunded: 0, rejected: 0, cancelled: 0 } }),
    })
    renderRoutes(routes, '/web-returns')

    expect(await screen.findByRole('heading', { name: 'অনলাইন ফেরত' })).toBeInTheDocument()
    await screen.findByRole('link', { name: 'RTN-WEB-000001' })
    const row = screen.getAllByRole('row')[1]!
    // The server's English labels give way to the dictionary's in Bangla.
    expect(row).toHaveTextContent('অনুরোধ এসেছে')
    expect(row).toHaveTextContent('ক্ষতিগ্রস্ত')
    expect(row).toHaveTextContent('৳200.00')
    expect(within(screen.getByRole('tablist', { name: 'ফেরতের অবস্থা' })).getAllByRole('tab')[0]).toHaveTextContent('সব1')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows a received return, its refund dialog and a refused refund in Bangla', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(returnsManager()),
      'GET /web-order-returns/rt-1': ok(webReturn({ status: 'received', status_label: 'Received', received_at: '2026-11-02T04:00:00Z', lines: webReturn().lines.map((l) => ({ ...l, restock: true, restocked_quantity: l.quantity })) })),
      'POST /web-order-returns/rt-1/refund': fail(422, 'REFUND_EXCEEDS_PAID', 'WEB-000001 was paid 100.00; refunds cannot exceed it.'),
    })
    renderRoutes(routes, '/web-returns/rt-1')

    expect(await screen.findByRole('heading', { name: 'RTN-WEB-000001' })).toBeInTheDocument()
    const main = screen.getByRole('main')
    expect(within(main).getAllByText('পণ্য পাওয়া গেছে').length).toBeGreaterThan(0)
    expect(screen.getByTestId('refund-amount')).toHaveTextContent('৳200.00')
    expect(screen.getAllByTestId('line-stock')[0]).toHaveTextContent('স্টকে ফিরেছে 2')
    expect(englishLeftovers(screenText(main))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'টাকা ফেরত লিখুন' }))
    const dialog = await screen.findByRole('dialog', { name: 'RTN-WEB-000001-এর টাকা ফেরত লিখুন' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('combobox', { name: 'যেভাবে ফেরত দেওয়া হয়েছে' }))
    await user.click(await screen.findByRole('option', { name: 'ক্যাশ' }))
    await user.click(within(dialog).getByRole('button', { name: 'টাকা ফেরত লিখুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.REFUND_EXCEEDS_PAID']))
  })
})
