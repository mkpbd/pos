import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { CurrentUser } from '@/features/auth/types'
import { useCartStore } from '@/features/pos/cart-store'
import type { ExchangeDraft } from '@/features/pos/exchange'
import { useTillLockStore } from '@/features/pos/till-lock'
import { branchesWithStores, loyaltyOff, openSessionReport, posCashier } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/**
 * CT1: selling on due at the till — the pay-by date, what the customer's credit terms refuse, a
 * manager's PIN for it, the seller's own say, and one sale only when an answer got lost.
 */

const RAHIM = { id: 'c-1', code: 'C-0001', name: 'Rahim Uddin', phone: '01711000000' }
const WITHIN = { outstanding: '0.00', credit_limit: '500.00', available: '500.00', overdue: '0.00', pay_by: null as string | null, due_date: '2027-02-01' }
const OVERDUE = { ...WITHIN, outstanding: '200.00', available: '300.00', overdue: '150.00', pay_by: '2026-12-20' }
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 48, total: items.length, last_page: 1 } })
const created = (data: unknown) => ({ status: 201, body: { success: true, data, meta: {} } })

const priced = (credit: unknown) => ({
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' },
  customer: { ...RAHIM, group_discount_percent: '0.00', credit },
  currency: 'BDT', tax_mode: 'exclusive', invoice_discount: null, lines: [{
    position: 0, variant_id: 'v-1', product_name: 'Rice', variant_name: null, sku: 'RICE', unit_code: 'pcs', allow_decimal: false, track_stock: true, track_serials: false, max_discount_percent: null,
    quantity: '1', unit_price: '100.00', tax_rate: '0.0000', discount: null, available: '12.000', line_subtotal: '100.00', discount_amount: '0.00', invoice_discount_share: '0.00', net_amount: '100.00',
    tax_amount: '0.00', line_total: '100.00', list_price: '100.00', price_source: 'catalog', price_approved_by: null, open_price: false, promotion: null,
  }],
  subtotal: '100.00', item_discount_total: '0.00', invoice_discount_total: '0.00', discount_total: '0.00', net_total: '100.00', tax_total: '0.00', total: '100.00',
  promotions: [], coupon: null, savings_total: '0.00', discount_approved_by: null,
})

const sale = (patch: Record<string, unknown> = {}) => ({
  id: 'sa-1', number: 'INV-MAIN-000001', status: 'completed', sold_at: '2027-01-02T06:00:00Z',
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, branch: { id: 'b-1', name: 'Main Branch' }, customer: RAHIM, cashier: { id: 'u-4', name: 'Pos Cashier' },
  tax_mode: 'exclusive', currency: 'BDT', subtotal: '100.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', total: '100.00',
  paid_total: '0.00', change_total: '0.00', due_total: '100.00', due_date: '2027-02-01', credit_approved_by: null, cancelled_at: null, cancelled_by: null, cancellation_reason: null,
  notes: null, invoice_discount: null, cost_total: null, payments: [], returns: [], lines: [],
  receipt: { organization_name: 'Corner Shop', header: null, footer: null, branch: null, timezone: 'Asia/Dhaka' },
  ...patch,
})

type Reply = ReturnType<typeof ok> | ReturnType<typeof fail>

/** Oil for 30.00 comes back. */
const EXCHANGE: ExchangeDraft = {
  invoice: { id: 'sa-0', number: 'INV-MAIN-000000', currency: 'BDT', customer: RAHIM },
  return: { sale_id: 'sa-0', return_reason_id: null, notes: null, lines: [{ sale_line_id: 'sl-1', quantity: '1', restock: true }] },
  total: '30.00', value: '30.00', credit: '0.00', refundable: [], lines: [{ product_name: 'Oil', quantity: '1.000', line_total: '30.00' }], approvalId: null,
}

