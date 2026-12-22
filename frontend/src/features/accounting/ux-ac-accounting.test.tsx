import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Account, AccountMappings } from '@/features/accounting/api'
import { useSessionStore } from '@/stores/session-store'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** UI/UX review, module 8 (docs/audit/modules/accounting-ui-ux-improvement.md): UX-AC-01 – UX-AC-06. */

const accountant = () => makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view'] })
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const account = (code: string, name: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({
  id: `a-${code}`, code, name, type, parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], ...extra,
})
const CHART: Account[] = [
  account('1010', 'Cash in hand', 'asset', { system_key: 'cash', is_system: true, is_money: true }),
  account('1041', 'City Bank', 'asset', { is_money: true }),
  account('2010', 'Trade payables (suppliers)', 'liability', { system_key: 'payables', is_system: true }),
  account('3020', 'Opening balance equity', 'equity', { system_key: 'opening_equity', is_system: true }),
  account('4010', 'Sales', 'income', { system_key: 'sales', is_system: true }),
  account('4011', 'Counter sales', 'income'),
]
const journal = (extra: Record<string, unknown> = {}) => ({
  id: 'j-9', number: 'JV-000009', date: '2026-11-28', memo: 'Owner money in', kind: 'manual', branch_id: null, source: null, reverses_journal_id: null,
  reversed_by_number: null, total: '100.00', created_at: '2026-11-28T10:00:00Z', reverses: null, reversed_by: null, can_reverse: false, created_by: 'Rahim Uddin', lines: [], ...extra,
})
const leaveDialog = () => screen.findByRole('alertdialog', { name: 'Leave without saving?' })
const overlay = () => document.querySelector('[data-slot="dialog-overlay"]') as Element

beforeEach(() => useSessionStore.setState({ activeBranchId: null }))

