import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bookErrors, latestFinished, reconcileErrorText, reconcileFigures, transferErrors, type Account, type Reconciliation, type TransferDraft } from '@/features/accounting/api'
import { captureDownloads, fileResponse } from '@/features/exports/testing'
import { ApiError } from '@/lib/api/client'
import { useSessionStore } from '@/stores/session-store'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

const accountant = () => makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view'] })
const viewer = () => makeCurrentUser({ permissions: ['accounting.view', 'branches.view'] })
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const account = (code: string, name: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({
  id: `a-${code}`, code, name, type, parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], ...extra,
})

const CHART: Account[] = [
  account('1010', 'Cash in hand', 'asset', { system_key: 'cash', is_system: true, is_money: true }),
  account('1040', 'Bank', 'asset', { system_key: 'bank', is_system: true, is_money: true }),
  account('1041', 'City Bank', 'asset', { parent_id: 'a-1040', is_money: true, bank_name: 'City Bank', account_number: '******1234', bank_branch: 'Gulshan' }),
  account('1200', 'Inventory', 'asset', { system_key: 'inventory', is_system: true }),
  account('6010', 'Bank charges', 'expense'),
]

const draft = (patch: Partial<TransferDraft> = {}): TransferDraft => ({ date: '2026-11-28', fromId: 'a-1010', toId: 'a-1041', amount: '5000', branchId: null, memo: 'Deposit', feeAmount: '', feeAccountId: '', ...patch })

const rec = (extra: Partial<Reconciliation> & Record<string, unknown> = {}) => ({
  id: 'r-1', account: { id: 'a-1041', code: '1041', name: 'City Bank' }, statement_date: '2026-11-30', statement_balance: '1300.00',
  status: 'draft', finished_by: null, finished_at: null, ...extra,
})
const line = (id: string, number: string, debit: string, credit: string, ticked = false) => ({
  id, date: '2026-11-10', journal_id: `j-${id}`, journal_number: number, memo: `Line ${id}`, source: null, debit, credit, ticked,
})

describe('ACC2 helpers', () => {
  it('computes cleared balance and difference exactly as lines are ticked', () => {
    const lines = [line('l-1', 'JV-1', '1000.10', '0.00'), line('l-2', 'JV-2', '0.00', '200.20'), line('l-3', 'JV-3', '0.10', '0.00')]
    expect(reconcileFigures('500.00', '1300.00', lines, new Set())).toEqual({ cleared: '500.00', difference: '800.00', balanced: false })
    expect(reconcileFigures('500.00', '1300.00', lines, new Set(['l-1', 'l-2']))).toEqual({ cleared: '1299.90', difference: '0.10', balanced: false })
    expect(reconcileFigures('500.00', '1300.00', lines, new Set(['l-1', 'l-2', 'l-3']))).toMatchObject({ cleared: '1300.00', balanced: true })
    // An overdrawn statement.
    expect(reconcileFigures('0.00', '-200.20', lines, new Set(['l-2']))).toMatchObject({ cleared: '-200.20', balanced: true })
  })

  it('validates a transfer before sending', () => {
    expect(transferErrors(draft())).toEqual({})
    expect(transferErrors(draft({ toId: 'a-1010' }))).toHaveProperty('to_account_id')
    expect(transferErrors(draft({ amount: '0' }))).toHaveProperty('amount')
    expect(transferErrors(draft({ amount: '10.005' }))).toHaveProperty('amount')
    expect(transferErrors(draft({ memo: ' ' }))).toHaveProperty('memo')
    expect(transferErrors(draft({ feeAmount: '15' }))).toEqual({ fee_account_id: 'Choose the expense account the fee goes to.' })
    expect(transferErrors(draft({ feeAmount: '15', feeAccountId: 'a-6010' }))).toEqual({})
  })

  it('reads a PERIOD_LOCKED refusal as a sentence with the lock date', () => {
    expect(bookErrors(new ApiError(422, 'PERIOD_LOCKED', 'Period locked.', { locked_through: '2026-10-31' })).form).toMatch(/^The books are locked through 2026-10-31\./)
    expect(bookErrors(new ApiError(422, 'VALIDATION_FAILED', 'Invalid', { memo: ['Required.'] }))).toEqual({ memo: 'Required.' })
  })

  it('words the reconciliation refusals', () => {
    expect(reconcileErrorText(new ApiError(422, 'RECONCILIATION_NOT_LATEST', 'x'))).toBe('Only the latest finished reconciliation of this account can be undone.')
    expect(reconcileErrorText(new ApiError(409, 'RECONCILIATION_OPEN', 'x'))).toMatch(/already has a reconciliation in progress/)
    expect(reconcileErrorText(new ApiError(422, 'RECONCILIATION_FINISHED', 'x'))).toMatch(/Undo it first/)
    expect(reconcileErrorText(new ApiError(422, 'RECONCILIATION_NOT_BALANCED', 'x'))).toMatch(/difference must be zero/)
    expect(reconcileErrorText(new ApiError(403, 'FORBIDDEN', 'x'))).toMatch(/needs access to all branches/)
  })

  it('picks the latest finished reconciliation of an account', () => {
    const list = [rec({ id: 'r-1', status: 'finished', statement_date: '2026-09-30' }), rec({ id: 'r-2', status: 'finished', statement_date: '2026-10-31' }), rec({ id: 'r-3' })] as Reconciliation[]
    expect(latestFinished(list, 'a-1041')?.id).toBe('r-2')
    expect(latestFinished(list, 'a-1010')).toBeNull()
  })
})

