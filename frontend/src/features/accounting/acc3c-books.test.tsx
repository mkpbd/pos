import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Account, Statement, TrialBalanceRow } from '@/features/accounting/api'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

const accountant = () => makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view'] })

const base = {
  period: { date_from: '2026-07-01', date_to: '2026-12-11' },
  compare: null,
  branch_id: null,
  fiscal_year_start: '2026-07-01',
  checks: [{ key: 'posting_enabled' as const, ok: true }],
  organization: { name: 'Demo Shop', legal_name: null, address: null, phone: null, email: null, tax_number: null, logo_url: null },
}

const tb = (key: string, kind: TrialBalanceRow['kind'], cols: string[], extra: Partial<TrialBalanceRow> = {}): TrialBalanceRow => ({
  key, kind, label_key: null, label: key, depth: 0, account: null,
  opening_debit: cols[0] ?? '0.00', opening_credit: cols[1] ?? '0.00', debit: cols[2] ?? '0.00', credit: cols[3] ?? '0.00', closing_debit: cols[4] ?? '0.00', closing_credit: cols[5] ?? '0.00', ...extra,
})

const TRIAL: Statement = {
  ...base,
  statement: 'trial_balance',
  rows: [
    tb('head:assets', 'head', ['100.00', '0.00', '50.00', '20.00', '130.00', '0.00'], { label_key: 'assets' }),
    tb('account:a-1010', 'account', ['100.00', '0.00', '50.00', '20.00', '130.00', '0.00'], { label: 'Cash in hand', account: { id: 'a-1010', code: '1010', name: 'Cash in hand', system_key: null } }),
    tb('account:a-1020', 'account', [], { label: 'Card clearing', account: { id: 'a-1020', code: '1020', name: 'Card clearing', system_key: null } }),
    tb('head_total:assets', 'head_total', ['100.00', '0.00', '50.00', '20.00', '130.00', '0.00'], { label_key: 'assets' }),
    tb('total', 'grand_total', ['100.00', '100.00', '70.00', '70.00', '130.00', '130.00'], { label_key: 'total' }),
  ],
  checks: [{ key: 'balanced', ok: false, difference: '5.00' }],
}

const LEDGER: Statement = {
  ...base,
  statement: 'general_ledger',
  accounts: [{
    account: { id: 'a-1010', code: '1010', name: 'Cash in hand', type: 'asset', system_key: null },
    opening_balance: '100.00',
    lines: [{ id: 'l-1', date: '2026-12-11', journal: { id: 'j-1', number: 'JV-1', }, memo: 'Counter sales', description: null, source: null, debit: '50.00', credit: '0.00', balance: '150.00' }],
    total_debit: '50.00', total_credit: '0.00', closing_balance: '150.00',
  }],
  total_debit: '50.00',
  total_credit: '0.00',
}

const DAY_BOOK: Statement = {
  ...base,
  period: { date_from: '2026-12-11', date_to: '2026-12-11' },
  statement: 'day_book',
  journals: [{
    id: 'j-1', number: 'JV-1', date: '2026-12-11', memo: 'Counter sales', kind: 'manual', branch_id: null, source: null, total: '50.00',
    lines: [
      { id: 'l-1', account: { id: 'a-1010', code: '1010', name: 'Cash in hand', system_key: null }, description: null, debit: '50.00', credit: '0.00' },
      { id: 'l-2', account: { id: 'a-4010', code: '4010', name: 'Sales', system_key: null }, description: 'Till 1', debit: '0.00', credit: '50.00' },
    ],
  }],
  total_debit: '50.00',
  total_credit: '50.00',
}

const CHART: Account[] = [{ id: 'a-1010', code: '1010', name: 'Cash in hand', type: 'asset', parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [] }]

const rowLabels = () => within(screen.getByTestId('statement-table')).getAllByRole('rowheader').map((h) => h.textContent)

afterEach(() => resetAdminLocale())

