import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { AlertSettings, Organization } from '@/features/organization/api'
import { registry, reportViewer, runMeta } from '@/features/reports/test-data'
import { useSessionStore } from '@/stores/session-store'
import { makeCurrentUser, stockManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* SC4a §5: bills paid bill by bill — payment allocation, Bills to pay, Bills & advance, receipt status, alerts, payables aging. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

const mills = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const drinks = { id: 'sup-2', code: 'SUP-000002', name: 'Fresh Drinks' }
const suppliersPage = paged([mills, drinks].map((s) => ({ ...s, contact_person: null, phone: null, email: null, payment_terms_days: 30, opening_balance: '0.00', is_active: true, archived_at: null })))

const bill = (overrides: Record<string, unknown> = {}) => ({
  type: 'goods_receipt', id: 'gr-1', number: 'GRN-000001', supplier: { id: mills.id, name: mills.name }, date: '2026-10-01', due_date: '2026-10-31',
  days_overdue: 30, amount: '300.00', paid: '0.00', open: '300.00', status: 'open', ...overrides,
})
const millsBills = () => [
  bill(),
  bill({ id: 'gr-2', number: 'GRN-000002', date: '2026-11-10', due_date: '2026-12-10', days_overdue: 0, amount: '200.00', paid: '50.00', open: '150.00', status: 'partly_paid' }),
]
const payment = { id: 'pay-9', number: 'SPAY-000009', supplier: mills, currency: 'BDT', amount: '500.00', method: 'bank_transfer', reference: null, paid_on: '2026-11-30', notes: null, voided_at: null }

const credits = () => ({
  unallocated_total: '75.00',
  credits: [
    {
      credit_type: 'payment', credit_id: 'pay-3', number: 'SPAY-000003', date: '2026-11-02', amount: '125.00', allocated: '50.00', unallocated: '75.00',
      allocations: [{ id: 'al-1', debit_type: 'goods_receipt', debit_id: 'gr-2', number: 'GRN-000002', amount: '50.00', allocated_on: '2026-11-12' }],
    },
    { credit_type: 'purchase_return', credit_id: 'prn-1', number: 'PRN-000001', date: '2026-11-05', amount: '40.00', allocated: '40.00', unallocated: '0.00', allocations: [] },
  ],
})

beforeEach(() => {
  useSessionStore.setState({ activeBranchId: 'b-1' })
})

describe('Record supplier payment — bills (SC4a)', () => {
  it('fills the oldest bills first, checks each box and the total, and sends the bills with the rest as an advance', async () => {
    const user = userEvent.setup()
    const billQueries: Record<string, string>[] = []
    const bodies: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers': suppliersPage,
      'GET /purchasing/payments': paged([]),
      'GET /purchasing/supplier-bills': (_init, url) => {
        billQueries.push(Object.fromEntries(url.searchParams))
        return paged(millsBills())
      },
      'GET /purchasing/suppliers/sup-1/allocations': ok(credits()),
      'POST /purchasing/payments': (init) => {
        bodies.push(JSON.parse(String(init.body)))
        return ok(payment)
      },
    })
    renderRoutes(routes, '/purchasing/payments')

    await user.click(await screen.findByRole('button', { name: 'Record payment' }))
    const dialog = await screen.findByRole('dialog', { name: 'Record supplier payment' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Supplier' }))
    await user.click(await screen.findByRole('option', { name: /Local Mills/ }))

    const first = await within(dialog).findByLabelText('Amount for GRN-000001')
    expect(billQueries[0]).toMatchObject({ supplier_id: 'sup-1', status: 'open' })
    expect(within(dialog).getByText('30 days overdue')).toBeInTheDocument()
    expect(within(dialog).getByText(/Advance with this supplier/)).toHaveTextContent('BDT 75.00')
    expect(within(dialog).getByRole('link', { name: 'Apply advance to bills' })).toHaveAttribute('href', '/suppliers/sup-1?tab=bills')

    await user.type(within(dialog).getByLabelText(/^Amount \(/), '500')
    await user.click(within(dialog).getByRole('button', { name: 'Pay oldest first' }))
    const second = within(dialog).getByLabelText('Amount for GRN-000002')
    expect(first).toHaveValue('300.00')
    expect(second).toHaveValue('150.00')
    expect(within(dialog).getByTestId('unapplied')).toHaveTextContent('BDT 50.00')
    expect(within(dialog).getByText('Advance (not applied to a bill)')).toBeInTheDocument()

    // More than is open on a bill, or more than the payment, is caught before posting.
    await user.clear(second)
    await user.type(second, '160')
    expect(within(dialog).getByText('More than is open on this bill.')).toBeInTheDocument()
    await user.clear(second)
    await user.type(second, '150')
    await user.clear(first)
    await user.type(first, '300.01')
    expect(within(dialog).getByText('More than is open on this bill.')).toBeInTheDocument()
    await user.clear(first)
    await user.type(first, '100')
    await user.clear(within(dialog).getByLabelText(/^Amount \(/))
    await user.type(within(dialog).getByLabelText(/^Amount \(/), '200')
    await user.clear(first)
    await user.type(first, '60')
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The bills add up to more than the amount.')
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    expect(bodies).toHaveLength(0)

    await user.clear(first)
    await user.type(first, '40')
    expect(within(dialog).getByTestId('unapplied')).toHaveTextContent('BDT 10.00')
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toMatchObject({
      supplier_id: 'sup-1', amount: '200', auto_allocate: false,
      allocations: [{ debit_type: 'goods_receipt', debit_id: 'gr-1', amount: '40' }, { debit_type: 'goods_receipt', debit_id: 'gr-2', amount: '150' }],
    })
  })

  it('without amounts leaves the bills to the server (oldest first), or keeps it all as an advance', async () => {
    const user = userEvent.setup()
    const bodies: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers': suppliersPage,
      'GET /purchasing/payments': paged([]),
      'GET /purchasing/supplier-bills': paged(millsBills()),
      'GET /purchasing/suppliers/sup-1/allocations': ok({ credits: [], unallocated_total: '0.00' }),
      'POST /purchasing/payments': (init) => {
        bodies.push(JSON.parse(String(init.body)))
        return ok(payment)
      },
    })
    renderRoutes(routes, '/purchasing/payments')

    for (const advance of [false, true]) {
      await user.click(await screen.findByRole('button', { name: 'Record payment' }))
      const dialog = await screen.findByRole('dialog', { name: 'Record supplier payment' })
      await user.click(within(dialog).getByRole('combobox', { name: 'Supplier' }))
      await user.click(await screen.findByRole('option', { name: /Local Mills/ }))
      expect(await within(dialog).findByText('Leave the boxes empty to pay the oldest bills first.')).toBeInTheDocument()
      expect(within(dialog).queryByText(/Advance with this supplier/)).not.toBeInTheDocument()
      if (advance) await user.click(within(dialog).getByRole('checkbox', { name: 'Keep it all as an advance' }))
      await user.type(within(dialog).getByLabelText(/^Amount \(/), '90')
      await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    }
    expect(bodies[0]).not.toHaveProperty('allocations')
    expect(bodies[0]).not.toHaveProperty('auto_allocate')
    expect(bodies[1]).toMatchObject({ auto_allocate: false, allocations: [] })
  })
})

describe('Bills to pay (SC4a)', () => {
  it('filters by due, supplier and branch, and pays selected bills of one supplier', async () => {
    const user = userEvent.setup()
    const queries: Record<string, string>[] = []
    let body: Record<string, unknown> | undefined
    const other = bill({ id: 'gr-7', number: 'GRN-000007', supplier: { id: drinks.id, name: drinks.name }, open: '80.00', amount: '80.00', days_overdue: 3 })
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers': suppliersPage,
      'GET /purchasing/supplier-bills': (_init, url) => {
        const q = Object.fromEntries(url.searchParams)
        if (!q.supplier_id || q.page) queries.push(q)
        if (q.status === 'paid') return paged([bill({ id: 'gr-0', number: 'GRN-000000', status: 'paid', paid: '300.00', open: '0.00', days_overdue: 0 })])
        return paged(q.supplier_id === 'sup-1' ? millsBills() : [...millsBills(), other])
      },
      'GET /purchasing/suppliers/sup-1/allocations': ok({ credits: [], unallocated_total: '0.00' }),
      'POST /purchasing/payments': (init) => {
        body = JSON.parse(String(init.body))
        return ok(payment)
      },
    })
    renderRoutes(routes, '/purchasing/bills')

    const table = await screen.findByRole('table')
    expect(queries[0]).toMatchObject({ status: 'open', due: 'all', page: '1' })
    expect(within(table).getByText('GRN-000001').closest('tr')).toHaveTextContent('Unpaid')
    expect(within(table).getByText('GRN-000002').closest('tr')).toHaveTextContent('Partly paid')
    expect(within(table).getByText('GRN-000001')).toHaveAttribute('href', '/purchasing/receipts/gr-1')
    expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled()

    await user.click(screen.getByRole('tab', { name: 'Overdue' }))
    await waitFor(() => expect(queries.at(-1)).toMatchObject({ status: 'open', due: 'overdue' }))
    await user.click(screen.getByRole('tab', { name: 'Due this week' }))
    await waitFor(() => expect(queries.at(-1)).toMatchObject({ status: 'open', due: 'this_week' }))
    await user.click(screen.getByRole('combobox', { name: 'Branch' }))
    await user.click(await screen.findByRole('option', { name: 'North' }))
    await waitFor(() => expect(queries.at(-1)).toMatchObject({ due: 'this_week', branch_id: 'b-2' }))
    await user.click(screen.getByRole('tab', { name: 'Paid' }))
    expect(await screen.findByText('GRN-000000')).toBeInTheDocument()
    expect(queries.at(-1)).toMatchObject({ status: 'paid' })
    expect(screen.queryByRole('checkbox', { name: 'Select GRN-000000' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'All open' }))

    // Bills of two suppliers cannot be paid together.
    await user.click(await screen.findByRole('checkbox', { name: 'Select GRN-000001' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select GRN-000007' }))
    expect(screen.getByText('Pick bills of one supplier to pay them together.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pay selected' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Select GRN-000007' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select GRN-000002' }))
    expect(screen.getByText(/2 bills selected/)).toHaveTextContent('BDT 450.00')

    await user.click(screen.getByRole('button', { name: 'Pay selected' }))
    const dialog = await screen.findByRole('dialog', { name: 'Record supplier payment' })
    expect(within(dialog).getByLabelText(/^Amount \(/)).toHaveValue('450.00')
    expect(within(dialog).getByRole('combobox', { name: 'Supplier' })).toHaveTextContent('Local Mills')
    expect(await within(dialog).findByLabelText('Amount for GRN-000001')).toHaveValue('300.00')
    expect(within(dialog).getByLabelText('Amount for GRN-000002')).toHaveValue('150.00')
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect(body).toBeDefined())
    expect(body).toMatchObject({
      supplier_id: 'sup-1', amount: '450.00', auto_allocate: false,
      allocations: [{ debit_type: 'goods_receipt', debit_id: 'gr-1', amount: '300.00' }, { debit_type: 'goods_receipt', debit_id: 'gr-2', amount: '150.00' }],
    })
  })

  it('shows no checkboxes without purchases.pay', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['purchases.view', 'suppliers.view'] })),
      'GET /suppliers': suppliersPage,
      'GET /purchasing/supplier-bills': paged(millsBills()),
    })
    renderRoutes(routes, '/purchasing/bills')
    expect(await screen.findByText('GRN-000001')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Bills to pay' })).toBeInTheDocument()
  })
})

