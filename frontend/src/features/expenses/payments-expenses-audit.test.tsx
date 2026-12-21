import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { useSessionStore } from '@/stores/session-store'

/** Module audit 7 (docs/audit/modules/payments-expenses-audit.md): PE-02, PE-03. */

const accountant = () => makeCurrentUser({ permissions: ['branches.view', 'expenses.manage', 'expenses.view', 'payments.view', 'sales.view'] })
const paged = (items: unknown[], meta: Record<string, unknown> = {}) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 }, ...meta })
const expense = (overrides: Record<string, unknown> = {}) => ({
  id: 'e-1', number: 'EXP-000001', type: 'expense', occurred_on: '2026-11-02', category: { id: 'ec-1', name: 'Utilities' }, party: 'DESCO',
  method: 'bank_transfer', method_label: 'Bank transfer', reference: 'BILL-77', notes: null, amount: '1200.00', currency: 'BDT', voided_at: null, voided_by: null, void_reason: null,
  ...overrides,
})
const categories = ok([{ id: 'ec-1', type: 'expense', name: 'Utilities', is_active: true }])

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

describe('PE-03: expense void and retry key', () => {
  it('voids an expense with a reason and refreshes the list', async () => {
    const user = userEvent.setup()
    let voided: unknown
    let current = expense()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /expense-categories': categories,
      'GET /expenses': () => paged([current], { totals: { amount: current.voided_at ? '0.00' : '1200.00' }, by_category: [] }),
      'POST /expenses/e-1/void': (init) => {
        voided = JSON.parse(String(init.body))
        current = expense({ voided_at: '2026-11-03T06:00:00Z', voided_by: 'Accountant', void_reason: 'Billed twice' })
        return ok(current)
      },
    })
    renderRoutes(routes, '/expenses')

    await user.click(await screen.findByRole('button', { name: 'Void EXP-000001' }))
    const dialog = await screen.findByRole('dialog', { name: 'Void EXP-000001?' })
    const submit = within(dialog).getByRole('button', { name: 'Void' })
    expect(submit).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reason'), 'Billed twice')
    await user.click(submit)

    await waitFor(() => expect(voided).toEqual({ reason: 'Billed twice' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Void EXP-000001?' })).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByTestId('expense-total')).toHaveTextContent('BDT 0.00'))
  })

  it('reuses the Idempotency-Key when a recording is retried after a server error', async () => {
    const user = userEvent.setup()
    const keys: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /expense-categories': categories,
      'GET /expenses': paged([], { totals: { amount: '0.00' }, by_category: [] }),
      'POST /expenses': (init) => {
        keys.push(new Headers(init.headers).get('Idempotency-Key'))
        return keys.length === 1
          ? fail(503, 'SERVICE_UNAVAILABLE', 'Try again.')
          : { status: 201, body: { success: true, data: { id: 'e-1', number: 'EXP-000001', amount: '1200.00', currency: 'BDT' }, meta: {} } }
      },
    })
    renderRoutes(routes, '/expenses')

    await user.click(await screen.findByRole('button', { name: 'New expense' }))
    const dialog = await screen.findByRole('dialog', { name: 'New expense' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Category' }))
    await user.click(await screen.findByRole('option', { name: 'Utilities' }))
    await user.type(within(dialog).getByLabelText('Amount'), '1200')
    await user.click(within(dialog).getByRole('combobox', { name: 'Payment method' }))
    await user.click(await screen.findByRole('option', { name: 'Bank transfer' }))
    await user.click(within(dialog).getByRole('button', { name: 'Record expense' }))
    await waitFor(() => expect(keys).toHaveLength(1))
    await user.click(within(dialog).getByRole('button', { name: 'Record expense' }))

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New expense' })).not.toBeInTheDocument())
    expect(keys).toHaveLength(2)
    expect(keys[0]).toMatch(/^[\w-]{8,}$/)
    expect(keys[1]).toBe(keys[0])
  })
})

describe('PE-02: list filters live in the URL', () => {
  it('payments ledger: the URL drives the query', async () => {
    const queries: string[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /payments': (_init, url) => { queries.push(url.search); return paged([], { totals: { in: '0.00', out: '0.00', net: '0.00' } }) },
    })
    renderRoutes(routes, '/payments?from=2026-10-01&to=2026-10-31&direction=out&method=cash&source=expense&page=2')

    await waitFor(() => expect(queries.length).toBeGreaterThan(0))
    for (const part of ['from=2026-10-01', 'to=2026-10-31', 'direction=out', 'method=cash', 'source_type=expense', 'page=2']) expect(queries.at(-1)).toContain(part)
  })

  it('customer payments: the URL drives the query', async () => {
    const queries: string[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /customer-payments': (_init, url) => { queries.push(url.search); return paged([]) },
    })
    renderRoutes(routes, '/payments/customers?search=RCP&page=2')

    await waitFor(() => expect(queries.length).toBeGreaterThan(0))
    expect(queries.at(-1)).toContain('search=RCP')
    expect(queries.at(-1)).toContain('page=2')
  })

  it('expenses: the open tab and its filters come from the URL, and each tab keeps its own keys', async () => {
    const user = userEvent.setup()
    const queries: string[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /expense-categories': ok([]),
      'GET /expenses': (_init, url) => { queries.push(url.search); return paged([], { totals: { amount: '0.00' }, by_category: [] }) },
    })
    const { router } = renderRoutes(routes, '/expenses?tab=income&income.from=2026-10-01&expense.search=DESCO')

    expect(await screen.findByRole('tab', { name: 'Other income', selected: true })).toBeInTheDocument()
    await waitFor(() => expect(queries.some((q) => q.includes('type=income') && q.includes('from=2026-10-01'))).toBe(true))
    // The expense tab's search is not applied to income.
    expect(queries.filter((q) => q.includes('type=income')).every((q) => !q.includes('DESCO'))).toBe(true)

    await user.type(screen.getByRole('textbox', { name: 'Search other income' }), 'Rent')
    await waitFor(() => expect(router.state.location.search).toContain('income.search=Rent'))
    expect(router.state.location.search).toContain('expense.search=DESCO')
    expect(router.state.location.search).toContain('tab=income')
  })
})
