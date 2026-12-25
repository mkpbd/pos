import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { customerListQuery, joinedRange } from '@/features/customers/api'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** CU1: the customer list's figures, smart filters, sort, row menu, keys and bulk actions. */

const MANAGER = ['branches.view', 'customers.view', 'customers.create', 'customers.manage', 'sales.view', 'payments.collect']
const loyaltyOff = { is_enabled: false, spend_amount: '100.00', points_per_spend: 1, point_value: '1.00', min_redeem_points: 0 }
const customer = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, code: `CUS-${id}`, name, phone: null, email: null, address: null, tax_number: null, date_of_birth: null, notes: null,
  group: null, credit_limit: '0.00', opening_balance: '0.00', is_active: true, archived_at: null, has_online_account: false, ...extra,
})
const RAHIM = customer('c-1', 'Rahim Uddin', { phone: '01711-000000', figures: { due: '265.00', total_spent: '30.00', orders_count: 1, last_purchase_at: '2026-12-20T10:00:00+06:00' } })
const SALMA = customer('c-2', 'Salma Begum', { figures: { due: '0.00', total_spent: '0.00', orders_count: 0, last_purchase_at: null } })
const page = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

function open(permissions = MANAGER, extra: Parameters<typeof mockApi>[0] = {}) {
  const queries: URLSearchParams[] = []
  const api = mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions })),
    'GET /customers': (_init, url) => { queries.push(url.searchParams); return page([RAHIM, SALMA]) },
    'GET /customer-groups': ok([{ id: 'g-1', name: 'VIP', description: null, discount_percent: '5.00', customers_count: 0 }]),
    'GET /loyalty/settings': ok(loyaltyOff),
    ...extra,
  })
  const view = renderRoutes(routes, '/customers')
  return { ...view, api, queries }
}

