import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { CurrentUser } from '@/features/auth/types'
import type { CustomerPayment } from '@/features/customers/api'
import { moneyReceiptSlip } from '@/features/customers/money-receipt'
import { useCartStore } from '@/features/pos/cart-store'
import { StoredValueSlip } from '@/features/pos/components/stored-value-slip'
import { saleDocument, slipDocument } from '@/features/pos/printing/receipt-document'
import { useTillLockStore } from '@/features/pos/till-lock'
import type { Sale } from '@/features/sales/api'
import { Receipt } from '@/features/sales/components/receipt'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import type { PrintBlock } from '@/lib/escpos/document'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { branchesWithStores, loyaltyOff, makeCurrentUser, openSessionReport, posCashier } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * CT2: collecting dues at the till — the chosen customer's due with "Collect due", the money
 * receipt, the previous due on a memo, and voiding a payment recorded by mistake.
 */

const RAHIM = { id: 'c-1', code: 'C-0001', name: 'Rahim Uddin', phone: '01711000000' }
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

const payment = (patch: Partial<CustomerPayment> = {}): CustomerPayment => ({
  id: 'cp-1', number: 'RCP-000007', customer: RAHIM, branch_id: 'b-1', currency: 'BDT', amount: '150.00', method: 'cash', method_label: 'Cash', wallet: null, wallet_label: null,
  reference: null, notes: null, created_by: { id: 'u-4', name: 'Pos Cashier' }, created_at: '2027-01-02T06:00:00Z',
  balance_before: '450.00', balance_after: '300.00', voided_at: null, voided_by: null, void_reason: null,
  receipt: { organization_name: 'Corner Shop', language: 'en', timezone: 'Asia/Dhaka', branch: { id: 'b-1', code: 'MAIN', name: 'Main Branch', address: null, phone: null } },
  ...patch,
})

const sale = (patch: Partial<Sale> = {}) => ({
  id: 'sa-1', number: 'INV-MAIN-000001', status: 'completed', sold_at: '2027-01-02T06:00:00Z', store: null, branch: { id: 'b-1', name: 'Main Branch' }, customer: RAHIM, cashier: null,
  tax_mode: 'exclusive', currency: 'BDT', subtotal: '100.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', total: '100.00',
  paid_total: '0.00', change_total: '0.00', due_total: '100.00', due_date: '2027-02-01', balance_before: '250.00', cancelled_at: null, cancelled_by: null, cancellation_reason: null,
  notes: null, invoice_discount: null, cost_total: null, payments: [], returns: [], lines: [],
  receipt: { organization_name: 'Corner Shop', header: null, footer: null, branch: null, timezone: 'Asia/Dhaka' },
  ...patch,
}) as unknown as Sale

const words = (blocks: PrintBlock[]) => blocks.map((b) => (b.kind === 'text' ? b.text : b.kind === 'columns' ? `${b.left} | ${b.right}` : `[${b.kind}]`))

beforeEach(() => {
  useTillLockStore.setState({ lockedUserId: null })
  useSessionStore.setState({ activeBranchId: 'b-1' })
})
afterEach(() => resetAdminLocale())