describe('Supplier page → Bills & advance (SC4a)', () => {
  const supplier = { ...mills, contact_person: null, email: null, phone: null, address: null, tax_number: null, payment_terms_days: 30, opening_balance: '0.00', notes: null, is_active: true, archived_at: null }

  it('applies an advance to bills oldest first, and unapplies an allocation', async () => {
    const user = userEvent.setup()
    let applied: { body: unknown; key: string | null } | undefined
    let unapplied = false
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers/sup-1': ok(supplier),
      'GET /purchasing/supplier-bills': paged(millsBills()),
      'GET /purchasing/suppliers/sup-1/allocations': ok(credits()),
      'POST /purchasing/suppliers/sup-1/allocations': (init) => {
        applied = { body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') }
        return ok({ ok: true })
      },
      'DELETE /purchasing/supplier-allocations/al-1': () => {
        unapplied = true
        return { status: 204 }
      },
    })
    renderRoutes(routes, '/suppliers/sup-1?tab=bills')

    expect(await screen.findByRole('tab', { name: 'Bills & advance', selected: true })).toBeInTheDocument()
    const openBills = await screen.findByRole('table', { name: 'Open bills' })
    expect(within(openBills).getByText('30 days overdue')).toBeInTheDocument()
    const advance = await screen.findByRole('list', { name: 'Unapplied credit' })
    expect(within(advance).getAllByRole('listitem')).toHaveLength(1)
    expect(advance).toHaveTextContent('Payment SPAY-000003')
    expect(advance).toHaveTextContent('BDT 75.00 unapplied')

    await user.click(within(advance).getByRole('button', { name: 'Apply Payment SPAY-000003' }))
    const dialog = await screen.findByRole('dialog', { name: 'Apply credit to bills' })
    const apply = within(dialog).getByRole('button', { name: 'Apply' })
    expect(apply).toBeDisabled()
    await user.click(await within(dialog).findByRole('button', { name: 'Apply oldest first' }))
    expect(within(dialog).getByLabelText('Amount for GRN-000001')).toHaveValue('75.00')
    expect(within(dialog).getByLabelText('Amount for GRN-000002')).toHaveValue('')
    await user.type(within(dialog).getByLabelText('Amount for GRN-000002'), '1')
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The bills add up to more than the amount.')
    expect(apply).toBeDisabled()
    await user.clear(within(dialog).getByLabelText('Amount for GRN-000002'))
    await user.click(apply)
    await waitFor(() => expect(applied).toBeDefined())
    expect(applied?.body).toEqual({ credit_type: 'payment', credit_id: 'pay-3', allocations: [{ debit_type: 'goods_receipt', debit_id: 'gr-1', amount: '75.00' }] })
    expect(applied?.key).toMatch(/^[0-9a-f-]{36}$/)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const allocations = screen.getByRole('table', { name: 'Applied credit' })
    await user.click(within(allocations).getByRole('button', { name: 'Unapply Payment SPAY-000003 from GRN-000002' }))
    await waitFor(() => expect(unapplied).toBe(true))
  })

  it('shows the server refusal inside the apply dialog', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers/sup-1': ok(supplier),
      'GET /purchasing/supplier-bills': paged(millsBills()),
      'GET /purchasing/suppliers/sup-1/allocations': ok(credits()),
      'POST /purchasing/suppliers/sup-1/allocations': fail(422, 'VALIDATION_FAILED', 'Invalid', { 'allocations.0.amount': ['More than is open on GRN-000001.'] }),
    })
    renderRoutes(routes, '/suppliers/sup-1?tab=bills')
    await user.click(await screen.findByRole('button', { name: 'Apply credit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Apply credit to bills' })
    await user.click(await within(dialog).findByRole('button', { name: 'Apply oldest first' }))
    await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('More than is open on GRN-000001.')
  })
})

