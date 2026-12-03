import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: toastError, message: vi.fn() }) }
})

/** BN2b: landed cost vouchers (list, posted voucher, draft form) in Bangla. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const buyer = () => makeCurrentUser({ permissions: ['branches.view', 'suppliers.view', 'purchases.view', 'purchases.manage', 'purchases.landed_cost'] })

const mills = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const swift = { id: 'sup-3', code: 'SUP-000003', name: 'Swift Freight' }
const supplierRows = [mills, swift].map((s) => ({ ...s, contact_person: null, phone: null, email: null, address: null, tax_number: null, payment_terms_days: 0, opening_balance: '0.00', notes: null, is_active: true, archived_at: null }))
const floor = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const allocation = {
  goods_receipt_id: 'gr-2', goods_receipt_number: 'GRN-000002', goods_receipt_line_id: 'grl-1', store: floor, batch: { id: 'bt-1', batch_number: 'B-7' },
  variant: { id: 'v-2', product_name: 'Miniket Rice', variant_name: null, sku: 'RICE-KG', unit_code: 'kg' },
  received_quantity: '100.000', returned_quantity: '0.000', on_hand_quantity: '75.000', consumed_quantity: '25.000', line_value: '6100.00',
  amount: '120.00', on_hand_amount: '90.00', consumed_amount: '30.00', landed_unit_cost: '65.3963', previous_voucher_cost: '0.00', new_landed_unit_cost: '66.5963',
  average_cost_before: '64.1000', average_cost_after: '65.3000', stock_movement_id: null,
}
const voucher = (overrides: Record<string, unknown> = {}) => ({
  id: 'lcv-1', number: 'LCV-000001', status: 'posted', branch: { id: 'b-1', name: 'Main Branch' }, voucher_date: '2026-11-05', charge_supplier: swift,
  reference: 'SF-77', notes: null, currency: 'BDT', charges_total: '120.00', tax_total: '18.00', total: '138.00', receipt_numbers: ['GRN-000002'], receipt_count: 1,
  charges: [{ id: 'lcc-1', type: 'freight', description: null, amount: '120.00', tax_amount: '18.00', allocation: 'value' }],
  receipts: [{ id: 'gr-2', number: 'GRN-000002', supplier: mills, store: floor, supplier_invoice_number: null, invoice_date: '2026-11-01', subtotal: '7828.00', charges_total: '0.00', landed_total: '7828.00' }],
  allocation_source: 'posted', allocations: [allocation], on_hand_total: '90.00', consumed_total: '30.00', expense: { id: 'ex-4', number: 'EXP-000004' },
  posted_at: '2026-11-05T09:00:00Z', posted_by: { id: 'u-1', name: 'Rahim Uddin' }, created_at: '2026-11-05T08:00:00Z',
  ...overrides,
})

beforeEach(() => {
  toastError.mockReset()
  useSessionStore.setState({ activeBranchId: 'b-1' })
})
afterEach(() => resetAdminLocale())

describe('Landed cost in Bangla (BN2b)', () => {
  it('lists vouchers and shows a posted voucher in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(buyer()),
      'GET /purchasing/landed-cost-vouchers': paged([voucher(), voucher({ id: 'lcv-2', number: 'LCV-000002', status: 'draft' })]),
      'GET /purchasing/landed-cost-vouchers/lcv-1': ok(voucher()),
    })
    const { router } = renderRoutes(routes, '/purchasing/landed-costs')

    expect(await screen.findByText('LCV-000002')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'খসড়া' })).toBeInTheDocument()
    expect(screen.getAllByText('পোস্ট করা').length).toBeGreaterThan(0)
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await router.navigate('/purchasing/landed-costs/lcv-1')
    expect(await screen.findByRole('heading', { name: 'LCV-000001' })).toBeInTheDocument()
    expect(screen.getByText('পরিবহন ভাড়া')).toBeInTheDocument()
    expect(screen.getByText('মূল্য অনুযায়ী')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'পোস্ট করা ভাগ' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('edits a draft voucher in Bangla and shows a refused save in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const draft = voucher({ id: 'lcv-2', number: 'LCV-000002', status: 'draft', posted_at: null, posted_by: null, expense: null, allocation_source: 'preview' })
    mockApi({
      'GET /auth/me': ok(buyer()),
      'GET /suppliers': paged(supplierRows),
      'GET /purchasing/receipts': paged([]),
      'GET /purchasing/landed-cost-vouchers/lcv-2': ok(draft),
      'POST /purchasing/landed-cost-vouchers/preview': ok({ currency: 'BDT', charges_total: '120.00', tax_total: '18.00', total: '138.00', on_hand_total: '90.00', consumed_total: '30.00', allocations: [allocation] }),
      'PUT /purchasing/landed-cost-vouchers/lcv-2': fail(409, 'LANDED_COST_VOUCHER_LOCKED', 'Landed cost voucher LCV-000002 is posted and can no longer be changed.'),
    })
    renderRoutes(routes, '/purchasing/landed-costs/lcv-2')

    expect(await screen.findByRole('heading', { name: 'LCV-000002 সম্পাদনা' })).toBeInTheDocument()
    expect(await screen.findByTestId('voucher-payable')).toHaveTextContent('৳138.00')
    expect(await screen.findByRole('table', { name: 'ভাগের প্রাকদর্শন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'খসড়া সেভ করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.LANDED_COST_VOUCHER_LOCKED']))
  })
})
