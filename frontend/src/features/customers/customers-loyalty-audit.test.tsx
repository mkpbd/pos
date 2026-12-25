import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { useAdjustPointsMutation } from '@/features/loyalty/api'
import { makeCurrentUser } from '@/test/fixtures'
import { createTestQueryClient, fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** Module audit 6 (docs/audit/modules/customers-loyalty-audit.md): CL-01, CL-03, CL-04. */

const list = (items: unknown[] = []) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const manager = () => makeCurrentUser({
  permissions: ['branches.view', 'customers.view', 'customers.create', 'customers.manage', 'sales.view', 'store_credit.view', 'gift_cards.view'],
})
const rina = (overrides: Record<string, unknown> = {}) => ({
  id: 'c-1', code: 'CUS-000001', name: 'Rina Akter', phone: '01711000000', email: null, address: null, tax_number: null, date_of_birth: null, notes: null,
  group: null, credit_limit: '5000.00', opening_balance: '0.00', is_active: true, archived_at: null, store_credit_balance: '150.00', ...overrides,
})

describe('CL-01: a points adjustment sends an Idempotency-Key', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={createTestQueryClient()}>{children}</QueryClientProvider>

  it('reuses the key when retried after a server error, and takes a new one after success', async () => {
    const keys: (string | null)[] = []
    mockApi({
      'POST /loyalty/customers/c-1/adjust': (init) => {
        keys.push(new Headers(init.headers).get('Idempotency-Key'))
        return keys.length === 1 ? fail(503, 'SERVICE_UNAVAILABLE', 'Try again.') : ok({ points: 40, balance: 40 })
      },
    })
    const { result } = renderHook(() => useAdjustPointsMutation(), { wrapper })
    const variables = { customerId: 'c-1', points: 40, notes: 'Welcome bonus' }

    await act(async () => { await result.current.mutateAsync(variables).catch(() => undefined) })
    await act(async () => { await result.current.mutateAsync(variables) })
    await act(async () => { await result.current.mutateAsync(variables) })

    expect(keys).toHaveLength(3)
    expect(keys[0]).toMatch(/^[\w-]{8,}$/)
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[0])
  })
})

describe('CL-03: archiving warns about money the customer still owes or holds', () => {
  it('shows the due and the store credit in the archive dialog', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /customers': list([rina()]),
      'GET /customer-groups': ok([]),
      'GET /sales/customer-balances': ok({ 'c-1': '700.00' }),
      'GET /loyalty/settings': ok({ is_enabled: false, spend_amount: '100.00', points_per_spend: 1, point_value: '1.00', min_redeem_points: 0 }),
    })
    renderRoutes(routes, '/customers')

    // CU1: archive moved into the row's menu.
    await user.click(await screen.findByRole('button', { name: 'More for Rina Akter' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive Rina Akter?' })
    await waitFor(() => expect(within(dialog).getByText(/They still owe BDT 700\.00/)).toBeInTheDocument())
    expect(within(dialog).getByText('They hold BDT 150.00 in store credit.')).toBeInTheDocument()
  })

  it('says nothing extra when the customer owes and holds nothing', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /customers': list([rina({ store_credit_balance: '0.00' })]),
      'GET /customer-groups': ok([]),
      'GET /sales/customer-balances': ok({ 'c-1': '0.00' }),
      'GET /loyalty/settings': ok({ is_enabled: false, spend_amount: '100.00', points_per_spend: 1, point_value: '1.00', min_redeem_points: 0 }),
    })
    renderRoutes(routes, '/customers')

    // CU1: archive moved into the row's menu.
    await user.click(await screen.findByRole('button', { name: 'More for Rina Akter' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive Rina Akter?' })
    expect(within(dialog).queryByText(/still owe/)).not.toBeInTheDocument()
    expect(within(dialog).queryByText(/in store credit/)).not.toBeInTheDocument()
  })
})

describe('CL-04: customer and gift card list filters live in the URL', () => {
  it('customers: the URL drives the query, and the archived switch updates the URL', async () => {
    const user = userEvent.setup()
    const queries: string[] = []
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /customers': (_init, url) => { queries.push(url.search); return list() },
      'GET /customer-groups': ok([{ id: 'g-1', name: 'Wholesale', description: null, discount_percent: '5.00', customers_count: 0 }]),
      'GET /loyalty/settings': ok({ is_enabled: false, spend_amount: '100.00', points_per_spend: 1, point_value: '1.00', min_redeem_points: 0 }),
    })
    const { router } = renderRoutes(routes, '/customers?search=Rina&group=g-1&page=2')

    await waitFor(() => expect(queries.at(-1)).toContain('page=2'))
    expect(queries.at(-1)).toContain('search=Rina')
    expect(queries.at(-1)).toContain('customer_group_id=g-1')

    await user.click(screen.getByRole('switch', { name: 'Archived' }))
    await waitFor(() => expect(router.state.location.search).toContain('archived=1'))
    expect(router.state.location.search).not.toContain('page=')
    expect(router.state.location.search).toContain('search=Rina')
    await waitFor(() => expect(queries.at(-1)).toContain('archived=1'))
  })

  it('gift cards: the URL drives the query', async () => {
    const queries: string[] = []
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /gift-cards': (_init, url) => { queries.push(url.search); return list() },
    })
    renderRoutes(routes, '/gift-cards?search=K7QP&status=active&kind=voucher&page=3')

    await waitFor(() => expect(queries.length).toBeGreaterThan(0))
    for (const part of ['search=K7QP', 'status=active', 'kind=voucher', 'page=3']) expect(queries.at(-1)).toContain(part)
  })
})
