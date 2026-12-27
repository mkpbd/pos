import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Sale } from '@/features/sales/api'
import { Receipt } from '@/features/sales/components/receipt'
import { catalogManager, makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { storefrontRoutes } from '@/storefront/routes'
import { bootstrapFixture, cartFixture, customerFixture } from '@/storefront/test-fixtures'

/** LOY2: point expiry, tiers, birthday points, points on web orders and the balance on the receipt. */

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: toastSuccess }) }
})

const manager = () => makeCurrentUser({ permissions: ['loyalty.view', 'loyalty.manage', 'customers.view'] })
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body ?? 'null')) as Record<string, unknown>

const settings = {
  is_enabled: true, spend_amount: '100.00', points_per_spend: 2, point_value: '0.50', min_redeem_points: 10,
  expiry_months: null, birthday_points: 0, tiers: [{ name: 'Silver', min_points: 500, bonus_percent: 10 }],
}

beforeEach(() => toastSuccess.mockClear())

describe('Loyalty settings (LOY2)', () => {
  it('saves expiry, birthday points and the tiers', async () => {
    const user = userEvent.setup()
    const bodies: Record<string, unknown>[] = []
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /loyalty/settings': ok(settings),
      'PUT /loyalty/settings': (init) => { bodies.push(bodyOf(init)); return ok({ ...settings, ...bodyOf(init) }) },
    })
    renderRoutes(routes, '/loyalty')

    expect(await screen.findByRole('heading', { name: 'Loyalty program' })).toBeInTheDocument()
    const silver = screen.getByTestId('loyalty-tier')
    expect(within(silver).getByLabelText('Tier name')).toHaveValue('Silver')
    expect(within(silver).getByLabelText('From (lifetime points)')).toHaveValue('500')
    expect(within(silver).getByLabelText('Bonus %')).toHaveValue('10')

    await user.type(screen.getByLabelText('Points expire after (months)'), '12')
    await user.clear(screen.getByLabelText('Birthday points'))
    await user.type(screen.getByLabelText('Birthday points'), '50')
    await user.click(screen.getByRole('button', { name: 'Add tier' }))
    const gold = screen.getAllByTestId('loyalty-tier')[1]!
    await user.type(within(gold).getByLabelText('Tier name'), 'Gold')
    await user.type(within(gold).getByLabelText('From (lifetime points)'), '2000')
    await user.clear(within(gold).getByLabelText('Bonus %'))
    await user.type(within(gold).getByLabelText('Bonus %'), '25')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Loyalty program saved.'))
    expect(bodies).toEqual([{
      is_enabled: true, spend_amount: '100.00', points_per_spend: 2, point_value: '0.50', min_redeem_points: 10,
      expiry_months: 12, birthday_points: 50,
      tiers: [{ name: 'Silver', min_points: 500, bonus_percent: 10 }, { name: 'Gold', min_points: 2000, bonus_percent: 25 }],
    }])
  })

  it('refuses bad months, a duplicate tier name and a bonus over 500 before sending', async () => {
    const user = userEvent.setup()
    let puts = 0
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /loyalty/settings': ok(settings),
      'PUT /loyalty/settings': () => { puts += 1; return fail(422, 'VALIDATION_ERROR', 'Invalid.') },
    })
    renderRoutes(routes, '/loyalty')
    await screen.findByRole('heading', { name: 'Loyalty program' })

    await user.type(screen.getByLabelText('Points expire after (months)'), '121')
    await user.click(screen.getByRole('button', { name: 'Add tier' }))
    const second = screen.getAllByTestId('loyalty-tier')[1]!
    await user.type(within(second).getByLabelText('Tier name'), 'silver')
    await user.type(within(second).getByLabelText('From (lifetime points)'), '900')
    await user.clear(within(second).getByLabelText('Bonus %'))
    await user.type(within(second).getByLabelText('Bonus %'), '501')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('A whole number of months from 1 to 120, or empty for never.')).toBeInTheDocument()
    expect(screen.getByText('Name each tier (unique).')).toBeInTheDocument()
    expect(screen.getByText('A whole number from 0 to 500.')).toBeInTheDocument()
    expect(puts).toBe(0)

    await user.click(within(second).getByRole('button', { name: 'Remove tier silver' }))
    expect(screen.getAllByTestId('loyalty-tier')).toHaveLength(1)
  })

  it('says at the switch why the server refuses it', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /loyalty/settings': ok(settings),
      'PUT /loyalty/settings': fail(422, 'VALIDATION_FAILED', 'Invalid.', { is_enabled: ['Set up the accounts first.'] }),
    })
    renderRoutes(routes, '/loyalty')
    await user.click(await screen.findByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Set up the accounts first.')).toBeInTheDocument()
  })
})

