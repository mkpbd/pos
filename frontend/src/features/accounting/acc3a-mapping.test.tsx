import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Account, AccountMappings } from '@/features/accounting/api'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

const accountant = () => makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view'] })
const viewer = () => makeCurrentUser({ permissions: ['accounting.view', 'branches.view'] })

const account = (code: string, name: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({
  id: `a-${code}`, code, name, type, parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], ...extra,
})

const CHART: Account[] = [
  account('1010', 'Cash in hand', 'asset', { system_key: 'cash', is_system: true, is_money: true }),
  account('1012', 'Cash drawer North', 'asset', { is_money: true }),
  account('1500', 'Deposits', 'asset'),
  account('4010', 'Sales', 'income', { system_key: 'sales', is_system: true }),
  account('4011', 'Counter sales', 'income'),
  account('4019', 'Old sales', 'income', { is_active: false }),
]

const DATA: AccountMappings = {
  purposes: [
    { purpose: 'cash', type: 'asset', money: true, name: null, is_active: true, default_account_id: 'a-1010' },
    { purpose: 'sales', type: 'income', money: false, name: null, is_active: true, default_account_id: 'a-4010' },
    { purpose: 'expense_category:c-1', type: 'expense', money: false, name: 'Shop rent', is_active: true, default_account_id: null },
  ],
  mappings: [],
}

describe('Account mapping (ACC3a)', () => {
  it('maps a purpose and a branch to accounts of the right kind and saves them', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/mappings': ok(DATA),
      'PUT /accounting/mappings': (init) => {
        const body = JSON.parse(String(init.body)) as { mappings: AccountMappings['mappings'] }
        bodies.push(body)
        return ok({ ...DATA, mappings: body.mappings })
      },
    })
    renderRoutes(routes, '/accounting/mapping')

    // Sales offers the active income accounts only, after its default.
    const sales = await screen.findByRole('combobox', { name: 'Sales' })
    expect(sales).toHaveTextContent('Default: 4010 Sales')
    await user.click(sales)
    const options = screen.getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Default: 4010 Sales', '4010 Sales', '4011 Counter sales'])
    await user.click(screen.getByRole('option', { name: '4011 Counter sales' }))

    // Cash takes money accounts only, and may differ per branch.
    await user.click(screen.getByRole('button', { name: 'Use a different account per branch for Cash in hand' }))
    await user.click(screen.getByRole('combobox', { name: 'Cash in hand — North' }))
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Same as the shop: 1010 Cash in hand', '1010 Cash in hand', '1012 Cash drawer North'])
    await user.click(screen.getByRole('option', { name: '1012 Cash drawer North' }))

    // An expense category not posted yet has its own account by default.
    expect(screen.getByRole('combobox', { name: 'Shop rent' })).toHaveTextContent('Default: its own account (made on first expense)')

    await user.click(screen.getByRole('button', { name: 'Save mapping' }))
    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({ mappings: [
      { purpose: 'sales', branch_id: null, account_id: 'a-4011' },
      { purpose: 'cash', branch_id: 'b-2', account_id: 'a-1012' },
    ] })
    expect(await screen.findByRole('combobox', { name: 'Sales' })).toHaveTextContent('4011 Counter sales')
    expect(screen.getByRole('button', { name: 'Save mapping' })).toBeDisabled()
  })

  it('shows the server\'s complaint under the row it is about', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/mappings': ok(DATA),
      'PUT /accounting/mappings': fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', { 'mappings.0.account_id': ['This account is inactive.'] }),
    })
    renderRoutes(routes, '/accounting/mapping')

    await user.click(await screen.findByRole('combobox', { name: 'Sales' }))
    await user.click(screen.getByRole('option', { name: '4011 Counter sales' }))
    await user.click(screen.getByRole('button', { name: 'Save mapping' }))

    const row = (await screen.findByRole('alert')).parentElement as HTMLElement
    expect(row).toHaveTextContent('This account is inactive.')
    expect(within(row).getByRole('combobox', { name: 'Sales' })).toHaveAttribute('aria-invalid', 'true')
  })

  it('is read-only without accounting.manage', async () => {
    mockApi({
      'GET /auth/me': ok(viewer()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/mappings': ok({ ...DATA, mappings: [{ purpose: 'sales', branch_id: null, account_id: 'a-4011' }] }),
    })
    renderRoutes(routes, '/accounting/mapping')

    expect(await screen.findByRole('combobox', { name: 'Sales' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Sales' })).toHaveTextContent('4011 Counter sales')
    expect(screen.queryByRole('button', { name: 'Save mapping' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /different account per branch/ })).not.toBeInTheDocument()
  })
})
