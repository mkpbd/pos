import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { useCartStore } from '@/features/pos/cart-store'
import { branchesWithStores, loyaltyOff, makeCurrentUser, openSessionReport, posCashier } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** LAY1: layaways — opened from the till, then deposits, pickup and cancellation on the Layaways page. */

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: toastSuccess }) }
})

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body ?? 'null')) as Record<string, unknown>
const plusDays = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toLocaleDateString('en-CA') }

const settings = { is_enabled: true, min_deposit_percent: 20, max_days: 30, forfeit_percent: 10, reminder_days: 3 }
const rahim = { id: 'c-1', code: 'C-0001', name: 'Rahim Uddin', phone: '01711000000' }

const juice = {
  variant_id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false,
  price: '25.00', tax_rate: '0.0000', max_discount_percent: null, track_stock: true, track_batches: false, track_serials: false,
  category_id: null, image_url: null, on_hand: '12.000', sellable: true, open_price: false,
}

function priceCart(body: { customer_id: string | null; lines: { quantity: string }[] }) {
  const total = (25 * Number(body.lines[0]?.quantity ?? 0)).toFixed(2)
  return {
    store: { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' },
    customer: body.customer_id ? { ...rahim, group_discount_percent: '0.00', credit: { outstanding: '0.00', credit_limit: '0.00', available: '0.00' } } : null,
    currency: 'BDT', tax_mode: 'exclusive',
    lines: body.lines.map((l, i) => ({
      position: i, variant_id: 'v-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_stock: true, track_serials: false,
      max_discount_percent: null, quantity: l.quantity, unit_price: '25.00', tax_rate: '0.0000', discount: null, available: '12.000',
      line_subtotal: total, discount_amount: '0.00', invoice_discount_share: '0.00', net_amount: total,
      tax_amount: '0.00', line_total: total, list_price: '25.00', price_source: 'catalog', price_approved_by: null, open_price: false, promotion: null,
    })),
    invoice_discount: null, subtotal: total, item_discount_total: '0.00', invoice_discount_total: '0.00', discount_total: '0.00',
    net_total: total, tax_total: '0.00', total, promotions: [], coupon: null, savings_total: '0.00', discount_approved_by: null,
  }
}

const summary = (extra: Record<string, unknown> = {}) => ({
  id: 'lay-1', number: 'LAY-MAIN-000001', status: 'open', overdue: false, customer: rahim,
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, branch: { id: 'b-1', name: 'Main Branch' }, currency: 'BDT',
  total: '500.00', deposit_total: '250.00', balance: '250.00', due_date: '2026-12-31', lines_count: 1,
  completed_sale: null, completed_at: null, cancelled_at: null, created_at: '2026-12-10T05:00:00Z', ...extra,
})

const doc = (extra: Record<string, unknown> = {}) => ({
  ...summary(),
  subtotal: '500.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', tax_mode: 'exclusive', notes: null,
  created_by: { id: 'u-4', name: 'Pos Cashier' },
  lines: [{ id: 'll-1', variant_id: 'v-1', product_name: 'Mango Juice', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', quantity: '4.000', unit_price: '125.00', price_source: 'catalog', discount_amount: '0.00', tax_rate: '0.0000', tax_amount: '0.00', line_total: '500.00' }],
  payments: [{ id: 'lp-1', kind: 'deposit', method: 'cash', method_label: 'Cash', wallet: null, wallet_label: null, amount: '250.00', reference: null, created_by: 'Pos Cashier', created_at: '2026-12-10T05:00:00Z' }],
  cancellation: null,
  ...extra,
})

const manager = () => makeCurrentUser({ permissions: ['pos.sell', 'sales.view', 'sales.cancel', 'organization.update', 'cash_registers.operate', 'branches.view'] })

beforeEach(() => {
  toastSuccess.mockClear()
  localStorage.clear()
  document.cookie = 'XSRF-TOKEN=t'
  useCartStore.setState({ carts: {} })
})

describe('Layaway at the till (LAY1)', () => {
  const seedCart = () => useCartStore.setState({ carts: { 'b-1': { storeId: 's-1', customer: rahim, notes: '', heldSaleId: null, pendingCheckout: null, lines: [{
    key: 'k-1', variant_id: 'v-1', label: 'Mango Juice', sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_serials: false, price: '25.00',
    quantity: '2', discount: null, serials: [], unit_price: null, price_approval_id: null, open_price: false,
  }] } } })

  const tillApi = (extra: Record<string, Parameters<typeof mockApi>[0][string]> = {}) => mockApi({
    'GET /auth/me': ok(posCashier()),
    'GET /pos/terminal': fail(404, 'TERMINAL_NOT_FOUND'),
    'GET /branches': paged(branchesWithStores()),
    'GET /categories': ok([]),
    'GET /customers': paged([]),
    'GET /register-sessions/current': ok(openSessionReport()),
    'GET /loyalty/settings': ok(loyaltyOff()),
    'GET /layaways/settings': ok(settings),
    'GET /pos/catalog': paged([juice]),
    'POST /pos/price': (init) => ok(priceCart(JSON.parse(String(init.body)))),
    ...extra,
  })

  it('opens a layaway from the cart with the due date and the deposit, then empties the cart', async () => {
    const user = userEvent.setup()
    const posts: { body: Record<string, unknown>; key: string | null }[] = []
    tillApi({
      'POST /layaways': (init) => {
        posts.push({ body: bodyOf(init), key: new Headers(init.headers).get('Idempotency-Key') })
        return ok(doc({ total: '50.00', deposit_total: '20.00', balance: '30.00', due_date: plusDays(30) }))
      },
    })
    seedCart()
    renderRoutes(routes, '/pos')

    await user.click(await screen.findByRole('button', { name: 'Layaway' }))
    const dialog = await screen.findByRole('dialog', { name: 'Put on layaway' })
    expect(within(dialog).getByText('Total BDT 50.00')).toBeInTheDocument()
    expect(within(dialog).getByText('Least deposit BDT 10.00 (20%).')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Due date')).toHaveValue(plusDays(30))
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('10.00')

    // Too small a deposit is refused before sending.
    await user.clear(within(dialog).getByLabelText('Amount'))
    await user.type(within(dialog).getByLabelText('Amount'), '5')
    await user.click(within(dialog).getByRole('button', { name: 'Open layaway' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The deposit must be at least BDT 10.00.')
    expect(posts).toHaveLength(0)

    await user.clear(within(dialog).getByLabelText('Amount'))
    await user.type(within(dialog).getByLabelText('Amount'), '20')
    await user.click(within(dialog).getByRole('button', { name: 'Open layaway' }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]!.key).toMatch(/[0-9a-f-]{36}/)
    expect(posts[0]!.body).toMatchObject({
      store_id: 's-1', customer_id: 'c-1', due_date: plusDays(30),
      lines: [{ variant_id: 'v-1', quantity: '2', discount: null }],
      payments: [{ method: 'cash', amount: '20', reference: null }],
    })
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(expect.stringContaining('Layaway LAY-MAIN-000001 opened. Balance due BDT 30.00 by')))
    expect(useCartStore.getState().carts['b-1']?.lines).toEqual([])
  })

  it('hides the Layaway button while the program is off', async () => {
    tillApi({ 'GET /layaways/settings': ok({ ...settings, is_enabled: false }) })
    seedCart()
    renderRoutes(routes, '/pos')
    await screen.findByRole('button', { name: /Hold/ })
    expect(screen.queryByRole('button', { name: 'Layaway' })).not.toBeInTheDocument()
  })
})

describe('Layaways page (LAY1)', () => {
  const pageApi = (extra: Record<string, Parameters<typeof mockApi>[0][string]> = {}) => mockApi({
    'GET /auth/me': ok(manager()),
    'GET /register-sessions/current': ok(openSessionReport()),
    'GET /layaways/settings': ok(settings),
    'GET /layaways': paged([summary(), summary({ id: 'lay-2', number: 'LAY-MAIN-000002', overdue: true, due_date: '2026-12-01' })]),
    'GET /layaways/lay-1': ok(doc()),
    ...extra,
  })

  it('lists layaways, opens one and takes a deposit', async () => {
    const user = userEvent.setup()
    const posts: Record<string, unknown>[] = []
    const queries: string[] = []
    pageApi({
      'GET /layaways': (_init, url) => { queries.push(url.search); return paged([summary(), summary({ id: 'lay-2', number: 'LAY-MAIN-000002', overdue: true, due_date: '2026-12-01' })]) },
      'POST /layaways/lay-1/deposits': (init) => { posts.push(bodyOf(init)); return ok(doc({ deposit_total: '350.00', balance: '150.00' })) },
    })
    renderRoutes(routes, '/layaways')

    expect(await screen.findByRole('heading', { name: 'Layaways' })).toBeInTheDocument()
    expect(queries[0]).toContain('status=open')
    const rows = await screen.findAllByRole('row')
    expect(rows[2]).toHaveTextContent('LAY-MAIN-000002')
    expect(within(rows[2]!).getByText('Overdue')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open layaway LAY-MAIN-000001' }))
    const sheet = await screen.findByRole('dialog', { name: /LAY-MAIN-000001/ })
    expect(await within(sheet).findByText('Mango Juice')).toBeInTheDocument()
    expect(within(sheet).getByTestId('layaway-balance')).toHaveTextContent('BDT 250.00')
    expect(within(sheet).getByText(/Deposit · Cash/)).toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: 'Take a deposit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Take a deposit' })
    await user.type(within(dialog).getByLabelText('Amount'), '100')
    await user.click(within(dialog).getByRole('button', { name: 'Take deposit' }))
    await waitFor(() => expect(posts).toEqual([{ payments: [{ method: 'cash', amount: '100', reference: null }] }]))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Deposit taken. Balance due BDT 150.00.'))
  })

  it('completes the pickup with the balance and links to the sale', async () => {
    const user = userEvent.setup()
    const posts: Record<string, unknown>[] = []
    pageApi({
      'POST /layaways/lay-1/complete': (init) => {
        posts.push(bodyOf(init))
        return ok({ layaway: doc({ status: 'completed', completed_sale: { id: 'sa-9', number: 'INV-MAIN-000009' } }), sale: { id: 'sa-9', number: 'INV-MAIN-000009' } })
      },
    })
    renderRoutes(routes, '/layaways')
    await user.click(await screen.findByRole('button', { name: 'Open layaway LAY-MAIN-000001' }))
    const sheet = await screen.findByRole('dialog', { name: /LAY-MAIN-000001/ })
    await user.click(await within(sheet).findByRole('button', { name: 'Pay & collect' }))
    const dialog = await screen.findByRole('dialog', { name: 'Pay & collect' })
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('250.00')

    // Short payment is refused before sending.
    await user.clear(within(dialog).getByLabelText('Amount'))
    await user.type(within(dialog).getByLabelText('Amount'), '200')
    await user.click(within(dialog).getByRole('button', { name: 'Complete sale' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Still BDT 50.00 short of the balance.')
    expect(posts).toHaveLength(0)

    await user.clear(within(dialog).getByLabelText('Amount'))
    await user.type(within(dialog).getByLabelText('Amount'), '250')
    await user.click(within(dialog).getByRole('button', { name: 'Complete sale' }))
    await waitFor(() => expect(posts).toEqual([{ payments: [{ method: 'cash', amount: '250', reference: null }] }]))
    expect(await within(dialog).findByRole('link', { name: 'View sale' })).toHaveAttribute('href', '/sales/sa-9')
    expect(toastSuccess).toHaveBeenCalledWith('Layaway collected — invoice INV-MAIN-000009.')
  })

  it('cancels with the program forfeit and the refund of the rest', async () => {
    const user = userEvent.setup()
    const posts: Record<string, unknown>[] = []
    pageApi({
      'POST /layaways/lay-1/cancel': (init) => { posts.push(bodyOf(init)); return ok(doc({ status: 'cancelled', cancelled_at: '2026-12-12T05:00:00Z' })) },
    })
    renderRoutes(routes, '/layaways')
    await user.click(await screen.findByRole('button', { name: 'Open layaway LAY-MAIN-000001' }))
    const sheet = await screen.findByRole('dialog', { name: /LAY-MAIN-000001/ })
    await user.click(await within(sheet).findByRole('button', { name: 'Cancel layaway' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cancel layaway' })
    // 10% of 250.00 is kept; the refund row is seeded with the rest.
    expect(within(dialog).getByText('Refund BDT 225.00')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('225.00')

    await user.click(within(dialog).getByRole('button', { name: 'Cancel layaway' }))
    expect(await within(dialog).findByText('Give a reason.')).toBeInTheDocument()
    expect(posts).toHaveLength(0)

    await user.type(within(dialog).getByLabelText('Reason'), 'Changed mind')
    // Waive the forfeit: the refund grows to the full deposits.
    await user.type(within(dialog).getByLabelText('Keep (forfeit)'), '0')
    expect(within(dialog).getByText('Refund BDT 250.00')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('250.00')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel layaway' }))
    await waitFor(() => expect(posts).toEqual([{ reason: 'Changed mind', forfeit_amount: '0', refunds: [{ method: 'cash', amount: '250.00', reference: null }] }]))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Layaway cancelled.'))
  })

  it('saves the program settings', async () => {
    const user = userEvent.setup()
    const puts: Record<string, unknown>[] = []
    pageApi({ 'PUT /layaways/settings': (init) => { puts.push(bodyOf(init)); return ok({ ...settings, ...bodyOf(init) }) } })
    renderRoutes(routes, '/layaways')
    await user.click(await screen.findByRole('button', { name: 'Settings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Layaway settings' })
    await user.clear(within(dialog).getByLabelText('Longest layaway (days)'))
    await user.type(within(dialog).getByLabelText('Longest layaway (days)'), '400')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Between 1 and 365.')).toBeInTheDocument()
    expect(puts).toHaveLength(0)

    await user.clear(within(dialog).getByLabelText('Longest layaway (days)'))
    await user.type(within(dialog).getByLabelText('Longest layaway (days)'), '45')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(puts).toEqual([{ is_enabled: true, min_deposit_percent: 20, max_days: 45, forfeit_percent: 10, reminder_days: 3 }]))
    expect(toastSuccess).toHaveBeenCalledWith('Layaway settings saved.')
  })
})
