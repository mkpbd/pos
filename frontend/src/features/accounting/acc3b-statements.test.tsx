import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Account, Statement, StatementRow } from '@/features/accounting/api'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const accountant = () => makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view'] })

const row = (key: string, kind: StatementRow['kind'], extra: Partial<StatementRow> = {}): StatementRow => ({
  key, kind, label_key: null, label: key, depth: 0, account: null, amount: null, compare_amount: null, change: null, change_percent: null, ...extra,
})
const acc = (code: string, name: string, amount: string, compare: string, depth = 0): StatementRow =>
  row(`account:a-${code}`, 'account', { label: name, depth, account: { id: `a-${code}`, code, name, system_key: null }, amount, compare_amount: compare, change: '0.00', change_percent: null })

const POSITION: Statement = {
  statement: 'financial_position',
  period: { as_of: '2026-12-11' },
  compare: { as_of: '2025-12-11' },
  branch_id: null,
  fiscal_year_start: '2026-07-01',
  rows: [
    row('section:assets', 'section', { label_key: 'assets' }),
    row('head:current_assets', 'head', { label_key: 'current_assets', amount: '1500.00', compare_amount: '1000.00', change: '500.00', change_percent: '50.0' }),
    acc('1010', 'Cash in hand', '1500.00', '1000.00'),
    acc('1011', 'Petty cash', '0.00', '0.00', 1),
    acc('1020', 'Card clearing', '0.00', '0.00'),
    row('head_total:current_assets', 'head_total', { label_key: 'current_assets', amount: '1500.00', compare_amount: '1000.00', change: '500.00', change_percent: '50.0' }),
    row('total:total_assets', 'total', { label_key: 'total_assets', amount: '1500.00', compare_amount: '1000.00', change: '500.00', change_percent: '50.0' }),
    row('grand_total:total_equity_and_liabilities', 'grand_total', { label_key: 'total_equity_and_liabilities', amount: '1500.00', compare_amount: '1000.00', change: '500.00', change_percent: '50.0' }),
  ],
  checks: [
    { key: 'balanced', ok: true, difference: '0.00' },
    { key: 'wrong_side', ok: true, count: 0, accounts: [] },
    { key: 'suspense', ok: false, amount: '25.00', account_id: 'a-1900' },
    { key: 'unposted', ok: false, count: 2 },
    { key: 'posting_enabled', ok: true },
  ],
  organization: { name: 'Demo Shop', legal_name: 'Demo Shop Ltd', address: 'Dhaka', phone: null, email: null, tax_number: '123456789', logo_url: null },
}

const PROFIT: Statement = {
  ...POSITION,
  statement: 'profit_and_loss',
  period: { date_from: '2026-07-01', date_to: '2026-12-11' },
  compare: null,
  rows: [row('grand_total:net_profit', 'grand_total', { label_key: 'net_profit', amount: '300.00' })],
  checks: [{ key: 'posting_enabled', ok: true }],
}

const rowLabels = () => within(screen.getByTestId('statement-table')).getAllByRole('rowheader').map((h) => h.textContent)