describe('UX-AC-01 / UX-AC-03: new journal', () => {
  it('marks the memo, says why Post is off, and asks before a typed journal is left', async () => {
    const user = userEvent.setup()
    let posted: unknown
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/journals': paged([]),
      'POST /accounting/journals': (init) => {
        posted = JSON.parse(String(init.body))
        return { status: 201, body: { success: true, data: journal(), meta: {} } }
      },
      'GET /accounting/journals/j-9': ok(journal()),
    })
    const { router } = renderRoutes(routes, '/accounting/journals/new')

    expect(await screen.findByText('Fields marked * are required.')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('What this journal records')).toHaveAttribute('aria-required', 'true')

    await user.click(screen.getByRole('combobox', { name: 'Account of line 1' }))
    await user.click(await screen.findByRole('option', { name: '1010 Cash in hand' }))
    await user.type(screen.getByLabelText('Debit of line 1'), '100')
    await user.click(screen.getByRole('combobox', { name: 'Account of line 2' }))
    await user.click(await screen.findByRole('option', { name: '2010 Trade payables (suppliers)' }))
    await user.type(screen.getByLabelText('Credit of line 2'), '100')

    // Balanced, but no memo: the page says why Post is off.
    expect(screen.getByRole('button', { name: 'Post journal' })).toBeDisabled()
    expect(screen.getByTestId('journal-memo-needed')).toHaveTextContent('Write a memo to post.')

    // Cancel asks first; staying keeps the lines.
    await user.click(screen.getByRole('link', { name: 'Cancel' }))
    await user.click(within(await leaveDialog()).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/accounting/journals/new')
    expect(screen.getByLabelText('Debit of line 1')).toHaveValue('100')

    await user.type(screen.getByPlaceholderText('What this journal records'), 'Owner money in')
    expect(screen.queryByTestId('journal-memo-needed')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Post journal' }))

    // Posting moves on without a question.
    await waitFor(() => expect(router.state.location.pathname).toBe('/accounting/journals/j-9'))
    expect(posted).toMatchObject({ memo: 'Owner money in' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})

describe('UX-AC-01 / UX-AC-02: opening balances', () => {
  it('asks before a branch switch clears typed amounts, and before leaving them', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/opening-balances': ok(null),
      'GET /accounting/journals': paged([]),
    })
    const { router } = renderRoutes(routes, '/accounting/opening-balances')

    await user.type(await screen.findByLabelText('1010 debit'), '15000')
    await user.click(screen.getByRole('combobox', { name: 'Branch' }))
    await user.click(await screen.findByRole('option', { name: 'North' }))

    // Stay: the amount is kept and the branch is unchanged.
    const ask = await screen.findByRole('alertdialog', { name: 'Switch to North?' })
    expect(ask).toHaveTextContent('The amounts typed here are not posted and will be cleared.')
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByLabelText('1010 debit')).toHaveValue('15000')
    expect(screen.getByRole('combobox', { name: 'Branch' })).toHaveTextContent('No branch (organization)')

    // Leaving the page asks too.
    act(() => { void router.navigate('/accounting/journals') })
    await user.click(within(await leaveDialog()).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/accounting/opening-balances')

    // Switch: the grid starts again for North.
    await user.click(screen.getByRole('combobox', { name: 'Branch' }))
    await user.click(await screen.findByRole('option', { name: 'North' }))
    await user.click(within(await screen.findByRole('alertdialog', { name: 'Switch to North?' })).getByRole('button', { name: 'Switch branch' }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Branch' })).toHaveTextContent('North'))
    expect(await screen.findByLabelText('1010 debit')).toHaveValue('')
  })

  it('switches branch at once when nothing was typed', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(accountant()), 'GET /accounting/accounts': ok(CHART), 'GET /accounting/opening-balances': ok(null) })
    renderRoutes(routes, '/accounting/opening-balances')

    await user.click(await screen.findByRole('combobox', { name: 'Branch' }))
    await user.click(await screen.findByRole('option', { name: 'North' }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Branch' })).toHaveTextContent('North'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})

describe('UX-AC-01 / UX-AC-04: reconciliation', () => {
  it('says why Finish is off and asks before unsaved ticks are left', async () => {
    const user = userEvent.setup()
    const line = (id: string, number: string, debit: string, credit: string) => ({
      id, date: '2026-11-10', journal_id: `j-${id}`, journal_number: number, memo: `Line ${id}`, source: null, debit, credit, ticked: false,
    })
    const detail = {
      id: 'r-1', account: { id: 'a-1041', code: '1041', name: 'City Bank' }, statement_date: '2026-11-30', statement_balance: '1300.00', status: 'draft',
      finished_by: null, finished_at: null, opening_balance: '500.00', cleared_balance: '500.00', difference: '800.00', can_undo: false,
      candidates: [line('l-1', 'JV-000011', '800.00', '0.00'), line('l-2', 'JV-000012', '0.00', '50.00')],
    }
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/reconciliations': ok([]),
      'GET /accounting/reconciliations/r-1': ok(detail),
    })
    const { router } = renderRoutes(routes, '/accounting/reconciliations/r-1')

    expect(await screen.findByTestId('finish-blocked')).toHaveTextContent('The difference must be zero to finish.')
    await user.click(screen.getByRole('checkbox', { name: 'Tick JV-000011 of 2026-11-10' }))
    expect(screen.getByRole('button', { name: 'Finish' })).toBeEnabled()
    expect(screen.queryByTestId('finish-blocked')).not.toBeInTheDocument()

    // A typed statement balance not yet applied blocks Finish, and says so.
    const balance = screen.getByLabelText('Statement balance')
    await user.clear(balance)
    await user.type(balance, '1250')
    expect(screen.getByTestId('finish-blocked')).toHaveTextContent('Update the statement first.')

    await user.click(screen.getByRole('link', { name: 'All reconciliations' }))
    await user.click(within(await leaveDialog()).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/accounting/reconciliations/r-1')
    expect(screen.getByRole('checkbox', { name: 'Tick JV-000011 of 2026-11-10' })).toBeChecked()
  })
})

describe('UX-AC-01: account mapping', () => {
  it('asks before unsaved mapping changes are left', async () => {
    const user = userEvent.setup()
    const DATA: AccountMappings = {
      purposes: [{ purpose: 'sales', type: 'income', money: false, name: null, is_active: true, default_account_id: 'a-4010' }],
      mappings: [],
    }
    mockApi({ 'GET /auth/me': ok(accountant()), 'GET /accounting/accounts': ok(CHART), 'GET /accounting/mappings': ok(DATA), 'GET /accounting/journals': paged([]) })
    const { router } = renderRoutes(routes, '/accounting/mapping')

    await user.click(await screen.findByRole('combobox', { name: 'Sales' }))
    await user.click(await screen.findByRole('option', { name: '4011 Counter sales' }))
    act(() => { void router.navigate('/accounting/journals') })
    await user.click(within(await leaveDialog()).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/accounting/journals'))
  })
})

describe('UX-AC-05: account and transfer windows', () => {
  it('marks required fields and keeps the account form on an outside click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({ 'GET /auth/me': ok(accountant()), 'GET /accounting/accounts': ok(CHART) })
    renderRoutes(routes, '/accounting')

    await user.click(await screen.findByRole('button', { name: 'New account' }))
    const dialog = await screen.findByRole('dialog', { name: 'New account' })
    expect(within(dialog).getByText('Fields marked * are required.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Code')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-required', 'true')
    await user.type(within(dialog).getByLabelText('Code'), '6200')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'New account' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Code')).toHaveValue('6200')
  })

  it('marks required fields and keeps the transfer on an outside click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({ 'GET /auth/me': ok(accountant()), 'GET /accounting/accounts': ok(CHART) })
    renderRoutes(routes, '/accounting')

    await user.click(await screen.findByRole('button', { name: 'Transfer money' }))
    const dialog = await screen.findByRole('dialog', { name: 'Transfer money' })
    expect(within(dialog).getByText('Fields marked * are required.')).toBeInTheDocument()
    for (const name of ['Amount', 'Date', 'Memo']) expect(within(dialog).getByLabelText(name)).toHaveAttribute('aria-required', 'true')
    for (const combobox of within(dialog).getAllByRole('combobox').slice(0, 2)) expect(combobox).toHaveAttribute('aria-required', 'true')
    await user.type(within(dialog).getByLabelText('Amount'), '2500')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'Transfer money' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('2500')
  })
})

describe('UX-AC-06: journals list', () => {
  it('offers Clear filters when nothing matches, keeping the date range', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(accountant()), 'GET /accounting/accounts': ok(CHART), 'GET /accounting/journals': paged([]) })
    const { router } = renderRoutes(routes, '/accounting/journals?q=zzz&source=sale&from=2026-11-01&to=2026-11-30')

    await user.click(await screen.findByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('No journals in this period')).toBeInTheDocument()
    const query = new URLSearchParams(router.state.location.search)
    expect(query.get('q')).toBeNull()
    expect(query.get('source')).toBeNull()
    expect(query.get('from')).toBe('2026-11-01')
    expect(query.get('to')).toBe('2026-11-30')
  })
})