describe('Financial reports — books (ACC3c)', () => {
  it('shows the trial balance in opening, period and closing columns', async () => {
    const user = userEvent.setup()
    const urls: URL[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/statements/trial_balance': (_init, url) => { urls.push(url); return ok(TRIAL) },
    })
    renderRoutes(routes, '/accounting/statements?statement=trial_balance')

    expect(await screen.findByRole('heading', { name: 'Trial balance' })).toBeInTheDocument()
    const table = screen.getByTestId('statement-table')
    for (const group of ['Opening balance', 'This period', 'Closing balance']) expect(within(table).getByRole('columnheader', { name: group })).toBeInTheDocument()
    expect(rowLabels()).toEqual(['Assets', '1010 Cash in hand', 'Total assets', 'Total'])
    // No comparison for the trial balance.
    expect(screen.queryByRole('combobox', { name: 'Compare with' })).not.toBeInTheDocument()
    expect(urls[0]?.searchParams.has('compare')).toBe(false)
    expect(screen.getByTestId('check-balanced')).toHaveTextContent('Debit and credit balances differ by')

    await user.click(screen.getByRole('button', { name: 'Summary' }))
    expect(rowLabels()).toEqual(['Assets', 'Total'])
  })

  it('offers previous period on the cash flow statement', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/statements/cash_flow': ok({ ...base, statement: 'cash_flow', rows: [{ key: 'closing_cash', kind: 'grand_total', label_key: 'closing_cash', label: 'Cash at the end', depth: 0, account: null, amount: '86000.00', compare_amount: null, change: null, change_percent: null }] }),
    })
    renderRoutes(routes, '/accounting/statements?statement=cash_flow')

    expect(await screen.findByRole('heading', { name: 'Statement of cash flows' })).toBeInTheDocument()
    expect(rowLabels()).toEqual(['Cash at the end'])
    await user.click(screen.getByRole('combobox', { name: 'Compare with' }))
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toContain('Previous period')
  })

  it('lists the general ledger for one account and the day book by journal', async () => {
    const user = userEvent.setup()
    const urls: URL[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/statements/general_ledger': (_init, url) => { urls.push(url); return ok(LEDGER) },
      'GET /accounting/statements/day_book': ok(DAY_BOOK),
    })
    renderRoutes(routes, '/accounting/statements?statement=general_ledger')

    const cash = await screen.findByTestId('ledger-account-1010')
    expect(within(cash).getByRole('link', { name: '1010 Cash in hand' })).toBeInTheDocument()
    expect(within(cash).getByRole('link', { name: 'JV-1' })).toHaveAttribute('href', '/accounting/journals/j-1')
    expect(cash).toHaveTextContent('Opening balance')
    // No view levels for the books.
    expect(screen.queryByRole('group', { name: 'View' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Ledger account' }))
    await user.click(await screen.findByRole('option', { name: '1010 Cash in hand' }))
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('account_id')).toBe('a-1010'))

    await user.click(screen.getByRole('button', { name: 'Day book' }))
    const journal = await screen.findByTestId('day-book-JV-1')
    expect(within(journal).getByRole('link', { name: '4010 Sales' })).toBeInTheDocument()
    expect(journal).toHaveTextContent('Till 1')
    // The From date restarts at the day book's own default (today).
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-11')
  })

  it('asks for fewer days when the listing is too long', async () => {
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/statements/day_book': fail(422, 'STATEMENT_TOO_LARGE', 'This period has 9000 journal lines; at most 5000 can be listed. Choose fewer days.', { lines: 9000, limit: 5000 }),
    })
    renderRoutes(routes, '/accounting/statements?statement=day_book')

    expect(await screen.findByRole('alert')).toHaveTextContent('Choose fewer days')
  })

  it('reads in Bangla, with the listing limit explained in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/statements/trial_balance': ok(TRIAL),
      'GET /accounting/statements/day_book': fail(422, 'STATEMENT_TOO_LARGE', 'This period has 9000 journal lines; at most 5000 can be listed. Choose fewer days.', { lines: 9000, limit: 5000 }),
    })
    renderRoutes(routes, '/accounting/statements?statement=trial_balance')

    expect(await screen.findByRole('heading', { name: 'ট্রায়াল ব্যালান্স' })).toBeInTheDocument()
    expect(rowLabels()).toEqual(['সম্পদ', '1010 হাতে নগদ', 'মোট সম্পদ', 'মোট'])
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'রোজনামচা' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('এই সময়ে 9000টি জার্নাল লাইন আছে')
  })
})
