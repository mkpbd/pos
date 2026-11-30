import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { draftTotals, flattenAccounts, sourceLabel, sourceLink, type Account } from '@/features/accounting/api'
import { useSessionStore } from '@/stores/session-store'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const accountant = () => makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view', 'sales.view'] })
const viewer = () => makeCurrentUser({ permissions: ['accounting.view', 'branches.view'] })
const detail = (extra: Record<string, unknown>) => ({
  id: 'j-0', number: 'JV-000000', date: '2026-11-28', memo: '', kind: 'manual', branch_id: null, source: null, reverses_journal_id: null, reversed_by_number: null,
  total: '0.00', created_at: '2026-11-28T10:00:00Z', reverses: null, reversed_by: null, can_reverse: false, created_by: 'Rahim Uddin', lines: [], ...extra,
})
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

const account = (code: string, name: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({
  id: `a-${code}`, code, name, type, parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], ...extra,
})
const system = (key: string) => ({ system_key: key, is_system: true })

const CHART: Account[] = [
  account('1010', 'Cash in hand', 'asset', { ...system('cash'), balance: '15000.00', total_balance: '15000.00' }),
  account('2010', 'Trade payables (suppliers)', 'liability', { ...system('payables'), balance: '4000.00', total_balance: '4000.00' }),
  account('3020', 'Opening balance equity', 'equity', system('opening_equity')),
  account('6010', 'Operating expenses', 'expense', {
    ...system('expenses'),
    balance: '0.00',
    total_balance: '2500.00',
    children: [account('6011', 'Rent', 'expense', { parent_id: 'a-6010', balance: '2500.00' })],
  }),
]

describe('accounting helpers', () => {
  it('orders the account tree parents first, children indented under them', () => {
    const rows = flattenAccounts([account('6011', 'Rent', 'expense', { parent_id: 'a-6010' }), account('6010', 'Operating expenses', 'expense'), account('1010', 'Cash', 'asset')])
    expect(rows.map((r) => [r.code, r.depth])).toEqual([['1010', 0], ['6010', 0], ['6011', 1]])
    expect(flattenAccounts(CHART).map((r) => r.code)).toEqual(['1010', '2010', '3020', '6010', '6011'])
  })

  it('balances a draft journal exactly, without floats', () => {
    const line = (debit: string, credit: string) => ({ accountId: 'a', debit, credit, description: '' })
    expect(draftTotals([line('0.10', ''), line('0.20', ''), line('', '0.30')])).toMatchObject({ debit: '0.30', credit: '0.30', balanced: true, ready: true })
    expect(draftTotals([line('100', ''), line('', '99.99')])).toMatchObject({ balanced: false, ready: false, difference: '0.01' })
    // Both sides on one line, or neither, is not a valid line.
    expect(draftTotals([line('5', '5'), line('', '')]).ready).toBe(false)
    expect(draftTotals([line('5', ''), { ...line('', '5'), accountId: '' }]).invalid).toBe(true)
    expect(draftTotals([line('5.001', ''), line('', '5.001')]).invalid).toBe(true)
  })

  it('labels and links the ACC1b source documents', () => {
    expect(sourceLabel('store_credit_top_up')).toBe('Store credit advance')
    expect(sourceLabel('cod_remittance')).toBe('COD remittance')
    expect(sourceLabel('register_close')).toBe('Register close')
    expect(sourceLink('web_order', 'o1')).toEqual({ to: '/web-orders/o1', permission: 'web_orders.view' })
    expect(sourceLink('web_order_return', 'r1')).toEqual({ to: '/web-returns/r1', permission: 'web_orders.view' })
    expect(sourceLink('landed_cost_voucher', 'v1')).toEqual({ to: '/purchasing/landed-costs/v1', permission: 'purchases.view' })
    expect(sourceLink('purchase_return', 'pr-1')).toEqual({ to: '/purchasing/returns/pr-1', permission: 'purchases.view' })
    expect(sourceLink('gift_card_void', 'g1')).toEqual({ to: '/gift-cards', permission: 'gift_cards.view' })
    expect(sourceLink('store_credit_adjustment', 'e1')).toEqual({ to: '/customers', permission: 'customers.view' })
    expect(sourceLink('register_close', 's1')).toEqual({ to: '/cash-registers/sessions/s1', permission: 'cash_registers.view' })
    expect(sourceLink('cash_out', 'p1')).toEqual({ to: '/cash-registers/sessions', permission: 'cash_registers.view' })
  })
})

