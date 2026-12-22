import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { useSessionStore } from '@/stores/session-store'

/** UI/UX review, module 7 (docs/audit/modules/payments-expenses-ui-ux-improvement.md): UX-PE-01 – UX-PE-04. */

const accountant = () => makeCurrentUser({ permissions: ['branches.view', 'expenses.manage', 'expenses.view', 'payments.view'] })
const pagination = (n: number) => ({ pagination: { current_page: 1, per_page: 25, total: n, last_page: 1 } })
const paged = (items: unknown[], meta: Record<string, unknown> = {}) => ok(items, { ...pagination(items.length), ...meta })
const noExpenses = paged([], { totals: { amount: '0.00' }, by_category: [] })
const expense = {
  id: 'e-1', number: 'EXP-000001', type: 'expense', occurred_on: '2026-11-02', category: { id: 'ec-1', name: 'Utilities' }, party: 'DESCO',
  method: 'bank_transfer', method_label: 'Bank transfer', reference: null, notes: null, amount: '1200.00', currency: 'BDT', voided_at: null, voided_by: null, void_reason: null,
}
const overlay = () => document.querySelector('[data-slot="dialog-overlay"]') as Element

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

describe('UX-PE-01: a missing category is added inside the entry form', () => {
  it('lets a new shop add its first category and record against it', async () => {
    const user = userEvent.setup()
    const list: { id: string; type: string; name: string; is_active: boolean }[] = []
    let categoryBody: unknown
    let expenseBody: unknown
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /expense-categories': () => ok([...list]),
      'POST /expense-categories': (init) => {
        categoryBody = JSON.parse(String(init.body))
        const created = { id: 'ec-9', type: 'expense', name: 'Rent', is_active: true }
        list.push(created)
        return { status: 201, body: { success: true, data: created, meta: {} } }
      },
      'GET /expenses': noExpenses,
      'POST /expenses': (init) => {
        expenseBody = JSON.parse(String(init.body))
        return { status: 201, body: { success: true, data: { id: 'e-1', number: 'EXP-000001', amount: '5000.00', currency: 'BDT' }, meta: {} } }
      },
    })
    renderRoutes(routes, '/expenses')

    await user.click(await screen.findByRole('button', { name: 'New expense' }))
    const dialog = await screen.findByRole('dialog', { name: 'New expense' })
    expect(await within(dialog).findByText('No expense categories yet. Add the first one here.')).toBeInTheDocument()

    // Enter adds the category; it does not submit the entry.
    await user.type(within(dialog).getByRole('textbox', { name: 'New category name' }), 'Rent{Enter}')
    await waitFor(() => expect(categoryBody).toEqual({ type: 'expense', name: 'Rent', is_active: true }))
    expect(expenseBody).toBeUndefined()
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'Category' })).toHaveTextContent('Rent'))
    expect(within(dialog).queryByText('No expense categories yet. Add the first one here.')).not.toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('Amount'), '5000')
    await user.click(within(dialog).getByRole('combobox', { name: 'Payment method' }))
    await user.click(await screen.findByRole('option', { name: 'Bank transfer' }))
    await user.click(within(dialog).getByRole('button', { name: 'Record expense' }))
    await waitFor(() => expect(expenseBody).toMatchObject({ expense_category_id: 'ec-9', amount: '5000' }))
  })

  it('offers a New category link when categories exist', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /expense-categories': ok([{ id: 'ec-1', type: 'expense', name: 'Utilities', is_active: true }]),
      'GET /expenses': noExpenses,
    })
    renderRoutes(routes, '/expenses')

    await user.click(await screen.findByRole('button', { name: 'New expense' }))
    const dialog = await screen.findByRole('dialog', { name: 'New expense' })
    expect(within(dialog).queryByRole('textbox', { name: 'New category name' })).not.toBeInTheDocument()
    await user.click(await within(dialog).findByRole('button', { name: 'New category' }))
    expect(within(dialog).getByRole('textbox', { name: 'New category name' })).toHaveFocus()
  })
})

describe('UX-PE-02: the entry form marks required fields and keeps a stray click', () => {
  it('marks Category and Amount, and an outside click does not close it', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /expense-categories': ok([{ id: 'ec-1', type: 'expense', name: 'Utilities', is_active: true }]),
      'GET /expenses': noExpenses,
    })
    renderRoutes(routes, '/expenses')

    await user.click(await screen.findByRole('button', { name: 'New expense' }))
    const dialog = await screen.findByRole('dialog', { name: 'New expense' })
    expect(within(dialog).getByText('Fields marked * are required.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Amount')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByRole('combobox', { name: 'Category' })).toHaveAttribute('aria-required', 'true')

    await user.type(within(dialog).getByLabelText('Amount'), '300')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'New expense' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('300')
  })
})

describe('UX-PE-03: filtered lists say so and offer Clear filters', () => {
  it('expenses: clears search, category and voided but keeps the period', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /expense-categories': ok([{ id: 'ec-1', type: 'expense', name: 'Utilities', is_active: true }]),
      'GET /expenses': noExpenses,
    })
    const { router } = renderRoutes(routes, '/expenses?expense.search=zzz&expense.from=2026-11-01&expense.to=2026-11-30')

    await user.click(await screen.findByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('No expenses in this period')).toBeInTheDocument()
    const query = new URLSearchParams(router.state.location.search)
    expect(query.get('expense.search')).toBeNull()
    expect(query.get('expense.from')).toBe('2026-11-01')
    expect(query.get('expense.to')).toBe('2026-11-30')
  })

  it('payments ledger: clears method and search but keeps the period', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /payments': ok([], { ...pagination(0), totals: { in: '0.00', out: '0.00', net: '0.00' } }),
    })
    const { router } = renderRoutes(routes, '/payments?search=zzz&method=card&from=2026-11-01&to=2026-11-30')

    await user.click(await screen.findByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('No payments in this period')).toBeInTheDocument()
    const query = new URLSearchParams(router.state.location.search)
    expect(query.get('search')).toBeNull()
    expect(query.get('method')).toBeNull()
    expect(query.get('from')).toBe('2026-11-01')
  })

  it('customer payments: clears the search', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(accountant()), 'GET /customer-payments': ok([], pagination(0)) })
    renderRoutes(routes, '/payments/customers?search=zzz')

    await user.click(await screen.findByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('No customer payments')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Search customer payments' })).toHaveValue('')
  })
})

describe('UX-PE-04: entry dates use the app date format', () => {
  it('does not show the raw ISO date', async () => {
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /expense-categories': ok([{ id: 'ec-1', type: 'expense', name: 'Utilities', is_active: true }]),
      'GET /expenses': paged([expense], { totals: { amount: '1200.00' }, by_category: [] }),
    })
    renderRoutes(routes, '/expenses')

    const row = (await screen.findByText('EXP-000001')).closest('tr') as HTMLElement
    expect(row).not.toHaveTextContent('2026-11-02')
    expect(within(row).getByText(new Date('2026-11-02').toLocaleDateString('en', { timeZone: 'UTC' }))).toBeInTheDocument()
  })
})