describe('Goods receipt — payment status (SC4a)', () => {
  const receipt = (overrides: Record<string, unknown> = {}) => ({
    id: 'gr-1', number: 'GRN-000001', purchase_order_id: null, supplier: mills, store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, currency: 'BDT',
    subtotal: '300.00', tax_total: '0.00', total: '300.00', payable_total: '300.00', notes: null, created_at: '2026-10-01T00:00:00Z',
    supplier_invoice_number: 'LM-1', invoice_date: '2026-10-01', due_date: '2026-10-31', lines: [],
    paid: '120.00', open: '180.00', payment_status: 'partly_paid',
    allocations: [
      { credit_type: 'payment', credit_id: 'pay-3', number: 'SPAY-000003', date: '2026-10-05', amount: '100.00' },
      { credit_type: 'purchase_return', credit_id: 'prn-1', number: 'PRN-000001', date: '2026-10-06', amount: '20.00' },
    ],
    ...overrides,
  })

  it('shows Partly paid with what paid it, and "Pay this bill" pre-fills the payment', async () => {
    const user = userEvent.setup()
    let body: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /suppliers': suppliersPage,
      'GET /purchasing/receipts/gr-1': ok(receipt()),
      'GET /purchasing/supplier-bills': paged([bill({ open: '180.00', paid: '120.00', status: 'partly_paid' })]),
      'GET /purchasing/suppliers/sup-1/allocations': ok({ credits: [], unallocated_total: '0.00' }),
      'POST /purchasing/payments': (init) => {
        body = JSON.parse(String(init.body))
        return ok(payment)
      },
    })
    renderRoutes(routes, '/purchasing/receipts/gr-1')

    expect(await screen.findByText('Partly paid')).toBeInTheDocument()
    const applied = screen.getByRole('table', { name: 'Applied payments and returns' })
    expect(within(applied).getByText('SPAY-000003').closest('tr')).toHaveTextContent('100.00')
    expect(within(applied).getByText('PRN-000001').closest('tr')).toHaveTextContent('Return')
    expect(screen.getByText('BDT 180.00')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Pay this bill' }))
    const dialog = await screen.findByRole('dialog', { name: 'Record supplier payment' })
    expect(within(dialog).getByLabelText(/^Amount \(/)).toHaveValue('180.00')
    expect(await within(dialog).findByLabelText('Amount for GRN-000001')).toHaveValue('180.00')
    await user.click(within(dialog).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect(body).toMatchObject({ amount: '180.00', allocations: [{ debit_type: 'goods_receipt', debit_id: 'gr-1', amount: '180.00' }] }))
  })

  it('a paid bill has no Pay button; an older response shows no status', async () => {
    mockApi({ 'GET /auth/me': ok(stockManager()), 'GET /purchasing/receipts/gr-1': ok(receipt({ paid: '300.00', open: '0.00', payment_status: 'paid' })) })
    const { unmount } = renderRoutes(routes, '/purchasing/receipts/gr-1')
    expect((await screen.findAllByText('Paid')).some((e) => e.dataset.slot === 'badge')).toBe(true)
    expect(screen.queryByRole('button', { name: 'Pay this bill' })).not.toBeInTheDocument()
    unmount()

    mockApi({ 'GET /auth/me': ok(stockManager()), 'GET /purchasing/receipts/gr-1': ok(receipt({ paid: undefined, open: undefined, payment_status: undefined, allocations: undefined })) })
    renderRoutes(routes, '/purchasing/receipts/gr-1')
    expect(await screen.findByRole('heading', { name: 'GRN-000001' })).toBeInTheDocument()
    expect(screen.queryByText('Unpaid')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pay this bill' })).not.toBeInTheDocument()
  })
})

describe('Alerts → Supplier bills due (SC4a)', () => {
  const organization: Organization = {
    id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', legal_name: null, tax_number: null, email: null, phone: null, address: null,
    base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', settings: {},
  }
  const settings = (): AlertSettings => ({
    daily_summary: true, daily_summary_hour: 21, expiry_alert_days: 30, register_open_hours: 14, due_reminders: 'off', due_reminder_min: '100.00', due_reminder_weekday: 6,
    supplier_bills_due: true, supplier_bills_days_ahead: 3,
  })

  it('turns the alert off and changes the days ahead (1–14)', async () => {
    document.cookie = 'XSRF-TOKEN=t'
    const user = userEvent.setup()
    const patches: Partial<AlertSettings>[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /organization': ok(organization),
      'GET /settings/alerts': ok(settings()),
      'PATCH /settings/alerts': (init) => {
        const patch = JSON.parse(String(init.body)) as Partial<AlertSettings>
        patches.push(patch)
        return ok({ ...settings(), ...patch })
      },
    })
    renderRoutes(routes, '/organization')

    const toggle = await screen.findByRole('switch', { name: 'Supplier bills due' })
    expect(toggle).toBeChecked()
    const days = screen.getByLabelText('Bills due within (days)')
    expect(days).toHaveValue('3')
    await user.clear(days)
    await user.type(days, '15')
    await user.click(screen.getByRole('button', { name: 'Save alerts' }))
    expect(await screen.findByText('Whole days, 1–14.')).toBeInTheDocument()
    expect(patches).toHaveLength(0)

    await user.clear(days)
    await user.type(days, '7')
    await user.click(toggle)
    await user.click(screen.getByRole('button', { name: 'Save alerts' }))
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({ supplier_bills_due: false, supplier_bills_days_ahead: 7 })
  })
})