describe('accounting pages', () => {
  beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

  it('shows the Accounting entry only with accounting.view, and hides the manage tabs from viewers', async () => {
    mockApi({ 'GET /auth/me': ok(viewer()), 'GET /accounting/accounts': ok(CHART) })
    renderRoutes(routes, '/accounting')

    const nav = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Accounting' })).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Accounting sections' })
    expect(within(tabs).getByRole('link', { name: 'Journals' })).toBeInTheDocument()
    expect(within(tabs).queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
    expect(within(tabs).queryByRole('link', { name: 'Opening balances' })).not.toBeInTheDocument()
    expect(await screen.findByTestId('account-1010')).toHaveTextContent('BDT 15,000.00')
    expect(screen.queryByRole('button', { name: 'New account' })).not.toBeInTheDocument()
  })

  it('keeps the Accounting entry out of the sidebar without the permission', async () => {
    mockApi({ 'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'expenses.view'] })), 'GET /expense-categories': ok([]), 'GET /expenses': paged([]) })
    renderRoutes(routes, '/expenses')

    const nav = await screen.findByRole('navigation', { name: 'Main' })
    expect(within(nav).queryByRole('link', { name: 'Accounting' })).not.toBeInTheDocument()
  })

  it('lists the chart as a tree and edits a system account without retyping it', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'PATCH /accounting/accounts/a-1010': (init) => {
        bodies.push(JSON.parse(String(init.body)))
        return ok({ ...CHART[0], name: 'Cash at shop' })
      },
    })
    renderRoutes(routes, '/accounting')

    const rent = await screen.findByTestId('account-6011')
    expect(within(rent).getByRole('link', { name: 'Rent' })).toHaveAttribute('href', '/accounting/ledger?account=a-6011')
    expect(within(screen.getByTestId('account-1010')).getByText('System')).toBeInTheDocument()
    expect(within(rent).queryByText('System')).not.toBeInTheDocument()
    // System accounts cannot be deleted; others can (the server checks they were never used).
    expect(screen.queryByRole('button', { name: 'Delete 1010 Cash in hand' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete 6011 Rent' })).toBeInTheDocument()
    // A parent shows its total including sub-accounts.
    expect(screen.getByTestId('account-6010')).toHaveTextContent('BDT 2,500.00')

    await user.click(screen.getByRole('button', { name: 'Edit 1010 Cash in hand' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('combobox', { name: 'Account type' })).toBeDisabled()
    expect(within(dialog).queryByRole('switch', { name: 'Active' })).not.toBeInTheDocument()
    const name = within(dialog).getByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Cash at shop')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(bodies[0]).toEqual({ code: '1010', name: 'Cash at shop', parent_id: null })
  })

  it('posts a manual journal only once debits equal credits', async () => {
    const user = userEvent.setup()
    const requests: { body: unknown; key: string | null }[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'POST /accounting/journals': (init) => {
        requests.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') })
        return { status: 201, body: { success: true, data: { id: 'j-9', number: 'JV-000009' }, meta: {} } }
      },
      'GET /accounting/journals/j-9': ok(detail({ id: 'j-9', number: 'JV-000009', memo: 'Rent for November', kind: 'manual', can_reverse: true })),
    })
    const { router } = renderRoutes(routes, '/accounting/journals/new')

    const post = await screen.findByRole('button', { name: 'Post journal' })
    await user.type(screen.getByLabelText('Memo'), 'Rent for November')
    await user.click(screen.getByRole('combobox', { name: 'Account of line 1' }))
    await user.click(await screen.findByRole('option', { name: '6011 Rent' }))
    await user.type(screen.getByLabelText('Debit of line 1'), '2500')
    await user.click(screen.getByRole('combobox', { name: 'Account of line 2' }))
    await user.click(await screen.findByRole('option', { name: '1010 Cash in hand' }))
    await user.type(screen.getByLabelText('Credit of line 2'), '2499.5')

    expect(screen.getByRole('status', { name: 'Journal balance' })).toHaveTextContent('Out of balance by 0.50')
    expect(post).toBeDisabled()

    await user.clear(screen.getByLabelText('Credit of line 2'))
    await user.type(screen.getByLabelText('Credit of line 2'), '2500.00')
    expect(screen.getByRole('status', { name: 'Journal balance' })).toHaveTextContent('Balanced')
    expect(screen.getByTestId('total-debit')).toHaveTextContent('BDT 2,500.00')
    expect(post).toBeEnabled()
    await user.click(post)

    await waitFor(() => expect(router.state.location.pathname).toBe('/accounting/journals/j-9'))
    expect(requests[0]?.key).toBeTruthy()
    expect(requests[0]?.body).toEqual({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      memo: 'Rent for November',
      branch_id: 'b-1',
      lines: [
        { account_id: 'a-6011', debit: '2500', description: null },
        { account_id: 'a-1010', credit: '2500.00', description: null },
      ],
    })
  })

  it('shows a journal with its source document, and reverses a manual one', async () => {
    const user = userEvent.setup()
    const reversals: { body: unknown; key: string | null }[] = []
    const lines = [
      { id: 'l-1', account: { id: 'a-1010', code: '1010', name: 'Cash in hand', type: 'asset' }, branch_id: 'b-1', debit: '1150.00', credit: '0.00', description: null, party: null },
      { id: 'l-2', account: { id: 'a-4010', code: '4010', name: 'Sales', type: 'income' }, branch_id: 'b-1', debit: '0.00', credit: '1000.00', description: null, party: { type: 'customer', id: 'c-1', name: 'Karim Traders' } },
      { id: 'l-3', account: { id: 'a-2100', code: '2100', name: 'VAT payable (output)', type: 'liability' }, branch_id: 'b-1', debit: '0.00', credit: '150.00', description: null, party: null },
    ]
    const base = { branch_id: 'b-1', total: '1150.00', lines }
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/journals/j-1': ok(detail({ ...base, id: 'j-1', number: 'JV-000001', memo: 'Sale S-0001', source: { type: 'sale', id: 's-1', number: 'S-0001' }, kind: 'post', created_by: null })),
      'GET /accounting/journals/j-2': ok(detail({ ...base, id: 'j-2', number: 'JV-000002', memo: 'Correction', kind: 'manual', can_reverse: true })),
      'POST /accounting/journals/j-2/reverse': (init) => {
        reversals.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') })
        return { status: 201, body: { success: true, data: detail({ ...base, id: 'j-3', number: 'JV-000003', kind: 'reversal' }), meta: {} } }
      },
      'GET /accounting/journals/j-3': ok(detail({ ...base, id: 'j-3', number: 'JV-000003', memo: 'Reversal', kind: 'reversal', reverses_journal_id: 'j-2', reverses: { id: 'j-2', number: 'JV-000002' } })),
    })
    const { router } = renderRoutes(routes, '/accounting/journals/j-1')

    expect(await screen.findByRole('link', { name: 'Sale S-0001' })).toHaveAttribute('href', '/sales/s-1')
    const table = screen.getByRole('table', { name: 'Journal lines' })
    expect(within(table).getAllByText('1,150.00')).toHaveLength(3)
    expect(within(table).getByText('Karim Traders')).toBeInTheDocument()
    expect(screen.getByText('Automatic posting')).toBeInTheDocument()
    // Automatic journals are corrected by re-posting, never reversed by hand.
    expect(screen.queryByRole('button', { name: 'Reverse' })).not.toBeInTheDocument()

    await router.navigate('/accounting/journals/j-2')
    await user.click(await screen.findByRole('button', { name: 'Reverse' }))
    const dialog = await screen.findByRole('dialog', { name: 'Reverse JV-000002?' })
    await user.click(within(dialog).getByRole('button', { name: 'Reverse' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/accounting/journals/j-3'))
    expect(reversals[0]?.body).toEqual({ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
    expect(reversals[0]?.key).toBeTruthy()
    expect(await screen.findByRole('link', { name: 'JV-000002' })).toHaveAttribute('href', '/accounting/journals/j-2')
  })

  it('shows the account ledger with opening, running and closing balances', async () => {
    let query: URLSearchParams | null = null
    mockApi({
      'GET /auth/me': ok(viewer()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/ledger/a-1010': (_init, url) => {
        query = url.searchParams
        return ok({
          account: { id: 'a-1010', code: '1010', name: 'Cash in hand', type: 'asset', system_key: 'cash' },
          date_from: '2026-11-01',
          date_to: '2026-11-28',
          opening_balance: '1000.00',
          lines: [
            { id: 'l-1', journal: { id: 'j-1', number: 'JV-000001', kind: 'post' }, date: '2026-11-02', memo: 'Sale', description: null, source: { type: 'sale', id: 's-1', number: 'S-0001' }, branch_id: 'b-1', party: null, debit: '1150.00', credit: '0.00', balance: '2150.00' },
            { id: 'l-2', journal: { id: 'j-2', number: 'JV-000002', kind: 'post' }, date: '2026-11-03', memo: 'Rent', description: null, source: { type: 'expense', id: 'e-1', number: 'EXP-000001' }, branch_id: 'b-1', party: null, debit: '0.00', credit: '500.00', balance: '1650.00' },
          ],
          total_debit: '1150.00',
          total_credit: '500.00',
          closing_balance: '1650.00',
        })
      },
    })
    renderRoutes(routes, '/accounting/ledger?account=a-1010')

    const table = await screen.findByRole('table', { name: 'Ledger of 1010 Cash in hand' })
    expect(screen.getByTestId('ledger-opening')).toHaveTextContent('1,000.00')
    expect(within(table).getByText('2,150.00')).toBeInTheDocument()
    expect(screen.getByTestId('ledger-closing')).toHaveTextContent('BDT 1,650.00')
    expect(within(table).getByRole('link', { name: 'JV-000002' })).toHaveAttribute('href', '/accounting/journals/j-2')
    expect(within(table).getByText('Expense EXP-000001')).toBeInTheDocument()
    expect(screen.getByTestId('ledger-total-credit')).toHaveTextContent('500.00')
    expect(query!.get('date_from')).toMatch(/^\d{4}-\d{2}-01$/)
    expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled()
  })

  it('previews the balancing entry and posts opening balances', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/opening-balances': ok(null),
      'POST /accounting/opening-balances': (init) => {
        bodies.push(JSON.parse(String(init.body)))
        return { status: 201, body: { success: true, data: { id: 'j-5', number: 'JV-000005' }, meta: {} } }
      },
      'GET /accounting/journals/j-5': ok(detail({ id: 'j-5', number: 'JV-000005', memo: 'Opening balances', kind: 'opening' })),
    })
    const { router } = renderRoutes(routes, '/accounting/opening-balances')

    const post = await screen.findByRole('button', { name: 'Post opening balances' })
    // The balancing account is not typed into.
    expect(screen.queryByLabelText('3020 debit')).not.toBeInTheDocument()
    expect(post).toBeDisabled()
    await user.type(screen.getByLabelText('1010 debit'), '15000')
    await user.type(screen.getByLabelText('2010 credit'), '4000')
    expect(screen.getByTestId('opening-balancing')).toHaveTextContent('3020 Opening balance equity is credited BDT 11,000.00.')
    await user.click(post)

    await waitFor(() => expect(router.state.location.pathname).toBe('/accounting/journals/j-5'))
    expect(bodies[0]).toMatchObject({
      branch_id: null,
      lines: [
        { account_id: 'a-1010', debit: '15000' },
        { account_id: 'a-2010', credit: '4000' },
      ],
    })
  })

  it('starts the opening balances from the journal in force', async () => {
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/opening-balances': ok(detail({
        id: 'j-4', number: 'JV-000004', date: '2026-07-01', kind: 'opening', total: '15000.00',
        lines: [
          { id: 'l-1', account: { id: 'a-1010', code: '1010', name: 'Cash in hand' }, branch_id: null, debit: '15000.00', credit: '0.00', description: null, party: null },
          { id: 'l-2', account: { id: 'a-3020', code: '3020', name: 'Opening balance equity' }, branch_id: null, debit: '0.00', credit: '15000.00', description: null, party: null },
        ],
      })),
    })
    renderRoutes(routes, '/accounting/opening-balances')

    expect(await screen.findByLabelText('1010 debit')).toHaveValue('15000.00')
    expect(screen.getByTestId('opening-current')).toHaveTextContent('In force: JV-000004 of 2026-07-01')
    expect(screen.getByTestId('opening-balancing')).toHaveTextContent('3020 Opening balance equity is credited BDT 15,000.00.')
  })

  it('saves the accounting settings and shows the posting status with Re-post', async () => {
    const user = userEvent.setup()
    const patches: unknown[] = []
    const reposts: unknown[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view', 'sales.view'] })),
      'GET /accounting/settings': ok({ fiscal_year_start_month: 7, posting_enabled: true, posted_from: '2026-12-01' }),
      'PATCH /accounting/settings': (init) => {
        patches.push(JSON.parse(String(init.body)))
        return ok({ fiscal_year_start_month: 1, posting_enabled: false, posted_from: '2026-12-01' })
      },
      'GET /accounting/posting-status': ok({
        failures: [{ source_type: 'sale', source_id: 's-7', error: 'No account for method "voucher".', attempts: 3, last_attempt_at: '2026-11-28T09:00:00Z' }],
        unposted_counts: { sale: 2, expense: 0 },
      }),
      'POST /accounting/repost': (init) => {
        reposts.push(JSON.parse(String(init.body)))
        return ok({ queued: true })
      },
    })
    renderRoutes(routes, '/accounting/settings')

    const failures = await screen.findByRole('table', { name: 'Posting failures' })
    expect(within(failures).getByRole('link', { name: 'Sale' })).toHaveAttribute('href', '/sales/s-7')
    expect(within(failures).getByText('No account for method "voucher".')).toBeInTheDocument()
    expect(screen.getByTestId('unposted-counts')).toHaveTextContent('Sale: 2 unposted')
    expect(screen.getByTestId('unposted-counts')).not.toHaveTextContent('Expense')

    await user.click(await screen.findByRole('combobox', { name: 'Financial year starts in' }))
    await user.click(await screen.findByRole('option', { name: 'January' }))
    await user.click(screen.getByRole('switch', { name: 'Post journals automatically' }))
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    await waitFor(() => expect(patches).toEqual([{ fiscal_year_start_month: 1, posting_enabled: false, posted_from: '2026-12-01' }]))

    await user.type(screen.getByLabelText('Re-post from (optional)'), '2026-11-01')
    await user.click(screen.getByRole('button', { name: 'Re-post' }))
    await waitFor(() => expect(reposts).toEqual([{ from: '2026-11-01' }]))
  })
})

