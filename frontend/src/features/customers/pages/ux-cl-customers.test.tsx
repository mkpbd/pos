import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { useSessionStore } from '@/stores/session-store'
import { branchesWithStores, makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** UX-CL-01 – UX-CL-05: the Customers, Loyalty & Gift cards UI/UX review (docs/audit/modules/customers-loyalty-ui-ux-improvement.md). */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

const customer = {
  id: 'c-1', code: 'CUS-000001', name: 'Rina Akter', phone: '01711000000', email: null, address: null, tax_number: null,
  group: null, credit_limit: '0.00', opening_balance: '0.00', notes: null, is_active: true, archived_at: null, store_credit_balance: '500.00',
}
const loyaltySettings = { is_enabled: true, spend_amount: '100.00', points_per_spend: 1, point_value: '1.00', min_redeem_points: 0, expiry_months: null, birthday_points: 0, tiers: [] }

const as = (permissions: string[]) => makeCurrentUser({ permissions: ['branches.view', 'customers.view', ...permissions] })

function customersApi(permissions: string[], extra: Parameters<typeof mockApi>[0] = {}) {
  mockApi({
    'GET /auth/me': ok(as(permissions)),
    'GET /branches': ok(branchesWithStores(), { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }),
    'GET /customers': paged([customer]),
    'GET /customer-groups': ok([]),
    'GET /loyalty/settings': ok(loyaltySettings),
    'GET /loyalty/balances': ok({ 'c-1': 120 }),
    'GET /loyalty/customers/c-1': ok({ customer: { id: 'c-1', code: 'CUS-000001', name: 'Rina Akter' }, balance: 120, lifetime_earned: 120, lifetime_redeemed: 0, transactions: [] }),
    'GET /customers/c-1': ok({ ...customer, online_account: null }),
    'GET /customers/c-1/web-activity': ok({ account: null, orders: { count: 0, total_spent: '0.00', last_order_at: null, average_order: null }, returns_count: 0, reviews: { count: 0, pending: 0 }, wishlist_count: 0, cart: null, recent_orders: [] }),
    'GET /customers/c-1/store-credit': ok({ balance: '500.00', currency: 'BDT', last_activity_at: null }),
    'GET /customers/c-1/store-credit/entries': paged([]),
    ...extra,
  })
}

async function openAccount(user: ReturnType<typeof userEvent.setup>) {
  renderRoutes(routes, '/customers')
  await user.click(await screen.findByRole('button', { name: 'Account of Rina Akter' }))
  return screen.findByRole('dialog')
}

/** A stray click outside the open window: on the dimmed backdrop around it. */
async function pressOutside() {
  const backdrop = document.querySelector('[data-slot="dialog-overlay"]')
  if (!backdrop) throw new Error('no dialog backdrop')
  await userEvent.setup({ pointerEventsCheck: 0 }).click(backdrop)
}

describe('UX-CL customers', () => {
  beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))

  it('UX-CL-01: a points adjustment shows the balance it leads to before it is posted', async () => {
    const user = userEvent.setup()
    customersApi(['loyalty.view', 'loyalty.manage'])
    const sheet = await openAccount(user)
    // Without the statement permissions the sheet opens on the loyalty tab.
    expect(within(sheet).getByRole('tab', { name: 'Loyalty points' })).toHaveAttribute('aria-selected', 'true')

    expect(await within(sheet).findByText('Negative to deduct.')).toBeInTheDocument()
    const field = within(sheet).getByLabelText('Points (±)')
    await user.type(field, '50')
    expect(within(sheet).getByTestId('points-after')).toHaveTextContent('Balance after: 120 → 170')
    await user.clear(field)
    await user.type(field, '-50')
    expect(within(sheet).getByTestId('points-after')).toHaveTextContent('Balance after: 120 → 70')
  })

  it('UX-CL-01: a store credit adjustment shows the balance it leads to before it is posted', async () => {
    const user = userEvent.setup()
    customersApi(['store_credit.view', 'store_credit.manage'])
    const sheet = await openAccount(user)
    const card = within(sheet).getByRole('region', { name: 'Store credit' })
    await within(card).findByTestId('store-credit-balance')

    await user.click(within(card).getByRole('button', { name: 'Adjust' }))
    const dialog = await screen.findByRole('dialog', { name: 'Adjust store credit' })
    expect(within(dialog).getByText('Negative to deduct.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText(/Amount/), '-50')
    expect(within(dialog).getByTestId('credit-after')).toHaveTextContent('Balance after: BDT 500.00 → BDT 450.00')
    await user.clear(within(dialog).getByLabelText(/Amount/))
    await user.type(within(dialog).getByLabelText(/Amount/), '100')
    expect(within(dialog).getByTestId('credit-after')).toHaveTextContent('Balance after: BDT 500.00 → BDT 600.00')
  })

  it('UX-CL-02: the customer form marks Name required and survives a click outside; Esc still closes it', async () => {
    const user = userEvent.setup()
    customersApi(['customers.create', 'customers.manage'])
    renderRoutes(routes, '/customers')

    await user.click(await screen.findByRole('button', { name: 'New customer' }))
    const dialog = await screen.findByRole('dialog', { name: 'New customer' })
    expect(within(dialog).getByText('Fields marked * are required.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-required', 'true')
    await user.type(within(dialog).getByLabelText('Name'), 'Karim Traders')
    await pressOutside()

    expect(screen.getByRole('dialog', { name: 'New customer' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Karim Traders')
    // No opening-balance warning on a new customer.
    expect(within(dialog).queryByText(/owes now/)).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New customer' })).not.toBeInTheDocument())
  })

  it('UX-CL-03: editing a customer says that the opening balance changes what they owe', async () => {
    const user = userEvent.setup()
    customersApi(['customers.create', 'customers.manage'])
    renderRoutes(routes, '/customers')

    await user.click(await screen.findByRole('button', { name: 'Edit Rina Akter' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Changes what Rina Akter owes now; the change is recorded.')).toBeInTheDocument()
  })

  it('UX-CL-04: an empty filtered customer list offers Clear filters', async () => {
    const user = userEvent.setup()
    customersApi([], { 'GET /customers': paged([]) })
    const { router } = renderRoutes(routes, '/customers?search=zzz')

    expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('No customers found')).toBeInTheDocument()
    expect(router.state.location.search).toBe('')
    expect(screen.getByRole('textbox', { name: 'Search customers' })).toHaveValue('')
  })
})

describe('UX-CL gift cards', () => {
  it('UX-CL-04: an empty filtered gift card list offers Clear filters', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['gift_cards.view'] })),
      'GET /gift-cards': paged([]),
    })
    const { router } = renderRoutes(routes, '/gift-cards?status=void')

    expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('No gift cards found')).toBeInTheDocument()
    expect(router.state.location.search).toBe('')
  })
})

describe('UX-CL loyalty settings', () => {
  it('UX-CL-05: asks before leaving unsaved settings, and not after saving', async () => {
    const user = userEvent.setup()
    let saved: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['loyalty.view', 'loyalty.manage', 'customers.view'] })),
      'GET /loyalty/settings': () => ok(saved ? { ...loyaltySettings, ...saved } : loyaltySettings),
      'PUT /loyalty/settings': (init) => {
        saved = JSON.parse(String(init.body)) as Record<string, unknown>
        return ok({ ...loyaltySettings, ...saved })
      },
      'GET /customers': paged([]),
      'GET /customer-groups': ok([]),
    })
    const { router } = renderRoutes(routes, '/loyalty')

    const minimum = await screen.findByLabelText('Minimum points per redemption')
    await user.clear(minimum)
    await user.type(minimum, '50')
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Customers' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/loyalty')
    expect(screen.getByLabelText('Minimum points per redemption')).toHaveValue('50')

    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saved).toMatchObject({ min_redeem_points: 50 }))
    await user.click(within(screen.getByRole('main')).getByRole('link', { name: 'Customers' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/customers'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