describe('Reports → payables aging (SC4a)', () => {
  const money = (key: string, label: string) => ({ key, label, type: 'money', cost_sensitive: false, sortable: true })
  const payablesAging = {
    key: 'payables_aging', title: 'Payables aging', description: 'What you owe each supplier by days past the due date.', group: 'purchasing', group_label: 'Purchasing',
    permission: 'reports.financial', financial: true, time_based: false, granularity: null, max_range_days: null,
    params: [{ name: 'as_of', label: 'As of', type: 'date', required: false }, { name: 'branch_id', label: 'Branch', type: 'entity', required: false, entity: 'branch' }],
    columns: [
      { key: 'supplier', label: 'Supplier', type: 'text', cost_sensitive: false, sortable: true },
      money('not_due', 'Not due yet'), money('days_1_30', '1–30 days'), money('days_31_60', '31–60 days'), money('days_61_90', '61–90 days'), money('days_over_90', 'Over 90 days'),
      money('open_total', 'Open bills'), money('advance', 'Advance'), money('net', 'Net owed'),
    ],
    default_sort: '-net', totals: true, paginated: true, omitted_columns: [],
  }

  it('is listed under Purchasing and runs in the standard report page', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(reportViewer(['reports.financial'])),
      'GET /reports': ok([...registry(), payablesAging]),
      'GET /reports/payables_aging': ok(
        [{ supplier_id: 'sup-1', supplier: 'Local Mills', not_due: '150.00', days_1_30: '300.00', days_31_60: '0.00', days_61_90: '0.00', days_over_90: '0.00', open_total: '450.00', advance: '75.00', net: '375.00' }],
        runMeta({ totals: { not_due: '150.00', days_1_30: '300.00', days_31_60: '0.00', days_61_90: '0.00', days_over_90: '0.00', open_total: '450.00', advance: '75.00', net: '375.00' }, params: { as_of: '2026-11-30' }, pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
      ),
    })
    renderRoutes(routes, '/reports')

    const purchasing = await screen.findByRole('region', { name: 'Purchasing' })
    await user.click(within(purchasing).getByRole('link', { name: /Payables aging/ }))
    const table = await screen.findByRole('table', { name: 'Payables aging' })
    const row = within(table).getByRole('row', { name: /Local Mills/ })
    expect(row).toHaveTextContent('300.00')
    expect(row).toHaveTextContent('375.00')
    expect(within(table).getByRole('columnheader', { name: /Net owed/ })).toBeInTheDocument()
  })
})