describe('Customer standing (LOY2)', () => {
  it('shows the tier, the next tier and the points about to expire on the loyalty tab', async () => {
    const user = userEvent.setup()
    const customer = {
      id: 'c-1', code: 'CUS-000001', name: 'Rina Akter', phone: '01711-000000', email: null, address: null, tax_number: null, date_of_birth: '1990-05-14',
      group: null, credit_limit: '0.00', opening_balance: '0.00', notes: null, is_active: true, archived_at: null,
    }
    mockApi({
      'GET /auth/me': ok(catalogManager()),
      'GET /customers': ok([customer], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
      'GET /customer-groups': ok([]),
      'GET /loyalty/settings': ok(settings),
      'GET /loyalty/customers/c-1': ok({
        customer: { id: 'c-1', code: 'CUS-000001', name: 'Rina Akter' }, balance: 120, lifetime_earned: 640, lifetime_redeemed: 520,
        tier: { name: 'Silver', bonus_percent: 10 }, next_tier: { name: 'Gold', points_needed: 1360 }, expiring: { points: 30, by: '2027-01-15' },
        transactions: [
          { id: 'lt-2', type: 'birthday', points: 50, balance_after: 120, value: null, source_type: 'birthday', source_id: null, source_number: '2026', notes: null, created_at: '2026-05-14T03:00:00Z' },
          { id: 'lt-1', type: 'expiry', points: -20, balance_after: 70, value: null, source_type: 'expiry', source_id: null, source_number: '2025-05-01', notes: null, created_at: '2026-05-01T03:00:00Z' },
        ],
      }),
      'GET /customers/c-1': ok({ ...customer, online_account: null }),
      'GET /customers/c-1/web-activity': ok({ account: null, orders: { count: 0, total_spent: '0.00', last_order_at: null, average_order: null }, returns_count: 0, reviews: { count: 0, pending: 0 }, wishlist_count: 0, cart: null, recent_orders: [] }),
    })
    renderRoutes(routes, '/customers')

    await user.click(await screen.findByRole('button', { name: 'Account of Rina Akter' }))
    await user.click(await screen.findByRole('tab', { name: 'Loyalty points' }))

    const standing = await screen.findByTestId('loyalty-standing')
    expect(standing).toHaveTextContent('Silver tier (+10 % on every earn)')
    expect(standing).toHaveTextContent('1360 more points to Gold')
    expect(standing).toHaveTextContent(/30 points expire by .*2027/)
    expect(screen.getByText('Birthday points')).toBeInTheDocument()
    expect(screen.getByText('Expired')).toBeInTheDocument()
  })
})

describe('Receipt points (LOY2)', () => {
  function sale(loyalty: Sale['receipt']['loyalty'], customer: Sale['customer'] = { id: 'c-1', code: 'CUS-000001', name: 'Rina Akter' } as Sale['customer']): Sale {
    return {
      id: 'sa-1', number: 'INV-MAIN-000001', status: 'completed', sold_at: '2026-10-31T06:00:00Z',
      store: { id: 's-1', code: 'FLOOR', name: 'Shop floor' }, branch: { id: 'b-1', name: 'Main Branch' }, customer, cashier: { id: 'u-4', name: 'Pos Cashier' },
      tax_mode: 'exclusive', currency: 'BDT', subtotal: '50.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', total: '50.00',
      paid_total: '50.00', change_total: '0.00', due_total: '0.00', cancelled_at: null, cancelled_by: null, cancellation_reason: null,
      notes: null, invoice_discount: null, cost_total: null, lines: [], returns: [], payments: [],
      receipt: { organization_name: 'Corner Shop', header: null, footer: null, branch: null, timezone: 'Asia/Dhaka', loyalty },
    } as unknown as Sale
  }

  it('prints the points earned, the balance with the tier and the points expiring', () => {
    render(<Receipt sale={sale({ earned: 12, redeemed: 0, balance: 132, point_value: '0.50', tier: 'Gold', expiring: { points: 30, by: '2027-01-15' } })} format="80mm" />)

    const receipt = screen.getByTestId('receipt')
    expect(receipt).toHaveTextContent('Points earned12')
    expect(receipt).toHaveTextContent('Points balance132 (Gold)')
    expect(receipt).toHaveTextContent('Points expiring by 2027-01-1530')
  })

  it('prints nothing about points when the sale earned none and the customer has none', () => {
    render(<Receipt sale={sale({ earned: 0, redeemed: 0, balance: 0, point_value: '0.50', tier: null, expiring: null })} format="80mm" />)
    expect(screen.getByTestId('receipt')).not.toHaveTextContent('Points')

    render(<Receipt sale={sale(null)} format="a4" />)
    expect(screen.getAllByTestId('receipt')[1]).not.toHaveTextContent('Points')
  })
})

describe('Storefront account points (LOY2)', () => {
  it('shows the shopper their points, tier, next tier and expiring points', async () => {
    mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture()),
      'GET /store/homepage': ok({ sections: [], preview: false }),
      'GET /store/account/me': ok(customerFixture({ loyalty: { balance: 1250, lifetime_earned: 1800, point_value: '0.50', tier: { name: 'Silver', bonus_percent: 10 }, next_tier: { name: 'Gold', points_needed: 200 }, expiring: { points: 40, by: '2027-01-15' }, expiry_months: 12 } })),
      'GET /store/cart': ok(cartFixture()),
      'GET /store/wishlist': ok({ items: [] }),
    })
    renderRoutes(storefrontRoutes, '/account')

    const points = await screen.findByTestId('account-points')
    expect(points).toHaveTextContent('1,250 loyalty points')
    expect(points).toHaveTextContent('Silver')
    expect(points).toHaveTextContent('200 more points to Gold.')
    expect(points).toHaveTextContent(/40 points expire by .*2027\./)
  })

  it('shows no points block when the shop has no program', async () => {
    mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture()),
      'GET /store/homepage': ok({ sections: [], preview: false }),
      'GET /store/account/me': ok(customerFixture({ loyalty: null })),
      'GET /store/cart': ok(cartFixture()),
      'GET /store/wishlist': ok({ items: [] }),
    })
    renderRoutes(storefrontRoutes, '/account')

    expect(await screen.findByText(/Signed in as/)).toBeInTheDocument()
    expect(screen.queryByTestId('account-points')).not.toBeInTheDocument()
  })
})
