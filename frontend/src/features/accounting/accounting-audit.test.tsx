import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Statement } from '@/features/accounting/api'
import { useSessionStore } from '@/stores/session-store'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** Module audit 8 (docs/audit/modules/accounting-audit.md): AC-02, filters kept in the URL. */

const accountant = () => makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view'] })
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 2, per_page: 25, total: 26, last_page: 2 } })
const JOURNAL = {
  id: 'j-1', number: 'JV-000001', date: '2026-10-05', memo: 'Rent October', kind: 'manual', branch_id: 'b-1', source: null,
  reverses_journal_id: null, reversed_by_number: null, total: '2500.00', created_at: '2026-10-05T10:00:00Z',
}
const DETAIL = { ...JOURNAL, reverses: null, reversed_by: null, can_reverse: false, created_by: 'Rahim Uddin', lines: [] }

const STATEMENT = (statement: Statement['statement']): Statement => ({
  statement,
  period: statement === 'financial_position' ? { as_of: '2026-09-30' } : { date_from: '2026-07-01', date_to: '2026-09-30' },
  compare: null,
  branch_id: 'b-1',
  fiscal_year_start: '2026-07-01',
  rows: [],
  checks: [{ key: 'posting_enabled', ok: true }],
  organization: { name: 'Demo Shop', legal_name: 'Demo Shop Ltd', address: 'Dhaka', phone: null, email: null, tax_number: null, logo_url: null },
} as Statement)

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

describe('AC-02: accounting filters live in the URL', () => {
  it('journals: the URL drives the list, a filter change resets the page, and the journal back arrow returns to it', async () => {
    const user = userEvent.setup()
    const urls: URL[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok([]),
      'GET /accounting/journals': (_init, url) => { urls.push(url); return paged([JOURNAL]) },
      'GET /accounting/journals/j-1': ok(DETAIL),
    })
    const { router } = renderRoutes(routes, '/accounting/journals?from=2026-10-01&to=2026-10-31&branch=b-1&q=rent&page=2')

    await screen.findByRole('link', { name: 'JV-000001' })
    const first = urls[0]!.searchParams
    expect(first.get('date_from')).toBe('2026-10-01')
    expect(first.get('date_to')).toBe('2026-10-31')
    expect(first.get('branch_id')).toBe('b-1')
    expect(first.get('search')).toBe('rent')
    expect(first.get('page')).toBe('2')
    expect(screen.getByRole('textbox', { name: 'Search journals' })).toHaveValue('rent')

    // A filter change goes back to page 1 in one URL update.
    await user.type(screen.getByRole('textbox', { name: 'Search journals' }), 's')
    await waitFor(() => expect(router.state.location.search).toContain('q=rents'))
    expect(router.state.location.search).not.toContain('page=')

    await user.click(screen.getByRole('link', { name: 'JV-000001' }))
    const back = await screen.findByRole('link', { name: 'All journals' })
    expect(back).toHaveAttribute('href', '/accounting/journals?from=2026-10-01&to=2026-10-31&branch=b-1&q=rents')
  })

  it('journal detail opened from elsewhere goes back to the plain list', async () => {
    mockApi({ 'GET /auth/me': ok(accountant()), 'GET /accounting/journals/j-1': ok(DETAIL) })
    renderRoutes(routes, '/accounting/journals/j-1')
    expect(await screen.findByRole('link', { name: 'All journals' })).toHaveAttribute('href', '/accounting/journals')
  })

  it('chart of accounts: as-of date and branch come from the URL', async () => {
    const urls: URL[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': (_init, url) => { urls.push(url); return ok([]) },
    })
    const { router } = renderRoutes(routes, '/accounting?as_of=2026-09-30&branch=b-2')

    await waitFor(() => expect(urls.length).toBeGreaterThan(0))
    expect(urls[0]!.searchParams.get('as_of')).toBe('2026-09-30')
    expect(urls[0]!.searchParams.get('branch_id')).toBe('b-2')
    expect(await screen.findByLabelText('Balances as of')).toHaveValue('2026-09-30')

    fireEvent.change(screen.getByLabelText('Balances as of'), { target: { value: '2026-08-31' } })
    await waitFor(() => expect(router.state.location.search).toContain('as_of=2026-08-31'))
    expect(router.state.location.search).toContain('branch=b-2')
  })

  it('statements: period, branch and view come from the URL; switching statement keeps them but resets the start', async () => {
    const user = userEvent.setup()
    const urls: URL[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok([]),
      'GET /accounting/statements/profit_and_loss': (_init, url) => { urls.push(url); return ok(STATEMENT('profit_and_loss')) },
      'GET /accounting/statements/financial_position': (_init, url) => { urls.push(url); return ok(STATEMENT('financial_position')) },
    })
    const { router } = renderRoutes(routes, '/accounting/statements?statement=profit_and_loss&from=2026-07-01&to=2026-09-30&branch=b-1&level=detailed&hide_zero=0&compare=none')

    await waitFor(() => expect(urls.length).toBeGreaterThan(0))
    const first = urls[0]!
    expect(first.pathname).toContain('/profit_and_loss')
    expect(first.searchParams.get('date_from')).toBe('2026-07-01')
    expect(first.searchParams.get('date_to')).toBe('2026-09-30')
    expect(first.searchParams.get('branch_id')).toBe('b-1')
    expect(first.searchParams.get('compare')).toBe('none')
    expect(await screen.findByRole('button', { name: 'With sub-accounts' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('switch', { name: 'Hide zero accounts' })).not.toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Statement of financial position' }))
    await waitFor(() => expect(urls.some((u) => u.pathname.endsWith('/financial_position'))).toBe(true))
    const search = new URLSearchParams(router.state.location.search)
    expect(search.get('statement')).toBeNull() // the default statement is left out
    expect(search.get('from')).toBeNull()
    expect(search.get('to')).toBe('2026-09-30')
    expect(search.get('branch')).toBe('b-1')
    expect(search.get('level')).toBe('detailed')
  })

  it('statements: an unknown level or comparison in the URL falls back to the default', async () => {
    const urls: URL[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok([]),
      'GET /accounting/statements/financial_position': (_init, url) => { urls.push(url); return ok(STATEMENT('financial_position')) },
    })
    renderRoutes(routes, '/accounting/statements?statement=nope&level=huge&compare=sideways')

    await waitFor(() => expect(urls.length).toBeGreaterThan(0))
    expect(urls[0]!.searchParams.get('compare')).toBe('previous_year')
    expect(await screen.findByRole('button', { name: 'Standard' })).toHaveAttribute('aria-pressed', 'true')
  })
})
