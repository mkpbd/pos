import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Account, AccountMappings } from '@/features/accounting/api'
import { useCartStore } from '@/features/pos/cart-store'
import { useTillLockStore } from '@/features/pos/till-lock'
import type { SessionReport } from '@/features/registers/api'
import { SessionReportView } from '@/features/registers/components/session-report'
import { paymentRowLabel } from '@/features/sales/payment-label'
import { receiptText } from '@/features/sales/receipt-text'
import { branchesWithStores, loyaltyOff, makeCurrentUser, openSessionReport, posCashier } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes, renderWithQuery } from '@/test/utils'

/**
 * WAL1: the cashier names the mobile wallet (bKash, Nagad…) of a mobile banking payment; it shows
 * on the receipt and register report, and each wallet can be mapped to its own money account.
 */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 48, total: items.length, last_page: 1 } })
const created = (data: unknown) => ({ status: 201, body: { success: true, data, meta: {} } })

const juice = {
  variant_id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false,
  price: '25.00', tax_rate: '0.0000', max_discount_percent: null, track_stock: true, track_batches: false, track_serials: false,
  category_id: null, image_url: null, on_hand: '12.000', sellable: true, open_price: false,
}

function priced() {
  return {
    store: { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' },
    customer: null, currency: 'BDT', tax_mode: 'exclusive',
    lines: [{
      position: 0, variant_id: 'v-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_stock: true, track_serials: false,
      max_discount_percent: null, quantity: '2', unit_price: '25.00', tax_rate: '0.0000', discount: null, available: '12.000',
      line_subtotal: '50.00', discount_amount: '0.00', invoice_discount_share: '0.00', net_amount: '50.00',
      tax_amount: '0.00', line_total: '50.00', list_price: '25.00', price_source: 'catalog', price_approved_by: null, open_price: false, promotion: null,
    }],
    invoice_discount: null, subtotal: '50.00', item_discount_total: '0.00', invoice_discount_total: '0.00', discount_total: '0.00',
    net_total: '50.00', tax_total: '0.00', total: '50.00', promotions: [], coupon: null, savings_total: '0.00', discount_approved_by: null,
  }
}

const sale = (payments: unknown[]) => ({
  id: 'sa-1', number: 'INV-MAIN-000007', status: 'completed', sold_at: '2026-12-08T06:00:00Z',
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, branch: { id: 'b-1', name: 'Main Branch' }, customer: null, cashier: { id: 'u-4', name: 'Pos Cashier' },
  tax_mode: 'exclusive', currency: 'BDT', subtotal: '50.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', total: '50.00',
  paid_total: '50.00', change_total: '0.00', due_total: '0.00', cancelled_at: null, cancelled_by: null, cancellation_reason: null,
  notes: null, invoice_discount: null, cost_total: null, lines: [], returns: [], payments,
  receipt: { organization_name: 'Corner Shop', header: null, footer: null, branch: null, timezone: 'Asia/Dhaka' },
  promotions: [], coupon_code: null, savings_total: '0.00', discount_approved_by: null,
})

describe('WAL1 mobile wallets', () => {
  beforeEach(() => {
    localStorage.clear()
    document.cookie = 'XSRF-TOKEN=t'
    useCartStore.setState({ carts: {} })
    useTillLockStore.setState({ lockedUserId: null })
  })

  it('asks the till for the wallet of a mobile banking payment and sends it with the TrxID', async () => {
    const user = userEvent.setup()
    let posted: { payments: unknown[] } | undefined
    mockApi({
      'GET /auth/me': ok(posCashier()),
      'GET /pos/terminal': fail(404, 'TERMINAL_NOT_FOUND'),
      'GET /branches': paged(branchesWithStores()),
      'GET /categories': ok([]),
      'GET /customers': paged([]),
      'GET /register-sessions/current': ok(openSessionReport()),
      'GET /loyalty/settings': ok(loyaltyOff()),
      'GET /pos/catalog': paged([juice]),
      'POST /pos/price': () => ok(priced()),
      'POST /pos/checkout': (init) => {
        posted = JSON.parse(String(init.body))
        return created(sale([{ id: 'p-1', kind: 'payment', method: 'mobile_banking', method_label: 'Mobile banking', wallet: 'bkash', wallet_label: 'bKash', amount: '50.00', tendered: null, reference: 'TRX9', created_at: '2026-12-08T06:00:00Z', created_by: 'Pos Cashier' }]))
      },
    })
    useCartStore.setState({ carts: { 'b-1': { storeId: 's-1', customer: null, notes: '', heldSaleId: null, pendingCheckout: null, lines: [{
      key: 'k-1', variant_id: 'v-1', label: 'Mango Juice', sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_serials: false, price: '25.00',
      quantity: '2', discount: null, serials: [], unit_price: null, price_approval_id: null, open_price: false,
    }] } } })
    renderRoutes(routes, '/pos')

    const panel = await screen.findByRole('complementary', { name: 'Current sale' })
    await waitFor(() => expect(within(panel).getByTestId('cart-total')).toHaveTextContent('BDT 50.00'))
    await user.keyboard('{F9}')
    const payment = await screen.findByRole('dialog', { name: 'Payment' })
    await user.click(within(payment).getByRole('combobox', { name: 'Method of payment 1' }))
    await user.click(screen.getByRole('option', { name: 'Mobile banking' }))
    expect(within(payment).getByLabelText('Reference of payment 1')).toHaveAttribute('placeholder', 'Transaction ID (TrxID)')

    // No wallet chosen: refused before anything is sent.
    await user.click(within(payment).getByRole('button', { name: 'Complete sale' }))
    expect(within(payment).getByRole('alert')).toHaveTextContent('Choose the wallet (bKash, Nagad…) of each mobile banking payment.')
    expect(posted).toBeUndefined()

    await user.click(within(payment).getByRole('combobox', { name: 'Wallet of payment 1' }))
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['bKash', 'Nagad', 'Rocket', 'Upay'])
    await user.click(screen.getByRole('option', { name: 'bKash' }))
    await user.type(within(payment).getByLabelText('Reference of payment 1'), 'TRX9')
    await user.click(within(payment).getByRole('button', { name: 'Complete sale' }))

    const receipt = await screen.findByTestId('receipt')
    expect(posted?.payments).toEqual([{ method: 'mobile_banking', amount: '50.00', reference: 'TRX9', wallet: 'bkash' }])
    expect(receipt).toHaveTextContent('bKash')
  })

  it('reads a wallet row as the wallet, in Bangla on a Bangla receipt', () => {
    const row = { method: 'mobile_banking', method_label: 'Mobile banking', reference: 'TRX9', wallet: 'nagad', wallet_label: 'Nagad' }
    expect(paymentRowLabel(row)).toEqual({ label: 'Nagad', reference: 'TRX9' })
    expect(paymentRowLabel({ ...row, wallet: null, wallet_label: null })).toEqual({ label: 'Mobile banking', reference: 'TRX9' })
    expect(receiptText('bn').paymentRow(row)).toEqual({ label: 'নগদ', reference: 'TRX9' })
  })

  it('splits mobile banking per wallet on the register report', () => {
    const report = openSessionReport({
      by_method: [{ method: 'mobile_banking', label: 'Mobile banking', in: '150.00', out: '0.00', net: '150.00' }],
      by_wallet: [
        { wallet: 'bkash', label: 'bKash', in: '120.00', out: '0.00', net: '120.00' },
        { wallet: null, label: 'Mobile banking', in: '30.00', out: '0.00', net: '30.00' },
      ],
    }) as unknown as SessionReport
    renderWithQuery(<SessionReportView report={report} />)
    const rows = screen.getAllByRole('row').map((r) => r.textContent)
    expect(rows).toHaveLength(4)
    expect(rows[2]).toMatch(/^bKash.*120\.00.*0\.00.*120\.00$/)
    expect(rows[3]).toMatch(/^Wallet not named.*30\.00.*0\.00.*30\.00$/)
  })

  it('maps a wallet to its own money account; unmapped it follows Mobile banking', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    const chart: Account[] = [
      { id: 'a-1030', code: '1030', name: 'Mobile banking', type: 'asset', parent_id: null, system_key: 'mobile', is_system: true, is_active: true, is_money: true, balance: '0.00', children: [] },
      { id: 'a-1031', code: '1031', name: 'bKash merchant', type: 'asset', parent_id: null, system_key: null, is_system: false, is_active: true, is_money: true, balance: '0.00', children: [] },
    ]
    const data: AccountMappings = {
      purposes: [
        { purpose: 'mobile', type: 'asset', money: true, name: null, is_active: true, default_account_id: 'a-1030', fallback: null },
        { purpose: 'mobile_bkash', type: 'asset', money: true, name: null, is_active: true, default_account_id: 'a-1030', fallback: 'mobile' },
      ],
      mappings: [],
    }
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view'] })),
      'GET /accounting/accounts': ok(chart),
      'GET /accounting/mappings': ok(data),
      'PUT /accounting/mappings': (init) => {
        const body = JSON.parse(String(init.body)) as { mappings: AccountMappings['mappings'] }
        bodies.push(body)
        return ok({ ...data, mappings: body.mappings })
      },
    })
    renderRoutes(routes, '/accounting/mapping')

    const bkash = await screen.findByRole('combobox', { name: 'bKash' })
    expect(bkash).toHaveTextContent('Same as Mobile banking: 1030 Mobile banking')
    await user.click(bkash)
    await user.click(screen.getByRole('option', { name: '1031 bKash merchant' }))
    await user.click(screen.getByRole('button', { name: 'Save mapping' }))
    await waitFor(() => expect(bodies).toEqual([{ mappings: [{ purpose: 'mobile_bkash', branch_id: null, account_id: 'a-1031' }] }]))
  })
})