describe('ACC2 pages', () => {
  beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

  it('marks money accounts, masks the number and saves a new bank account', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'POST /accounting/accounts': (init) => {
        bodies.push(JSON.parse(String(init.body)))
        return { status: 201, body: { success: true, data: account('1042', 'Brac Bank', 'asset'), meta: {} } }
      },
    })
    renderRoutes(routes, '/accounting')

    const city = await screen.findByTestId('account-1041')
    expect(within(city).getByText('Money')).toBeInTheDocument()
    expect(screen.getByTestId('account-number-1041')).toHaveTextContent('******1234')
    expect(within(screen.getByTestId('account-1200')).queryByText('Money')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New account' }))
    const dialog = await screen.findByRole('dialog')
    // Expense accounts (the default) cannot hold money.
    expect(within(dialog).queryByRole('switch', { name: /Money account/ })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('combobox', { name: 'Account type' }))
    await user.click(await screen.findByRole('option', { name: 'Asset' }))
    await user.click(within(dialog).getByRole('switch', { name: /Money account/ }))
    await user.type(within(dialog).getByLabelText('Code'), '1042')
    await user.type(within(dialog).getByLabelText('Name'), 'Brac Bank')
    await user.type(within(dialog).getByLabelText('Bank'), 'BRAC Bank')
    await user.type(within(dialog).getByLabelText('Account number'), '1501200099')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({ code: '1042', name: 'Brac Bank', parent_id: null, type: 'asset', is_active: true, is_money: true, bank_name: 'BRAC Bank', bank_branch: null, account_number: '1501200099' })
  })

  it('keeps a default-chart money account a money account', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(accountant()), 'GET /accounting/accounts': ok(CHART) })
    renderRoutes(routes, '/accounting')

    await user.click(await screen.findByRole('button', { name: 'Edit 1040 Bank' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('switch', { name: /Money account/ })).toBeDisabled()
    // The system bank account takes bank details; cash in hand does not.
    expect(within(dialog).getByLabelText('Bank')).toBeInTheDocument()
  })

  it('validates and posts a transfer with a fee, idempotently', async () => {
    const user = userEvent.setup()
    const requests: { body: unknown; key: string | null }[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'POST /accounting/transfers': (init) => {
        requests.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') })
        return { status: 201, body: { success: true, data: { id: 'j-7', number: 'JV-000007' }, meta: {} } }
      },
    })
    renderRoutes(routes, '/accounting')

    await user.click(await screen.findByRole('button', { name: 'Transfer money' }))
    const dialog = await screen.findByRole('dialog', { name: 'Transfer money' })
    // Only money accounts are offered.
    await user.click(within(dialog).getByRole('combobox', { name: 'From account' }))
    expect(screen.queryByRole('option', { name: '1200 Inventory' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('option', { name: '1041 City Bank' }))
    await user.click(within(dialog).getByRole('combobox', { name: 'To account' }))
    await user.click(await screen.findByRole('option', { name: '1041 City Bank' }))
    await user.type(within(dialog).getByLabelText('Amount'), '0')
    await user.click(within(dialog).getByRole('button', { name: 'Transfer' }))
    expect(within(dialog).getByText('Choose a different account from the one the money leaves.')).toBeInTheDocument()
    expect(within(dialog).getByText('Enter an amount above zero (up to 2 decimals).')).toBeInTheDocument()
    expect(requests).toHaveLength(0)

    await user.click(within(dialog).getByRole('combobox', { name: 'To account' }))
    await user.click(await screen.findByRole('option', { name: '1010 Cash in hand' }))
    await user.clear(within(dialog).getByLabelText('Amount'))
    await user.type(within(dialog).getByLabelText('Amount'), '20000')
    await user.type(within(dialog).getByLabelText('Memo'), 'Cash for the till')
    await user.type(within(dialog).getByLabelText('Fee (optional)'), '10')
    await user.click(within(dialog).getByRole('combobox', { name: 'Fee account' }))
    await user.click(await screen.findByRole('option', { name: '6010 Bank charges' }))
    await user.click(within(dialog).getByRole('button', { name: 'Transfer' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(requests[0]?.key).toBeTruthy()
    expect(requests[0]?.body).toEqual({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), from_account_id: 'a-1041', to_account_id: 'a-1010', amount: '20000', branch_id: 'b-1', memo: 'Cash for the till', fee_amount: '10', fee_account_id: 'a-6010',
    })
  })

  it('lists money accounts with their last reconciliation and starts a new one', async () => {
    const user = userEvent.setup()
    const starts: unknown[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/reconciliations': ok([
        rec({ id: 'r-1', status: 'finished', statement_date: '2026-10-31', statement_balance: '500.00' }),
        rec({ id: 'r-0', status: 'finished', statement_date: '2026-09-30', statement_balance: '300.00' }),
      ]),
      'POST /accounting/reconciliations': (init) => {
        starts.push(JSON.parse(String(init.body)))
        return { status: 201, body: { success: true, data: rec({ id: 'r-2', account: { id: 'a-1010', code: '1010', name: 'Cash in hand' } }), meta: {} } }
      },
      'GET /accounting/reconciliations/r-2': ok({ ...rec({ id: 'r-2', account: { id: 'a-1010', code: '1010', name: 'Cash in hand' } }), opening_balance: '0.00', candidates: [], cleared_balance: '0.00', difference: '1300.00', can_undo: false }),
    })
    const { router } = renderRoutes(routes, '/accounting/reconciliations')

    const tabs = await screen.findByRole('navigation', { name: 'Accounting sections' })
    expect(within(tabs).getByRole('link', { name: 'Reconcile' })).toHaveAttribute('href', '/accounting/reconciliations')
    const city = await screen.findByTestId('reconcile-1041')
    expect(within(city).getByRole('link', { name: '2026-10-31' })).toHaveAttribute('href', '/accounting/reconciliations/r-1')
    expect(city).toHaveTextContent('BDT 500.00')
    expect(screen.getByTestId('reconcile-1010')).toHaveTextContent('Never')
    expect(screen.queryByTestId('reconcile-1200')).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Account to reconcile' }))
    await user.click(await screen.findByRole('option', { name: '1010 Cash in hand' }))
    await user.type(screen.getByLabelText('Statement balance'), '1300')
    await user.click(screen.getByRole('button', { name: 'Start' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/accounting/reconciliations/r-2'))
    expect(starts[0]).toEqual({ account_id: 'a-1010', statement_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), statement_balance: '1300' })
  })

  it('updates the figures live while ticking and lets Finish through only at a zero difference', async () => {
    const user = userEvent.setup()
    const puts: unknown[] = []
    const finished: string[] = []
    const detail = {
      ...rec(), opening_balance: '500.00', cleared_balance: '500.00', difference: '800.00', can_undo: false,
      candidates: [line('l-1', 'JV-000011', '1000.00', '0.00'), line('l-2', 'JV-000012', '0.00', '200.00'), line('l-3', 'JV-000013', '0.00', '50.00')],
    }
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/reconciliations': ok([rec()]),
      'GET /accounting/reconciliations/r-1': ok(detail),
      'PUT /accounting/reconciliations/r-1/lines': (init) => {
        puts.push(JSON.parse(String(init.body)))
        return ok(detail)
      },
      'POST /accounting/reconciliations/r-1/finish': () => {
        finished.push('r-1')
        return ok(rec({ status: 'finished' }))
      },
    })
    renderRoutes(routes, '/accounting/reconciliations/r-1')

    const finish = await screen.findByRole('button', { name: 'Finish' })
    expect(screen.getByTestId('rec-opening')).toHaveTextContent('BDT 500.00')
    expect(screen.getByTestId('rec-difference')).toHaveTextContent('BDT 800.00')
    expect(finish).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()

    await user.click(screen.getByRole('checkbox', { name: 'Tick JV-000011 of 2026-11-10' }))
    expect(screen.getByTestId('rec-cleared')).toHaveTextContent('BDT 1,500.00')
    expect(screen.getByTestId('rec-difference')).toHaveTextContent('BDT -200.00')
    expect(finish).toBeDisabled()

    // Money out only: tick all ticks just the payments.
    await user.click(screen.getByRole('combobox', { name: 'Show lines' }))
    await user.click(await screen.findByRole('option', { name: 'Money out' }))
    expect(screen.queryByRole('checkbox', { name: 'Tick JV-000011 of 2026-11-10' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tick all' }))
    expect(screen.getByTestId('rec-difference')).toHaveTextContent('BDT 50.00')
    await user.click(screen.getByRole('checkbox', { name: 'Tick JV-000013 of 2026-11-10' }))
    expect(screen.getByTestId('rec-cleared')).toHaveTextContent('BDT 1,300.00')
    expect(screen.getByTestId('rec-difference')).toHaveTextContent('BDT 0.00')
    expect(screen.getByRole('status', { name: 'Reconciliation figures' })).toHaveTextContent('Matches the statement')
    expect(finish).toBeEnabled()

    // Finish saves the unsaved ticks first.
    await user.click(finish)
    await waitFor(() => expect(finished).toEqual(['r-1']))
    expect(puts).toEqual([{ journal_line_ids: ['l-1', 'l-2'] }])
  })

  it('shows a finished reconciliation read-only, with Undo only on the latest', async () => {
    const user = userEvent.setup()
    const undone: string[] = []
    const finishedDetail = (id: string) => ({
      ...rec({ id, status: 'finished', finished_by: 'Rahim Uddin', finished_at: '2026-11-01T10:00:00Z' }), opening_balance: '500.00', cleared_balance: '1300.00', difference: '0.00', can_undo: id === 'r-2',
      candidates: [line('l-1', 'JV-000011', '800.00', '0.00', true)],
    })
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/reconciliations': ok([rec({ id: 'r-1', status: 'finished', statement_date: '2026-09-30' }), rec({ id: 'r-2', status: 'finished', statement_date: '2026-10-31' })]),
      'GET /accounting/reconciliations/r-1': ok(finishedDetail('r-1')),
      'GET /accounting/reconciliations/r-2': ok(finishedDetail('r-2')),
      'POST /accounting/reconciliations/r-2/undo': () => {
        undone.push('r-2')
        return ok(rec({ id: 'r-2' }))
      },
    })
    const { router } = renderRoutes(routes, '/accounting/reconciliations/r-1')

    expect(await screen.findByText('Finished')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'JV-000011' })).toHaveAttribute('href', '/accounting/journals/j-l-1')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Finish' })).not.toBeInTheDocument()
    expect(screen.getByTestId('rec-difference')).toHaveTextContent('BDT 0.00')
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()

    await router.navigate('/accounting/reconciliations/r-2')
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(undone).toEqual(['r-2']))
  })

  it('tells a branch-limited user that reconciliation needs all branches', async () => {
    mockApi({
      'GET /auth/me': ok(viewer()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/reconciliations': fail(403, 'FORBIDDEN', 'Bank reconciliation covers every branch; it needs access to all branches.'),
    })
    renderRoutes(routes, '/accounting/reconciliations')

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Needs access to all branches')
    expect(within(alert).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })

  it('ticks reconciled lines on a money account ledger and offers a transfer from it', async () => {
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/ledger/a-1041': ok({
        account: { id: 'a-1041', code: '1041', name: 'City Bank', type: 'asset', system_key: null },
        date_from: '2026-11-01', date_to: '2026-11-28', opening_balance: '0.00',
        lines: [
          { id: 'l-1', journal: { id: 'j-1', number: 'JV-000001', kind: 'manual' }, date: '2026-11-02', memo: 'Deposit', description: null, source: null, branch_id: null, debit: '1000.00', credit: '0.00', balance: '1000.00', reconciled: true },
          { id: 'l-2', journal: { id: 'j-2', number: 'JV-000002', kind: 'manual' }, date: '2026-11-03', memo: 'Charges', description: null, source: null, branch_id: null, debit: '0.00', credit: '10.00', balance: '990.00', reconciled: false },
        ],
        total_debit: '1000.00', total_credit: '10.00', closing_balance: '990.00',
      }),
    })
    renderRoutes(routes, '/accounting/ledger?account=a-1041')

    const table = await screen.findByRole('table', { name: 'Ledger of 1041 City Bank' })
    expect(within(table).getByRole('columnheader', { name: 'Reconciled' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('reconciled-l-1')).toHaveTextContent('Reconciled'))
    expect(screen.getByTestId('reconciled-l-2')).toHaveTextContent('')
    expect(screen.getByRole('button', { name: 'Transfer money' })).toBeInTheDocument()
  })

  it('sets and clears the period lock', async () => {
    const user = userEvent.setup()
    const patches: unknown[] = []
    let lockedThrough: string | null = null
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/settings': () => ok({ fiscal_year_start_month: 7, posting_enabled: true, posted_from: null, locked_through: lockedThrough }),
      'PATCH /accounting/settings': (init) => {
        const body = JSON.parse(String(init.body)) as { locked_through: string | null }
        patches.push(body)
        lockedThrough = body.locked_through
        return ok({ fiscal_year_start_month: 7, posting_enabled: true, posted_from: null, locked_through: lockedThrough })
      },
      'GET /accounting/posting-status': ok({ failures: [], unposted_counts: {} }),
    })
    renderRoutes(routes, '/accounting/settings')

    const input = await screen.findByLabelText('Books locked through')
    expect(screen.getByText(/Manual journals can't be dated on or before this day/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled()
    await user.type(input, '2026-10-31')
    await user.click(screen.getByRole('button', { name: 'Lock' }))
    expect(await screen.findByTestId('locked-through')).toHaveTextContent('2026-10-31')

    await user.click(screen.getByRole('button', { name: 'Clear' }))
    await waitFor(() => expect(patches).toEqual([{ locked_through: '2026-10-31' }, { locked_through: null }]))
    expect(await screen.findByText('The books are open: no period is locked.')).toBeInTheDocument()
  })

  it('explains a manual journal refused by the period lock', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'POST /accounting/journals': fail(422, 'PERIOD_LOCKED', 'The period is locked.', { locked_through: '2026-10-31' }),
    })
    renderRoutes(routes, '/accounting/journals/new')

    const post = await screen.findByRole('button', { name: 'Post journal' })
    await user.type(screen.getByLabelText('Memo'), 'Late correction')
    await user.click(screen.getByRole('combobox', { name: 'Account of line 1' }))
    await user.click(await screen.findByRole('option', { name: '6010 Bank charges' }))
    await user.type(screen.getByLabelText('Debit of line 1'), '10')
    await user.click(screen.getByRole('combobox', { name: 'Account of line 2' }))
    await user.click(await screen.findByRole('option', { name: '1010 Cash in hand' }))
    await user.type(screen.getByLabelText('Credit of line 2'), '10')
    await user.click(post)

    expect(await screen.findByRole('alert')).toHaveTextContent('The books are locked through 2026-10-31.')
  })

  it('shows the document date of a journal moved past the lock', async () => {
    mockApi({
      'GET /auth/me': ok(viewer()),
      'GET /accounting/journals/j-1': ok({
        id: 'j-1', number: 'JV-000001', date: '2026-11-01', document_date: '2026-10-20', memo: 'Sale S-0001 (document date 2026-10-20)', kind: 'post', branch_id: null,
        source: { type: 'sale', id: 's-1', number: 'S-0001' }, reverses_journal_id: null, reversed_by_number: null, total: '0.00', created_at: '2026-11-01T00:00:00Z',
        reverses: null, reversed_by: null, can_reverse: false, created_by: null, lines: [],
      }),
    })
    renderRoutes(routes, '/accounting/journals/j-1')

    expect(await screen.findByTestId('journal-document-date')).toHaveTextContent('2026-10-20')
  })

  it('exports the books for the date range and branch from the journals page', async () => {
    const user = userEvent.setup()
    const saved = captureDownloads()
    const exports: URL[] = []
    const api = mockApi({ 'GET /auth/me': ok(viewer()), 'GET /accounting/accounts': ok(CHART), 'GET /accounting/journals': paged([]) })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname !== '/api/v1/accounting/export') return api(input, init)
      exports.push(url)
      return fileResponse('books-tally.xml', 'application/xml')
    }))
    renderRoutes(routes, '/accounting/journals')

    await user.click(await screen.findByRole('combobox', { name: 'Filter by branch' }))
    await user.click(await screen.findByRole('option', { name: 'North' }))
    await user.click(screen.getByRole('button', { name: 'Export books' }))
    expect(await screen.findByRole('menuitem', { name: 'QuickBooks CSV' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'CSV' })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Tally XML' }))

    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]?.filename).toBe('books-tally.xml')
    expect(Object.fromEntries(exports[0]!.searchParams)).toEqual({ format: 'tally', date_from: expect.stringMatching(/^\d{4}-\d{2}-01$/), date_to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), branch_id: 'b-2' })
  })
})