/** The till with one 100.00 item for Rahim; `replies` answer POST /pos/checkout in turn. */
function open({ permissions = [], credit = WITHIN, replies = [created(sale())], exchange }: { permissions?: string[]; credit?: typeof WITHIN; replies?: Reply[]; exchange?: ExchangeDraft } = {}) {
  const me: CurrentUser = { ...posCashier(), permissions: [...posCashier().permissions, ...permissions] }
  const state = { credit, total: '100.00' }
  const sent: { body: Record<string, unknown>; key: string | null }[] = []
  const approvals: Record<string, unknown>[] = []
  const take = (init: RequestInit) => {
    sent.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') })
    return replies[Math.min(sent.length, replies.length) - 1]!
  }
  useCartStore.setState({ carts: { 'b-1': { storeId: 's-1', customer: RAHIM, notes: '', heldSaleId: null, pendingCheckout: null, exchange: exchange ?? null, lines: [{
    key: 'k-1', variant_id: 'v-1', label: 'Rice', sku: 'RICE', unit_code: 'pcs', allow_decimal: false, track_serials: false, price: '100.00',
    quantity: '1', discount: null, serials: [], unit_price: null, price_approval_id: null, open_price: false,
  }] } } })
  mockApi({
    'GET /auth/me': ok(me),
    'GET /pos/terminal': fail(404, 'TERMINAL_NOT_FOUND'),
    'GET /branches': paged(branchesWithStores()),
    'GET /categories': ok([]),
    'GET /customers': paged([]),
    'GET /register-sessions/current': ok(openSessionReport()),
    'GET /loyalty/settings': ok(loyaltyOff()),
    'GET /pos/catalog': paged([]),
    'POST /pos/price': () => ok({ ...priced(state.credit), total: state.total }),
    'GET /pos/approvers': ok([{ id: 'u-9', name: 'Manager Mina' }]),
    'POST /pos/approvals': (init) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      approvals.push(body)
      return created({ id: `ap-${approvals.length}`, action: body.action, approver: { id: 'u-9', name: 'Manager Mina' }, expires_at: '2027-01-02T06:10:00Z' })
    },
    'POST /pos/checkout': take,
    'POST /pos/exchanges': take,
  })
  const { unmount } = renderRoutes(routes, '/pos')
  return { state, sent, approvals, unmount }
}

/** Opens the payment window and leaves `due` of the total unpaid. */
async function leaveDue(user: ReturnType<typeof userEvent.setup>, paid: string) {
  await user.click((await screen.findAllByRole('button', { name: /^Pay BDT/ }))[0]!)
  const dialog = await screen.findByRole('dialog', { name: 'Payment' })
  const amount = within(dialog).getByLabelText('Amount of payment 1')
  await user.clear(amount)
  if (paid) await user.type(amount, paid)
  return dialog
}

const approveByPin = async (user: ReturnType<typeof userEvent.setup>) => {
  const window = await screen.findByRole('dialog', { name: 'Approve a sale on due' })
  await within(window).findByRole('radio', { name: 'Manager Mina' })
  const words = window.textContent
  await user.keyboard('9753{Enter}')
  return words
}