describe('CU1: customer list', () => {
  it('shows due, spent, orders and last purchase from the rows, without the separate balances call', async () => {
    const { api } = open()
    const row = within(await screen.findByRole('row', { name: /Rahim Uddin/ }))
    expect(row.getByText('BDT 265.00')).toBeInTheDocument()
    expect(row.getByText('BDT 30.00')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /Salma Begum/ })).getByText('Never')).toBeInTheDocument()
    for (const name of ['Balance owed', 'Total spent', 'Orders', 'Last purchase']) expect(screen.getByRole('columnheader', { name })).toBeInTheDocument()
    expect(api.mock.calls.map(([input]) => String(input)).some((u) => u.includes('customer-balances'))).toBe(false)
  })

  it('sends the smart filters and the sort, and keeps them in the URL', async () => {
    const user = userEvent.setup()
    const { router, queries } = open()
    await screen.findByText('Rahim Uddin')

    await user.click(screen.getByRole('switch', { name: 'Owes money' }))
    await waitFor(() => expect(queries.at(-1)?.get('due')).toBe('1'))
    await user.click(screen.getByRole('combobox', { name: 'Sort customers' }))
    await user.click(await screen.findByRole('option', { name: 'Owes the most' }))
    await waitFor(() => expect(queries.at(-1)?.get('sort')).toBe('-due'))
    await user.click(screen.getByRole('combobox', { name: 'Filter by last purchase' }))
    await user.click(await screen.findByRole('option', { name: 'No purchase in 90 days' }))
    await waitFor(() => expect(queries.at(-1)?.get('inactive_days')).toBe('90'))
    await user.click(screen.getByRole('combobox', { name: 'Filter by online account' }))
    await user.click(await screen.findByRole('option', { name: 'No online account' }))
    await waitFor(() => expect(queries.at(-1)?.get('online_account')).toBe('0'))
    await user.click(screen.getByRole('combobox', { name: 'Filter by date joined' }))
    await user.click(await screen.findByRole('option', { name: 'Joined this month' }))
    await waitFor(() => expect(queries.at(-1)?.get('joined_from')).toMatch(/^\d{4}-\d{2}-01$/))
    expect(router.state.location.search).toContain('sort=-due')
    expect(router.state.location.search).toContain('due=1')
  })

  it('without sales.view: no money columns, sorts or filters, even from a shared link', async () => {
    const queries: URLSearchParams[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'customers.view'] })),
      'GET /customers': (_init, url) => { queries.push(url.searchParams); return page([customer('c-1', 'Rahim Uddin')]) },
      'GET /customer-groups': ok([]),
      'GET /loyalty/settings': ok(loyaltyOff),
    })
    renderRoutes(routes, '/customers?sort=-due&due=1&inactive=30')
    await screen.findByText('Rahim Uddin')
    expect(queries.at(-1)?.has('sort')).toBe(false)
    expect(queries.at(-1)?.has('due')).toBe(false)
    expect(queries.at(-1)?.has('inactive_days')).toBe(false)
    expect(screen.queryByRole('switch', { name: 'Owes money' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Balance owed' })).not.toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('combobox', { name: 'Sort customers' }))
    expect(screen.queryByRole('option', { name: 'Owes the most' })).not.toBeInTheDocument()
  })

  it('puts the selected customers in a group', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    open(MANAGER, { 'POST /customers/bulk/group': (init) => { body = JSON.parse(String(init.body)); return ok({ changed: 2 }) } })
    await user.click(await screen.findByRole('checkbox', { name: 'Select all customers on this page' }))
    const bar = screen.getByRole('toolbar', { name: 'Selected customers' })
    expect(within(bar).getByText('2 selected')).toBeInTheDocument()

    await user.click(within(bar).getByRole('button', { name: 'Put in group' }))
    const dialog = await screen.findByRole('dialog', { name: 'Put 2 customers in a group' })
    await user.click(within(dialog).getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'VIP' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(body).toEqual({ customer_ids: ['c-1', 'c-2'], customer_group_id: 'g-1' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Selected customers' })).not.toBeInTheDocument())
  })

  it('texts the selected customers once, with an Idempotency-Key', async () => {
    const user = userEvent.setup()
    const sent: { body: unknown; key: string | null }[] = []
    open(MANAGER, {
      'POST /customers/bulk/message': (init) => {
        sent.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') })
        return { status: 201, body: { success: true, data: { queued: 1, skipped: 0 }, meta: { request_id: 't' } } }
      },
    })
    await user.click(await screen.findByRole('checkbox', { name: 'Select Rahim Uddin' }))
    await user.click(screen.getByRole('button', { name: 'Send SMS' }))
    const dialog = await screen.findByRole('dialog', { name: 'Text 1 customer' })
    expect(within(dialog).getByText(/Write \{name\} where/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Send' })).toBeDisabled()
    await user.type(within(dialog).getByRole('textbox', { name: 'Message' }), 'Eid sale, {{name}!')
    await user.click(within(dialog).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]!.body).toEqual({ customer_ids: ['c-1'], message: 'Eid sale, {name}!' })
    expect(sent[0]!.key).toMatch(/^[\w-]{8,}$/)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByRole('toolbar', { name: 'Selected customers' })).not.toBeInTheDocument()
  })

  it('row menu: call, WhatsApp, receive payment and archive', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'More for Rahim Uddin' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByRole('menuitem', { name: 'Call' })).toHaveAttribute('href', 'tel:01711000000')
    expect(within(menu).getByRole('menuitem', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/8801711000000')
    expect(within(menu).getByRole('menuitem', { name: 'Archive' })).toBeInTheDocument()
    await user.click(within(menu).getByRole('menuitem', { name: 'Receive payment' }))
    expect(await screen.findByRole('dialog', { name: /Receive payment/ })).toBeInTheDocument()
  })

  it('keys: J / K move through the rows, X selects, Enter opens the account', async () => {
    const user = userEvent.setup()
    open()
    await screen.findByText('Rahim Uddin')
    await user.keyboard('j')
    expect(screen.getByRole('row', { name: /Rahim Uddin/ })).toHaveAttribute('aria-current', 'true')
    await user.keyboard('j')
    expect(screen.getByRole('row', { name: /Salma Begum/ })).toHaveAttribute('aria-current', 'true')
    await user.keyboard('x')
    expect(screen.getByRole('checkbox', { name: 'Select Salma Begum' })).toBeChecked()
    await user.keyboard('k')
    expect(screen.getByRole('row', { name: /Rahim Uddin/ })).toHaveAttribute('aria-current', 'true')
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('dialog')).toHaveTextContent('Rahim Uddin')
  })

  it('the list query sends the selected ids as a list and the joined shortcuts use the organization calendar', () => {
    expect(customerListQuery({ ids: ['a', 'b'], online_account: false })).toMatchObject({ 'ids[0]': 'a', 'ids[1]': 'b', online_account: 0 })
    const now = new Date('2026-12-26T20:00:00Z') // 27 Dec in Dhaka
    expect(joinedRange('last7', 'Asia/Dhaka', now)).toEqual({ from: '2026-12-21', to: '2026-12-27' })
    expect(joinedRange('thisYear', 'Asia/Dhaka', now)).toEqual({ from: '2026-01-01', to: '2026-12-27' })
    expect(joinedRange('bogus', 'Asia/Dhaka', now)).toBeNull()
  })
})
