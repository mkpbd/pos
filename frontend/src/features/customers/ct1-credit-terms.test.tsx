import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** CT1: credit terms of customers and their groups, and who is overdue. */

const MANAGER = ['branches.view', 'customers.view', 'customers.create', 'customers.manage', 'sales.view', 'payments.collect']
const MEMBERS = { id: 'g-1', name: 'Members', description: null, discount_percent: '5.00', price_level: 'retail', credit_limit: '2000.00', credit_days: 15, customers_count: 1 }
const FRIENDS = { id: 'g-2', name: 'Friends', description: null, discount_percent: '0.00', price_level: 'retail', credit_limit: null, credit_days: null, customers_count: 0 }
const RAHIM = {
  id: 'c-1', code: 'CUS-1', name: 'Rahim Uddin', phone: '01711-000000', email: null, address: null, tax_number: null, date_of_birth: null, notes: null,
  group: { id: 'g-1', name: 'Members', discount_percent: '5.00', credit_limit: '2000.00', credit_days: 15 }, credit_limit: '2000.00', credit_limit_from: 'group',
  opening_balance: '0.00', is_active: true, archived_at: null, has_online_account: false, online_account: null,
  figures: { due: '265.00', overdue: '150.00', pay_by: '2026-12-20', total_spent: '30.00', orders_count: 1, last_purchase_at: '2026-12-20T10:00:00+06:00' },
}
const SALMA = { ...RAHIM, id: 'c-2', code: 'CUS-2', name: 'Salma Begum', group: null, credit_limit: '0.00', credit_limit_from: 'group', figures: { due: '0.00', overdue: '0.00', pay_by: null, total_spent: '0.00', orders_count: 0, last_purchase_at: null } }

function open(path = '/customers', permissions = MANAGER) {
  const queries: URLSearchParams[] = []
  const sent: { path: string; body: Record<string, unknown> }[] = []
  const save = (reply: unknown) => (init: RequestInit, url: URL) => { sent.push({ path: url.pathname.replace('/api/v1', ''), body: JSON.parse(String(init.body)) }); return ok(reply) }
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions })),
    'GET /customers': (_init, url) => { queries.push(url.searchParams); return ok([RAHIM, SALMA], { pagination: { current_page: 1, per_page: 25, total: 2, last_page: 1 } }) },
    'GET /customers/c-1': ok(RAHIM),
    'PATCH /customers/c-1': save(RAHIM),
    'GET /customers/c-1/timeline': ok({ events: [], next_before: null }),
    'GET /customers/c-1/notes': ok([]),
    'GET /customer-groups': ok([MEMBERS, FRIENDS]),
    'POST /customer-groups': save(MEMBERS),
    'PATCH /customer-groups/g-2': save(FRIENDS),
    'GET /loyalty/settings': ok({ is_enabled: false, spend_amount: '100.00', points_per_spend: 1, point_value: '1.00', min_redeem_points: 0 }),
  })
  renderRoutes(routes, path)
  return { queries, sent }
}

describe('CT1: customers on credit', () => {
  it('marks who is overdue, filters and sorts them', async () => {
    const user = userEvent.setup()
    const { queries } = open()
    expect(within(await screen.findByRole('row', { name: /Rahim Uddin/ })).getByText('150.00 overdue')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /Salma Begum/ })).queryByText(/overdue/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('switch', { name: 'Overdue' }))
    await waitFor(() => expect(queries.at(-1)?.get('overdue')).toBe('1'))
    await user.click(screen.getByRole('combobox', { name: 'Sort customers' }))
    await user.click(await screen.findByRole('option', { name: 'Most overdue' }))
    await waitFor(() => expect(queries.at(-1)?.get('sort')).toBe('-overdue'))
  })

  it('without sales.view there is no overdue filter, even from a shared link', async () => {
    const { queries } = open('/customers?overdue=1&sort=-overdue', ['branches.view', 'customers.view'])
    await screen.findByText('Salma Begum')
    expect(screen.queryByRole('switch', { name: 'Overdue' })).not.toBeInTheDocument()
    expect(queries.at(-1)?.has('overdue')).toBe(false)
    expect(queries.at(-1)?.has('sort')).toBe(false)
  })

  it('a member follows the group until they have a limit of their own; 0 is a limit too', async () => {
    const user = userEvent.setup()
    const { sent } = open()
    await user.click(await screen.findByRole('button', { name: 'Edit Rahim Uddin' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Rahim Uddin' })
    const limit = within(dialog).getByLabelText('Credit limit (BDT)')
    expect(limit).toHaveValue('')
    expect(limit).toHaveAttribute('placeholder', '2,000.00')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(sent[0]?.body.credit_limit).toBeNull())

    await user.click(await screen.findByRole('button', { name: 'Edit Rahim Uddin' }))
    const again = await screen.findByRole('dialog', { name: 'Edit Rahim Uddin' })
    await user.type(within(again).getByLabelText('Credit limit (BDT)'), '0')
    await user.click(within(again).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(sent[1]?.body.credit_limit).toBe('0'))
  })

  it('a group has a credit limit and days to pay, both optional', async () => {
    const user = userEvent.setup()
    const { sent, queries } = open()
    await user.click(await screen.findByRole('tab', { name: 'Groups' }))
    expect(await screen.findByRole('row', { name: /Members/ })).toHaveTextContent('BDT 2,000.0015 days to pay')
    expect(screen.getByRole('row', { name: /Friends/ })).toHaveTextContent('No credit')

    await user.click(screen.getByRole('button', { name: 'Edit Friends' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Friends' })
    await user.type(within(dialog).getByLabelText('Credit limit (BDT)'), '500')
    await user.type(within(dialog).getByLabelText('Days to pay'), '400')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await within(dialog).findByText('Whole days, 1–365.')).toBeInTheDocument()
    expect(sent).toHaveLength(0)
    await user.clear(within(dialog).getByLabelText('Days to pay'))
    await user.type(within(dialog).getByLabelText('Days to pay'), '45')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(sent[0]).toMatchObject({ path: '/customer-groups/g-2', body: { credit_limit: '500', credit_days: 45 } }))
    // The customer list shows the limit of the group, so it is read again.
    await waitFor(() => expect(queries).toHaveLength(2))

    await user.click(await screen.findByRole('button', { name: 'New group' }))
    const fresh = await screen.findByRole('dialog', { name: 'New customer group' })
    await user.type(within(fresh).getByLabelText(/^Name/), 'Walkers')
    await user.click(within(fresh).getByRole('button', { name: 'Create group' }))
    await waitFor(() => expect(sent[1]?.body).toMatchObject({ name: 'Walkers', credit_limit: null, credit_days: null }))
  })

  it('the customer page shows the overdue part, its date and where the limit comes from', async () => {
    const user = userEvent.setup()
    open('/customers/c-1')
    expect(await screen.findByText('Pay by 12/20/2026')).toBeInTheDocument()
    expect(screen.getByText('BDT 150.00')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Details' }))
    expect(await screen.findByText(/from the group · 15 days to pay/)).toBeInTheDocument()
  })
})