describe('CT1: selling on due', () => {
  beforeEach(() => {
    localStorage.clear()
    document.cookie = 'XSRF-TOKEN=t'
    useTillLockStore.setState({ lockedUserId: null })
  })

  it('within the terms: shows the pay-by date and asks nobody', async () => {
    const user = userEvent.setup()
    const { sent, approvals } = open({ permissions: ['sales.credit'] })
    const dialog = await leaveDue(user, '40')
    expect(within(dialog).getByTestId('pay-by')).toHaveTextContent('2/1/2027')
    expect(within(dialog).queryByTestId('credit-terms')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Complete sale' }))

    expect(await screen.findByRole('dialog', { name: 'Sale INV-MAIN-000001 completed' })).toHaveTextContent('Balance due on account: BDT 100.00 · pay by 2/1/2027')
    expect(approvals).toHaveLength(0)
    expect(sent[0]?.body).not.toHaveProperty('credit_approval_id')
    expect(sent[0]?.body).not.toHaveProperty('credit_override')
  })

  it('a cashier without credit gets a manager to approve it by PIN, once, also when the answer is lost', async () => {
    const user = userEvent.setup()
    const { sent, approvals } = open({ replies: [fail(503, 'SERVICE_UNAVAILABLE'), created(sale())] })
    const dialog = await leaveDue(user, '40')
    expect(within(dialog).getByTestId('credit-terms')).toHaveTextContent('You are not allowed to sell on credit; collect the full amount.')
    await user.click(within(dialog).getByRole('button', { name: 'Ask a manager' }))
    expect(await approveByPin(user)).toContain('Rahim Uddin leaves BDT 60.00 due.')
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(approvals).toEqual([{ action: 'credit', approver_id: 'u-9', pin: '9753', store_id: 's-1', details: { customer_id: 'c-1', due: '60.00' } }])

    expect(await within(dialog).findByText('Manager Mina allowed this due.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Complete sale' }))
    await screen.findByRole('dialog', { name: 'Sale INV-MAIN-000001 completed' })
    expect(approvals).toHaveLength(1)
    expect(sent[1]).toEqual(sent[0])
    expect(sent[1]?.body).toMatchObject({ credit_approval_id: 'ap-1' })
  })

  it('a due larger than the approved one, or an approval that ran out, needs the manager again', async () => {
    const user = userEvent.setup()
    const { sent, approvals } = open({ replies: [fail(422, 'APPROVAL_INVALID', 'No longer valid.', { action: 'credit' }), created(sale())] })
    const dialog = await leaveDue(user, '40')
    await user.click(within(dialog).getByRole('button', { name: 'Ask a manager' }))
    await approveByPin(user)
    // The payment window stays; the manager is asked again.
    await user.click(await within(dialog).findByRole('button', { name: 'Ask a manager' }))
    await approveByPin(user)
    await screen.findByRole('dialog', { name: 'Sale INV-MAIN-000001 completed' })
    expect(approvals).toHaveLength(2)
    expect(sent[1]?.body).toMatchObject({ credit_approval_id: 'ap-2' })
    expect(sent[1]?.key).not.toBe(sent[0]?.key)
  })

  it.each([
    ['a sale', null, ['60.00', '70.00']],
    ['an exchange', EXCHANGE, ['30.00', '40.00']],
  ])('when the price of %s went up meanwhile, the manager is asked for the due as it is now', async (_, exchange, dues) => {
    const user = userEvent.setup()
    const { state, sent, approvals } = open({ exchange: exchange ?? undefined, permissions: ['returns.approve'], replies: [fail(422, 'APPROVAL_INVALID', 'No longer valid.', { action: 'credit' })] })
    const dialog = await leaveDue(user, '40')
    state.total = '110.00'
    for (const times of [1, 2]) {
      await user.click(await within(dialog).findByRole('button', { name: 'Ask a manager' }))
      await approveByPin(user)
      await waitFor(() => expect(sent).toHaveLength(times))
    }
    expect(approvals.map((a) => (a.details as { due: string }).due)).toEqual(dues)
  })

  it('cancelling the PIN window sells nothing', async () => {
    const user = userEvent.setup()
    const { sent } = open()
    const dialog = await leaveDue(user, '40')
    await user.click(within(dialog).getByRole('button', { name: 'Ask a manager' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Approve a sale on due' })).getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('dialog', { name: 'Payment' })).toBeInTheDocument()
    expect(sent).toHaveLength(0)
  })

  it('overdue: said in the cart and in the payment window, and a manager on the till says so themselves', async () => {
    const user = userEvent.setup()
    const { sent, approvals } = open({ permissions: ['sales.credit', 'sales.credit_override'], credit: OVERDUE })
    expect(await screen.findByTestId('cart-overdue')).toHaveTextContent('overdue 150.00 (pay by 12/20/2026)')
    const dialog = await leaveDue(user, '40')
    expect(within(dialog).getByTestId('credit-terms')).toHaveTextContent('Rahim Uddin has BDT 150.00 overdue; it was to be paid by 12/20/2026.')
    expect(within(dialog).getByRole('button', { name: 'Complete sale' })).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: /Allow it anyway/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Complete sale' }))
    await screen.findByRole('dialog', { name: 'Sale INV-MAIN-000001 completed' })
    expect(sent[0]?.body).toMatchObject({ credit_override: true })
    expect(approvals).toHaveLength(0)
  })

  it('an old debt paid at another till is gone when the payment window opens', async () => {
    const user = userEvent.setup()
    const { state, sent, approvals } = open({ permissions: ['sales.credit'], credit: OVERDUE })
    await screen.findByTestId('cart-overdue')
    state.credit = WITHIN
    const dialog = await leaveDue(user, '40')
    await user.click(await within(dialog).findByRole('button', { name: 'Complete sale' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(approvals).toHaveLength(0)
    expect(sent[0]?.body).not.toHaveProperty('credit_approval_id')
  })

  it('a sale whose answer was lost goes out again as it was, even if the terms now say otherwise', async () => {
    const user = userEvent.setup()
    const { state, sent, unmount } = open({ permissions: ['sales.credit'], replies: [fail(503, 'SERVICE_UNAVAILABLE'), created(sale())] })
    const dialog = await leaveDue(user, '40')
    await user.click(within(dialog).getByRole('button', { name: 'Complete sale' }))
    await waitFor(() => expect(sent).toHaveLength(1))

    // It did go through: its due now fills the limit, so the till wants a manager for "another" sale.
    state.credit = { ...WITHIN, outstanding: '460.00', available: '40.00' }
    unmount()
    renderRoutes(routes, '/pos')
    await screen.findByText(/credit available 40.00/)
    const again = await leaveDue(user, '40')
    await user.click(within(again).getByRole('button', { name: 'Ask a manager' }))
    await approveByPin(user)
    await screen.findByRole('dialog', { name: 'Sale INV-MAIN-000001 completed' })
    expect(sent[1]).toEqual(sent[0])
  })

  it('and with what was said about its due, even if the terms would allow it by now', async () => {
    const user = userEvent.setup()
    const { state, sent, approvals, unmount } = open({ permissions: ['sales.credit', 'sales.credit_override'], credit: OVERDUE, replies: [fail(503, 'SERVICE_UNAVAILABLE'), created(sale())] })
    const dialog = await leaveDue(user, '40')
    await user.click(within(dialog).getByRole('checkbox', { name: /Allow it anyway/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Complete sale' }))
    await waitFor(() => expect(sent).toHaveLength(1))

    // It did go through, and the customer paid the old debt at another till in the meantime.
    state.credit = WITHIN
    unmount()
    renderRoutes(routes, '/pos')
    await screen.findByText(/credit available 500.00/)
    const again = await leaveDue(user, '40')
    expect(within(again).queryByTestId('credit-terms')).not.toBeInTheDocument()
    await user.click(within(again).getByRole('button', { name: 'Complete sale' }))
    await screen.findByRole('dialog', { name: 'Sale INV-MAIN-000001 completed' })
    expect(sent[1]).toEqual(sent[0])
    expect(approvals).toHaveLength(0)
  })

  it('an exchange takes the approval of the due and the one of the return', async () => {
    const user = userEvent.setup()
    const { sent, approvals } = open({ exchange: EXCHANGE, credit: OVERDUE, replies: [fail(500, 'SERVER_ERROR')] })
    const dialog = await leaveDue(user, '')
    await user.click(within(dialog).getByRole('button', { name: 'Ask a manager' }))
    expect(await approveByPin(user)).toContain('Rahim Uddin leaves BDT 70.00 due. Rahim Uddin has BDT 150.00 overdue')
    const second = await screen.findByRole('dialog', { name: 'Approve a return' })
    await within(second).findByRole('radio', { name: 'Manager Mina' })
    await user.keyboard('9753{Enter}')
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(approvals.map((a) => a.action)).toEqual(['credit', 'return'])
    expect(sent[0]?.body).toMatchObject({ credit_approval_id: 'ap-1', approval_id: 'ap-2', payments: [] })
  })
})
