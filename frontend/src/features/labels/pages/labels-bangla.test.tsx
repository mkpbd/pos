import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2b: the label printing screen and its category dialog in Bangla (the printed labels keep their language). */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), info: vi.fn() }) }
})

const juice = {
  variant_id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', barcode: '4006381333931', barcode_format: 'ean13',
  price: '120.00', currency: 'BDT', unit: 'pcs', quantity: '3.000', batch_number: 'MJ-2611', expires_on: '2027-01-31',
}
const rice = { variant_id: 'v-2', product_name: 'Miniket Rice', variant_name: '5 kg', sku: 'RICE-5', barcode: null, barcode_format: null, price: '450.00', currency: 'BDT', unit: 'kg', quantity: '1.000' }

beforeEach(() => {
  toastError.mockReset()
  window.localStorage.clear()
})
afterEach(() => resetAdminLocale())

describe('Labels in Bangla (BN2b)', () => {
  it('shows the items, settings and preview in Bangla, and a refused category in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'products.view'] })),
      'GET /categories': ok([{ id: 'c-1', parent_id: null, name: 'Rice', description: null, sort_order: 0, is_active: true }]),
      'GET /products/labels': (_init, url) =>
        url.searchParams.has('category_id')
          ? fail(422, 'LABELS_TOO_MANY', 'At most 2000 products can be labelled at once.', { max: 2000 })
          : ok({ labels: [juice, rice], shop: { name: 'Corner Shop', currency: 'BDT' } }),
    })
    renderRoutes(routes, '/products/labels?variant_ids=v-1,v-2')

    expect(await screen.findByRole('heading', { name: 'লেবেল প্রিন্ট' })).toBeInTheDocument()
    const list = await screen.findByRole('list', { name: 'লেবেলের আইটেম' })
    expect(within(list).getByText('বারকোড নেই: SKU ছাপা হবে')).toBeInTheDocument()
    expect(within(list).getByText(/ব্যাচ MJ-2611 · মেয়াদ 2027-01-31/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '4টি লেবেল প্রিন্ট করুন' })).toBeEnabled()
    expect(screen.getByText('4টি লেবেল, 1 পাতায়')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'প্রিভিউ পাতা 1' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'ক্যাটাগরি থেকে' }))
    const dialog = await screen.findByRole('dialog', { name: 'ক্যাটাগরি থেকে যোগ' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'Rice' }))
    await user.click(within(dialog).getByRole('button', { name: 'পণ্য যোগ করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('একবারে সর্বোচ্চ 2000টি পণ্যের লেবেল করা যায়।'))
  })
})
