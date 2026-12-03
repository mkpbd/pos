import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { branchesWithStores, makeCurrentUser, STOCK_MANAGER_PERMISSIONS } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2b: the purchasing screens in Bangla, with no English UI words left. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const buyer = () => makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, 'purchases.inspect'] })

const supplier = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const supplierRow = { ...supplier, contact_person: null, phone: null, email: null, address: null, tax_number: null, payment_terms_days: 30, opening_balance: '0.00', notes: null, is_active: true, archived_at: null }
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const juice = { id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_batches: false }
const line = {
  id: 'pol-1', variant: juice, quantity: '10.000', received_quantity: '0.000', unit_cost: '100.0000', tax_rate: '15.0000',
  discount_percent: '5.0000', bonus_quantity: '1.000', line_subtotal: '950.00', line_tax: '142.50', line_total: '1092.50',
}
const order = {
  id: 'po-1', number: 'PO-000001', status: 'ordered', supplier, store, currency: 'BDT', subtotal: '950.00', tax_total: '142.50', total: '1092.50',
  notes: null, created_at: '2026-11-20T00:00:00Z', order_date: '2026-11-20', expected_date: '2026-11-25', ordered_at: '2026-11-20T00:00:00Z', lines: [line],
}
const receipt = {
  id: 'gr-1', number: 'GRN-000001', purchase_order_id: 'po-1', supplier, store, currency: 'BDT', subtotal: '950.00', tax_total: '142.50', total: '1092.50',
  notes: null, created_at: '2026-11-21T00:00:00Z', supplier_invoice_number: 'LM-1', invoice_date: '2026-11-21', due_date: '2026-12-21', status: 'awaiting_inspection',
  bill_discount_total: '0.00', lines: [{ ...line, id: 'grl-1', received_quantity: undefined, returned_quantity: '0.000', rejected_quantity: '0.000', rejection_reason: null, rejection_note: null }],
}

afterEach(() => resetAdminLocale())

const LISTS: [string, string, Record<string, ReturnType<typeof ok>>][] = [
  ['/purchasing/orders', 'PO-000001', { 'GET /purchasing/orders': paged([order]) }],
  ['/purchasing/receipts', 'GRN-000001', { 'GET /purchasing/receipts': paged([receipt]) }],
  ['/purchasing/returns', 'PR-000001', { 'GET /purchasing/returns': paged([{ id: 'pr-1', number: 'PR-000001', supplier, reason: 'ভাঙা', goods_receipt_id: 'gr-1', total: '95.00', currency: 'BDT' }]) }],
  ['/purchasing/payments', 'SP-000001', {
    'GET /purchasing/payments': paged([
      { id: 'sp-1', number: 'SP-000001', supplier, paid_on: '2026-11-22', method: 'cash', reference: null, amount: '500.00', currency: 'BDT', voided_at: null },
      { id: 'sp-2', number: 'SP-000002', supplier, paid_on: '2026-11-22', method: 'other', reference: null, amount: '20.00', currency: 'BDT', voided_at: '2026-11-23T00:00:00Z', voided_by: { id: 'u-1', name: 'Rina' }, void_reason: 'ভুল' },
    ]),
  }],
  ['/purchasing/supplier-refunds', 'SR-000001', { 'GET /purchasing/supplier-refunds': paged([{ id: 'sr-1', number: 'SR-000001', supplier, received_on: '2026-11-22', method: 'bank_transfer', reference: null, amount: '50.00', currency: 'BDT', voided_at: null }]) }],
  ['/purchasing/bills', 'GRN-000001', {
    'GET /purchasing/supplier-bills': paged([{ type: 'goods_receipt', id: 'gr-1', number: 'GRN-000001', supplier, date: '2026-11-21', due_date: '2026-11-28', days_overdue: 3, amount: '1092.50', paid: '0.00', open: '1092.50', status: 'open' }]),
  }],
  ['/purchasing/expected-deliveries', 'PO-000001', {
    'GET /purchasing/expected-deliveries': paged([{ purchase_order_id: 'po-1', number: 'PO-000001', supplier, branch: { id: 'b-1', name: 'Main Branch' }, expected_date: '2026-11-25', days_late: 3, open_lines_count: 1, open_quantity: '10.000', open_value: '1092.50', last_follow_up: null, reminder_count: 0 }]),
  }],
]

describe('Purchasing in Bangla (BN2b)', () => {
  it.each(LISTS)('%s has no English UI words', async (path, number, replies) => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(buyer()), 'GET /suppliers': paged([supplierRow]), ...replies })
    renderRoutes(routes, path)

    expect(await screen.findByRole('heading', { name: 'কেনাকাটা' })).toBeInTheDocument()
    expect(await screen.findAllByText(number)).not.toHaveLength(0)
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows a purchase order and its statuses and actions in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(buyer()), 'GET /purchasing/orders/po-1': ok(order) })
    renderRoutes(routes, '/purchasing/orders/po-1')

    expect(await screen.findByRole('heading', { name: 'PO-000001' })).toBeInTheDocument()
    expect(screen.getByText('অর্ডার দেওয়া হয়েছে')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'মাল গ্রহণ করুন' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'ফ্রি পরিমাণ' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('opens a new purchase order and checks it in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(buyer()), 'GET /suppliers': paged([supplierRow]), 'GET /branches': paged(branchesWithStores()) })
    renderRoutes(routes, '/purchasing/orders/new')

    expect(await screen.findByRole('heading', { name: 'নতুন ক্রয় অর্ডার' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'খসড়া সেভ করুন' }))
    expect(await screen.findByText(bn['purchasing.validation.chooseSupplier'])).toBeInTheDocument()
    expect(screen.getByText(bn['purchasing.validation.chooseStore'])).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('inspects a receipt in Bangla and shows a refusal from the server in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(buyer()),
      'GET /purchasing/receipts/gr-1': ok(receipt),
      'POST /purchasing/receipts/gr-1/inspect': fail(409, 'INVALID_STATUS_CHANGE', 'Goods receipt GRN-000001 is posted.'),
    })
    renderRoutes(routes, '/purchasing/receipts/gr-1')

    expect(await screen.findByRole('heading', { name: 'GRN-000001' })).toBeInTheDocument()
    expect(screen.getByText(bn['purchasing.receipt.awaitingNote'])).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'মান যাচাই করুন' }))
    const dialog = await screen.findByRole('dialog', { name: 'GRN-000001 মান যাচাই' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    const rejected = within(dialog).getByLabelText('লাইন 1-এর বাতিল পরিমাণ')
    await user.type(rejected, '11')
    await user.click(within(dialog).getByRole('button', { name: 'গ্রহণ করে পোস্ট করুন' }))
    expect(await within(dialog).findByText(bn['purchasing.quality.atMost'])).toBeInTheDocument()

    await user.clear(rejected)
    await user.type(rejected, '2')
    expect(within(dialog).getByLabelText('লাইন 1-এর গ্রহণ করা পরিমাণ')).toHaveTextContent('গ্রহণ করা: 8 pcs')
    await user.click(within(dialog).getByRole('combobox', { name: 'লাইন 1-এর বাতিলের কারণ' }))
    await user.click(await screen.findByRole('option', { name: 'নষ্ট' }))
    await user.click(within(dialog).getByRole('button', { name: 'গ্রহণ করে পোস্ট করুন' }))
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent(bn['errors.INVALID_STATUS_CHANGE']))
  })
})