describe('Financial reports (ACC3b)', () => {
  it('shows the statement with letterhead, comparison, checks and view levels', async () => {
    const user = userEvent.setup()
    const urls: URL[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/statements/financial_position': (_init, url) => { urls.push(url); return ok(POSITION) },
    })
    renderRoutes(routes, '/accounting/statements')

    expect(await screen.findByTestId('letterhead-name')).toHaveTextContent('Demo Shop Ltd')
    expect(screen.getByRole('heading', { name: 'Statement of financial position' })).toBeInTheDocument()
    expect(urls[0]?.searchParams.get('compare')).toBe('previous_year')
    expect(urls[0]?.searchParams.get('as_of')).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    // Comparison columns, change and change %.
    const table = screen.getByTestId('statement-table')
    expect(within(table).getByRole('columnheader', { name: 'As of 2025-12-11' })).toBeInTheDocument()
    expect(within(table).getByRole('columnheader', { name: 'Change %' })).toBeInTheDocument()

    // Standard: top-level accounts, zero ones hidden; the head titles its accounts and totals below.
    expect(rowLabels()).toEqual(['Assets', 'Current assets', '1010 Cash in hand', 'Total current assets', 'Total assets', 'Total equity and liabilities'])
    const cash = screen.getByRole('link', { name: '1010 Cash in hand' })
    expect(cash).toHaveAttribute('href', '/accounting/ledger?account=a-1010&from=2026-07-01&to=2026-12-11')

    // Failing checks only.
    expect(screen.getByTestId('check-suspense')).toHaveTextContent('Suspense holds')
    expect(screen.getByTestId('check-unposted')).toHaveTextContent('2 automatic postings failed')
    expect(screen.queryByTestId('check-balanced')).not.toBeInTheDocument()

    // With sub-accounts and zero accounts shown.
    await user.click(screen.getByRole('switch', { name: 'Hide zero accounts' }))
    await user.click(screen.getByRole('button', { name: 'With sub-accounts' }))
    expect(rowLabels()).toContain('1011 Petty cash')
    expect(rowLabels()).toContain('1020 Card clearing')

    // Summary: heads and totals only.
    await user.click(screen.getByRole('button', { name: 'Summary' }))
    expect(rowLabels()).toEqual(['Assets', 'Current assets', 'Total assets', 'Total equity and liabilities'])
    expect(screen.getByRole('button', { name: 'Summary' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('switches to profit and loss and waits for custom comparison dates', async () => {
    const user = userEvent.setup()
    const urls: URL[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/statements/profit_and_loss': (_init, url) => { urls.push(url); return ok(PROFIT) },
      'GET /accounting/statements/financial_position': ok(POSITION),
    })
    renderRoutes(routes, '/accounting/statements')
    await screen.findByTestId('letterhead-name')

    await user.click(screen.getByRole('button', { name: 'Profit and loss' }))
    expect(await screen.findByRole('heading', { name: 'Profit and loss' })).toBeInTheDocument()
    expect(rowLabels()).toEqual(['Net profit'])
    // The server's default start (fiscal year) fills the blank From.
    expect(screen.getByLabelText('From')).toHaveValue('2026-07-01')
    expect(urls[0]?.searchParams.has('date_from')).toBe(false)

    await user.click(screen.getByRole('combobox', { name: 'Compare with' }))
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['No comparison', 'Previous year', 'Previous period', 'Other dates'])
    await user.click(screen.getByRole('option', { name: 'Other dates' }))
    expect(screen.getByText('Choose the comparison dates to run the statement.')).toBeInTheDocument()
    const before = urls.length

    await user.type(screen.getByLabelText('Compare from'), '2025-07-01')
    await user.type(screen.getByLabelText('Compare to'), '2025-12-11')
    await waitFor(() => expect(urls.length).toBeGreaterThan(before))
    const last = urls.at(-1)
    expect(last?.searchParams.get('compare')).toBe('custom')
    expect(last?.searchParams.get('compare_from')).toBe('2025-07-01')
    expect(last?.searchParams.get('compare_to')).toBe('2025-12-11')
  })

  it('opens the ledger on the period a statement links to', async () => {
    const urls: URL[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok([]),
      'GET /accounting/ledger/a-1010': (_init, url) => {
        urls.push(url)
        return ok({ account: { id: 'a-1010', code: '1010', name: 'Cash in hand', type: 'asset', system_key: 'cash' }, opening_balance: '0.00', total_debit: '0.00', total_credit: '0.00', closing_balance: '0.00', lines: [] })
      },
    })
    renderRoutes(routes, '/accounting/ledger?account=a-1010&from=2026-07-01&to=2026-12-11')

    await waitFor(() => expect(urls).toHaveLength(1))
    expect(urls[0]?.searchParams.get('date_from')).toBe('2026-07-01')
    expect(urls[0]?.searchParams.get('date_to')).toBe('2026-12-11')
    expect(screen.getByLabelText('From')).toHaveValue('2026-07-01')
  })

  it('lets a top-level account choose its statement group', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    const rent: Account = { id: 'a-6100', code: '6100', name: 'Rent', type: 'expense', parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], statement_group: null, effective_statement_group: 'operating_expenses' }
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok([rent]),
      'PATCH /accounting/accounts/a-6100': (init) => { bodies.push(JSON.parse(String(init.body))); return ok({ ...rent, statement_group: 'other_expenses' }) },
      'PUT /accounting/accounts/a-6100': (init) => { bodies.push(JSON.parse(String(init.body))); return ok({ ...rent, statement_group: 'other_expenses' }) },
    })
    renderRoutes(routes, '/accounting')

    await user.click(await screen.findByRole('button', { name: /Edit 6100 Rent/ }))
    const group = await screen.findByRole('combobox', { name: 'Statement group' })
    expect(group).toHaveTextContent('Default (Operating expenses)')
    await user.click(group)
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Default (Operating expenses)', 'Operating expenses', 'Cost of sales', 'Other expenses'])
    await user.click(screen.getByRole('option', { name: 'Other expenses' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toMatchObject({ statement_group: 'other_expenses' })
  })
})