describe('CT2: at the till', () => {
  /** The till with Rahim chosen and nothing in the cart; the server answers his due from `state`. */
  function open(permissions: (own: string[]) => string[] = (own) => own) {
    const me: CurrentUser = { ...posCashier(), permissions: permissions(posCashier().permissions) }
    const state = { due: '450.00' }
    const sent: { body: Record<string, unknown>; key: string | null }[] = []
    useCartStore.setState({ carts: { 'b-1': { storeId: 's-1', customer: RAHIM, notes: '', heldSaleId: null, pendingCheckout: null, exchange: null, lines: [] } } })
    mockApi({
      'GET /auth/me': ok(me),
      'GET /pos/terminal': fail(404, 'TERMINAL_NOT_FOUND'),
      'GET /branches': paged(branchesWithStores()),
      'GET /categories': ok([]),
      'GET /customers': paged([]),
      'GET /register-sessions/current': ok(openSessionReport()),
      'GET /loyalty/settings': ok(loyaltyOff()),
      'GET /pos/catalog': paged([]),
      'GET /sales/customer-balances': () => ok({ 'c-1': state.due }),
      'POST /customer-payments': (init) => {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        sent.push({ body, key: new Headers(init.headers).get('Idempotency-Key') })
        const before = state.due
        state.due = (Number(before) - Number(body.amount)).toFixed(2)
        return { status: 201, body: { success: true, data: payment({ amount: Number(body.amount).toFixed(2), balance_before: before, balance_after: state.due }), meta: {} } }
      },
    })
    renderRoutes(routes, '/pos')
    return { sent }
  }

  it('takes a part of the due with an empty cart, shows the money receipt and the new due', async () => {
    const user = userEvent.setup()
    const { sent } = open()

    const bar = await screen.findByTestId('collect-due')
    expect(bar).toHaveTextContent('Rahim Uddin: owes BDT 450.00')
    await user.click(within(bar).getByRole('button', { name: 'Collect due' }))
    const form = await screen.findByRole('dialog', { name: /Receive payment/ })
    await user.type(within(form).getByLabelText('Amount (BDT)'), '150')
    await user.click(within(form).getByRole('button', { name: 'Receive payment' }))

    const receipt = await screen.findByRole('dialog', { name: 'Money receipt RCP-000007' })
    const slip = within(receipt).getByTestId('stored-value-slip')
    expect(slip).toHaveTextContent('Previous due450.00')
    expect(slip).toHaveTextContent('PaidBDT 150.00')
    expect(slip).toHaveTextContent('Due nowBDT 300.00')
    expect(within(slip).queryByTestId('slip-banner')).not.toBeInTheDocument()
    expect(within(receipt).getByRole('button', { name: 'Print' })).toBeEnabled()
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toMatchObject({ customer_id: 'c-1', branch_id: 'b-1', amount: '150', method: 'cash' })
    expect(sent[0]!.key).toBeTruthy()

    await user.click(within(receipt).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.getByTestId('collect-due')).toHaveTextContent('owes BDT 300.00'))
    await waitFor(() => expect(screen.getByRole('textbox', { name: /scan|search/i })).toHaveFocus())
  })

  it('keeps the receipt on screen when everything is paid, then the button goes', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Collect due' }))
    const form = await screen.findByRole('dialog', { name: /Receive payment/ })
    await user.click(await within(form).findByRole('button', { name: /Pay full balance/ }))
    await user.click(within(form).getByRole('button', { name: 'Receive payment' }))

    const receipt = await screen.findByRole('dialog', { name: 'Money receipt RCP-000007' })
    await waitFor(() => expect(screen.queryByTestId('collect-due')).not.toBeInTheDocument())
    expect(receipt).toHaveTextContent('Due nowBDT 0.00')
    await user.click(within(receipt).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('offers it no more once an exchange has started: the due is part of what the returned items are worth', async () => {
    open()
    await screen.findByRole('button', { name: 'Collect due' })
    act(() => {
      const cart = useCartStore.getState().carts['b-1']!
      useCartStore.setState({ carts: { 'b-1': { ...cart, exchange: {
        invoice: { id: 'sa-0', number: 'INV-MAIN-000000', currency: 'BDT', customer: RAHIM },
        return: { sale_id: 'sa-0', return_reason_id: null, notes: null, lines: [{ sale_line_id: 'sl-1', quantity: '1', restock: true }] },
        total: '30.00', value: '0.00', credit: '30.00', refundable: [], lines: [{ product_name: 'Oil', quantity: '1.000', line_total: '30.00' }], approvalId: null,
      } } } })
    })
    await waitFor(() => expect(screen.queryByTestId('collect-due')).not.toBeInTheDocument())
  })

  it('shows the due without the button to a cashier who may not take payments', async () => {
    open((own) => own.filter((p) => p !== 'payments.collect'))
    expect(await screen.findByTestId('collect-due')).toHaveTextContent('owes BDT 450.00')
    expect(screen.queryByRole('button', { name: 'Collect due' })).not.toBeInTheDocument()
  })
})

describe('CT2: printed receipts', () => {
  it('prints the money receipt in the shop’s receipt language, on paper and on the till printer', () => {
    const slip = moneyReceiptSlip(payment({ method: 'mobile_banking', method_label: 'Mobile banking', wallet: 'bkash', wallet_label: 'bKash', reference: 'TRX9', receipt: { ...payment().receipt!, language: 'bn' } }))
    render(<StoredValueSlip slip={slip} />)
    const paper = screen.getByTestId('stored-value-slip')
    expect(paper).toHaveTextContent('টাকা জমার রসিদ: RCP-000007')
    expect(paper).toHaveTextContent('ক্যাশিয়ার: Pos Cashier')
    expect(paper).toHaveTextContent('আগের বাকি450.00')
    expect(paper).toHaveTextContent('বিকাশ (TRX9)')
    expect(words(slipDocument(slip))).toEqual(expect.arrayContaining(['টাকা জমার রসিদ: RCP-000007', 'ক্যাশিয়ার: Pos Cashier', 'আগের বাকি | 450.00', 'এখন বাকি | BDT 300.00', 'টাকা জমা দেওয়ার জন্য ধন্যবাদ!']))
  })

  it('marks a reprint as a copy, a voided payment as cancelled, and leaves unknown dues out', () => {
    expect(moneyReceiptSlip(payment(), true).banner).toBe('COPY')
    const voided = moneyReceiptSlip(payment({ voided_at: '2027-01-03T06:00:00Z' }), true)
    expect(words(slipDocument(voided))).toContain('*** CANCELLED ***')
    const old = moneyReceiptSlip(payment({ balance_before: null, balance_after: null }))
    expect(old.rows.map((r) => r.label)).toEqual(['Customer', 'Paid', 'Paid by'])
  })

  it.each([
    ['a sale on due', {}, ['Previous due | BDT 250.00', 'Total due | BDT 350.00']],
    ['a sale paid in full', { due_total: '0.00', due_date: null }, ['Previous due | BDT 250.00', 'Total due | BDT 250.00']],
    ['an exchange, whose return already lowered the due', { exchange: { return_id: 'rt-1', return_number: 'RET-1', original_sale_id: 'sa-0', original_sale_number: 'INV-0', value: '0.00', applied: '0.00', lines: [] } }, ['Total due | BDT 350.00']],
    ['nothing owed before', { balance_before: '0.00' }, []],
    ['money in advance', { balance_before: '-40.00' }, []],
    ['a cancelled sale', { status: 'cancelled' as const }, []],
    ['a sale from before CT2', { balance_before: null }, []],
  ])('previous due on a memo: %s', (_name, patch, rows) => {
    const printed = words(saleDocument(sale(patch))).filter((w) => /^(Previous|Total) due/.test(w))
    expect(printed).toEqual(rows)
    render(<Receipt sale={sale(patch)} format="80mm" />)
    expect(screen.queryAllByText(/^(Previous|Total) due$/)).toHaveLength(rows.length)
  })
})

describe('CT2: customer payments page', () => {
  function open(permissions: string[], rows: CustomerPayment[], voided: ReturnType<typeof ok> | ReturnType<typeof fail> = ok(payment({ voided_at: '2027-01-03T06:00:00Z' }))) {
    const reasons: unknown[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'payments.view', ...permissions] })),
      'GET /customer-payments': paged(rows),
      'GET /customer-payments/cp-1': ok(payment()),
      'POST /customer-payments/cp-1/void': (init) => { reasons.push(JSON.parse(String(init.body))); return voided },
    })
    renderRoutes(routes, '/payments/customers')
    return reasons
  }

  it('voids a payment with a reason', async () => {
    const user = userEvent.setup()
    const reasons = open(['payments.void'], [payment()])
    await user.click(await screen.findByRole('button', { name: 'Void RCP-000007' }))
    const dialog = await screen.findByRole('dialog', { name: 'Void RCP-000007?' })
    expect(dialog).toHaveTextContent('Rahim Uddin will owe BDT 150.00 again.')
    expect(dialog).toHaveTextContent('The cash comes out of your open cash drawer.')
    expect(within(dialog).getByRole('button', { name: 'Void' })).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reason'), ' wrong customer ')
    await user.click(within(dialog).getByRole('button', { name: 'Void' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(reasons).toEqual([{ reason: 'wrong customer' }])
  })

  it('says why a void was refused and keeps the window', async () => {
    const user = userEvent.setup()
    open(['payments.void'], [payment()], fail(422, 'INSUFFICIENT_CASH', 'The drawer holds 20.00.'))
    await user.click(await screen.findByRole('button', { name: 'Void RCP-000007' }))
    const dialog = await screen.findByRole('dialog', { name: 'Void RCP-000007?' })
    await user.type(within(dialog).getByLabelText('Reason'), 'x')
    await user.click(within(dialog).getByRole('button', { name: 'Void' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
  })

  it('reprints a receipt as a copy; voided rows say so; no void without the permission', async () => {
    const user = userEvent.setup()
    open([], [payment(), payment({ id: 'cp-2', number: 'RCP-000008', voided_at: '2027-01-03T06:00:00Z', voided_by: { id: 'u-9', name: 'Mina' }, void_reason: 'Typed twice' })])
    const row = (await screen.findByText('RCP-000008')).closest('tr') as HTMLElement
    expect(row).toHaveTextContent('Voided by Mina: Typed twice')
    expect(screen.queryByRole('button', { name: /^Void/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Receipt of RCP-000007' }))
    const receipt = await screen.findByRole('dialog', { name: 'Money receipt RCP-000007' })
    expect(within(receipt).getByTestId('slip-banner')).toHaveTextContent('COPY')
  })

  it('is all Bangla on a Bangla screen', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    open(['payments.void'], [payment({ customer: { ...RAHIM, name: 'রহিম' }, created_by: null })])
    await user.click(await screen.findByRole('button', { name: 'RCP-000007 বাতিল করুন' }))
    const dialog = await screen.findByRole('dialog', { name: 'RCP-000007 বাতিল করবেন?' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
  })
})