const col = (key: string, label: string, type: string) => ({ key, label, type, cost_sensitive: false, sortable: false })
const asOfParams = [{ name: 'as_of', label: 'As of', type: 'date', required: false }, { name: 'branch_id', label: 'Branch', type: 'entity', required: false, entity: 'branch' }]
const bookReport = (key: string, title: string, columns: unknown[], totals: boolean) => ({
  key, title, description: null, group: 'finance', permission: 'accounting.view', max_range_days: null, params: asOfParams, columns, default_sort: null, totals, paginated: false, omitted_columns: [],
})
const REGISTRY = [
  bookReport('trial_balance', 'Trial balance', [col('code', 'Code', 'text'), col('account', 'Account', 'text'), col('type', 'Type', 'text'), col('debit', 'Debit', 'money'), col('credit', 'Credit', 'money')], true),
  bookReport('balance_sheet', 'Balance sheet', [col('code', 'Code', 'text'), col('label', 'Line', 'text'), col('amount', 'Amount', 'money')], false),
]
const bookMeta = (meta: Record<string, unknown>) => ({ pagination: null, params: { as_of: '2026-11-28' }, generated_at: '2026-11-28T06:00:00Z', omitted_columns: [], ...meta })

describe('book reports in the generic report pages', () => {
  // accounting.view alone (e.g. a branch manager) reaches them.
  const bookViewer = () => makeCurrentUser({ permissions: ['accounting.view', 'branches.view'] })

  it('shows the trial balance totals and that debits equal credits', async () => {
    mockApi({
      'GET /auth/me': ok(bookViewer()),
      'GET /reports': ok(REGISTRY),
      'GET /reports/trial_balance': ok([
        { code: '1010', account: 'Cash in hand', type: 'asset', debit: '15000.00', credit: '0.00' },
        { code: '2010', account: 'Trade payables (suppliers)', type: 'liability', debit: '0.00', credit: '4000.00' },
        { code: '3020', account: 'Opening balance equity', type: 'equity', debit: '0.00', credit: '11000.00' },
      ], bookMeta({ totals: { debit: '15000.00', credit: '15000.00' }, balanced: true })),
    })
    renderRoutes(routes, '/reports/trial_balance?as_of=2026-11-28')

    const check = await screen.findByTestId('balance-check')
    expect(check).toHaveTextContent('Debits BDT 15,000.00')
    expect(check).toHaveTextContent('Credits BDT 15,000.00')
    expect(check).toHaveTextContent('Balanced')
    expect(within(screen.getByTestId('report-totals')).getAllByRole('cell').map((c) => c.textContent)).toEqual(expect.arrayContaining(['15,000.00']))
  })

  it('lays the balance sheet out as a statement and states assets = liabilities + equity', async () => {
    mockApi({
      'GET /auth/me': ok(bookViewer()),
      'GET /reports': ok(REGISTRY),
      'GET /reports/balance_sheet': ok([
        { key: 'asset', label: 'Assets', section: 'asset', kind: 'heading', amount: null, level: 0, code: null },
        { key: 'account:a-1010', label: 'Cash in hand', section: 'asset', kind: 'line', amount: '15000.00', level: 1, code: '1010' },
        { key: 'total_asset', label: 'Total assets', section: 'asset', kind: 'subtotal', amount: '15000.00', level: 0, code: null },
        { key: 'liability', label: 'Liabilities', section: 'liability', kind: 'heading', amount: null, level: 0, code: null },
        { key: 'account:a-2010', label: 'Trade payables (suppliers)', section: 'liability', kind: 'line', amount: '4000.00', level: 1, code: '2010' },
        { key: 'total_liability', label: 'Total liabilities', section: 'liability', kind: 'subtotal', amount: '4000.00', level: 0, code: null },
        { key: 'equity', label: 'Equity', section: 'equity', kind: 'heading', amount: null, level: 0, code: null },
        { key: 'account:a-3020', label: 'Opening balance equity', section: 'equity', kind: 'line', amount: '11500.00', level: 1, code: '3020' },
        { key: 'earlier_profit', label: 'Profit of earlier years', section: 'equity', kind: 'line', amount: '0.00', level: 1, code: null },
        { key: 'current_year_profit', label: 'Current-year profit', section: 'equity', kind: 'line', amount: '-500.00', level: 1, code: null },
        { key: 'total_equity', label: 'Total equity', section: 'equity', kind: 'subtotal', amount: '11000.00', level: 0, code: null },
        { key: 'total_liabilities_and_equity', label: 'Total liabilities and equity', section: 'result', kind: 'total', amount: '15000.00', level: 0, code: null },
      ], bookMeta({ totals: null, balanced: true, summary: { total_assets: '15000.00', total_liabilities: '4000.00', total_equity: '11000.00', total_liabilities_and_equity: '15000.00', current_year_profit: '-500.00' } })),
    })
    renderRoutes(routes, '/reports/balance_sheet?as_of=2026-11-28')

    const statement = await screen.findByTestId('pnl-statement')
    expect(within(statement).getByRole('columnheader', { name: /As of/ })).toBeInTheDocument()
    expect(within(statement).getByRole('rowheader', { name: '1010 Cash in hand' })).toBeInTheDocument()
    expect(within(statement).getByRole('row', { name: /Current-year profit/ })).toHaveTextContent('(500.00)')
    expect(within(statement).getByRole('row', { name: /Total liabilities and equity/ })).toHaveAttribute('data-kind', 'total')
    const check = screen.getByTestId('balance-check')
    expect(check).toHaveTextContent('Assets BDT 15,000.00')
    expect(check).toHaveTextContent('Liabilities + equity BDT 15,000.00')
    expect(check).toHaveTextContent('Balanced')
  })

  it('flags a balance sheet that does not balance', async () => {
    mockApi({
      'GET /auth/me': ok(bookViewer()),
      'GET /reports': ok(REGISTRY),
      'GET /reports/balance_sheet': ok([
        { key: 'total_liabilities_and_equity', label: 'Total liabilities and equity', section: 'result', kind: 'total', amount: '14000.00', level: 0, code: null },
      ], bookMeta({ totals: null, balanced: false, summary: { total_assets: '15000.00', total_liabilities_and_equity: '14000.00' } })),
    })
    renderRoutes(routes, '/reports/balance_sheet?as_of=2026-11-28')

    expect(await screen.findByRole('alert')).toHaveTextContent('Out of balance')
  })
})
