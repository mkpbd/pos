import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const MANAGER = ['branches.view', 'customers.view', 'customers.create', 'customers.manage', 'sales.view']
const person = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, code: `CUS-${id}`, name, phone: null, email: null, address: null, tax_number: null, group: null, credit_limit: '0.00', opening_balance: '0.00', notes: null,
  is_active: true, archived_at: null, created_at: '2026-01-05T10:00:00+06:00', online_account: null, has_online_account: false, merged_into: null,
  figures: { due: '0.00', total_spent: '0.00', orders_count: 0, last_purchase_at: null }, ...extra,
})
const RAHIM = person('1', 'Rahim Uddin', { phone: '01711000000', figures: { due: '265.00', total_spent: '30.00', orders_count: 1, last_purchase_at: null } })
const ONLINE = person('2', 'Rahim', {
  email: 'rahim@example.test', has_online_account: true,
  online_account: { email: 'rahim@example.test', phone: '01711000000', email_verified_at: null, phone_verified_at: null, last_login_at: null, status: 'active', created_at: '2026-02-01T10:00:00+06:00' },
})
const PAGE = (total: number) => ({ pagination: { current_page: 1, per_page: 25, total, last_page: 1 } })
const GROUP = { matches: [{ type: 'phone', value: '01711000000' }], size: 2, customers: [RAHIM, ONLINE] }

function setup(path: string, permissions = MANAGER, extra: Parameters<typeof mockApi>[0] = {}) {
  const merges: { into: string; body: unknown }[] = []
  let merged = false
  const merge = (into: string, kept: unknown) => (init: RequestInit) => {
    merges.push({ into, body: JSON.parse(String(init.body)) })
    merged = true
    return ok(kept)
  }
  const detail = (id: string, c: unknown) => ({
    [`GET /customers/${id}`]: ok(c),
    [`GET /customers/${id}/timeline`]: ok({ events: [], next_before: null }),
    [`GET /customers/${id}/notes`]: ok([]),
  })
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions })),
    'GET /customers': (_i, url) => ok(url.searchParams.get('search') === 'karim' ? [person('3', 'Karim')] : [RAHIM, ONLINE], PAGE(2)),
    'GET /customers/duplicates': () => (merged ? ok([], PAGE(0)) : ok([GROUP], PAGE(1))),
    'GET /customers/1/merge-preview': (_i, url) => ok({ into: RAHIM, from: url.searchParams.get('from') === '3' ? person('3', 'Karim', { phone: '01812345678' }) : ONLINE, moves: [{ table: 'orders', count: 4 }, { table: 'customer_accounts', count: 1 }] }),
    'GET /customers/2/merge-preview': ok({ into: ONLINE, from: RAHIM, moves: [{ table: 'sales', count: 1 }] }),
    'POST /customers/1/merge': merge('1', RAHIM),
    'POST /customers/2/merge': merge('2', ONLINE),
    'GET /customer-groups': ok([]),
    'GET /loyalty/settings': ok({ is_enabled: false, tiers: [] }),
    ...detail('1', RAHIM), ...detail('2', ONLINE),
    ...extra,
  })
  return { ...renderRoutes(routes, path), merges }
}

describe('CU1c: duplicate customers', () => {
  it('lists probable duplicates and merges one into the oldest after a clear yes', async () => {
    const user = userEvent.setup()
    const { merges } = setup('/customers')
    await user.click(await screen.findByRole('tab', { name: 'Duplicates' }))
    const group = await screen.findByTestId('duplicate-group')
    expect(within(group).getByText('01711000000', { selector: '[data-slot=badge]' })).toBeInTheDocument()
    expect(within(group).getByText('Oldest')).toBeInTheDocument()

    await user.click(within(group).getByRole('button', { name: 'Compare and merge Rahim (CUS-2)' }))
    const dialog = await screen.findByRole('dialog', { name: 'Merge customers' })
    expect(await within(dialog).findByRole('radio', { name: 'Keep Rahim Uddin (CUS-1)' })).toBeChecked()
    expect(within(dialog).getByText('Moves from CUS-2 to CUS-1')).toBeInTheDocument()
    expect(within(dialog).getByTestId('merge-moves')).toHaveTextContent('Web orders: 4')
    expect(within(dialog).getByText(/Whoever signs in as rahim@example.test · 01711000000 will see the orders and chats of both/)).toBeInTheDocument()

    const go = within(dialog).getByRole('button', { name: 'Merge' })
    expect(go).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: /same person/ }))
    await user.click(go)
    await waitFor(() => expect(merges).toEqual([{ into: '1', body: { from: '2' } }]))
    expect(await screen.findByText('No duplicates found')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the other one when chosen, and asks for the yes again', async () => {
    const user = userEvent.setup()
    const { merges, router } = setup('/customers/1')
    await user.click(await screen.findByRole('button', { name: 'More for Rahim Uddin' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Merge a duplicate' }))
    const dialog = await screen.findByRole('dialog', { name: 'Merge customers' })
    // The likely duplicate is offered without searching; the customer itself is not.
    await user.click(await within(dialog).findByRole('button', { name: /^Rahim ?CUS-2/ }))
    expect(within(dialog).queryByRole('button', { name: /Rahim Uddin/ })).not.toBeInTheDocument()

    await user.click(await within(dialog).findByRole('checkbox', { name: /same person/ }))
    await user.click(within(dialog).getByRole('radio', { name: 'Keep Rahim (CUS-2)' }))
    expect(await within(dialog).findByText('Moves from CUS-1 to CUS-2')).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: /same person/ })).not.toBeChecked()
    await user.click(within(dialog).getByRole('checkbox', { name: /same person/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Merge' }))
    await waitFor(() => expect(merges).toEqual([{ into: '2', body: { from: '1' } }]))
    // The page of the merged customer gives way to the one that was kept.
    await waitFor(() => expect(router.state.location.pathname).toBe('/customers/2'))
  })

  it('finds anyone by name and says which phone number is not kept', async () => {
    const user = userEvent.setup()
    setup('/customers/1', MANAGER, { 'GET /customers/duplicates': ok([], PAGE(0)) })
    await user.click(await screen.findByRole('button', { name: 'More for Rahim Uddin' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Merge a duplicate' }))
    const dialog = await screen.findByRole('dialog', { name: 'Merge customers' })
    expect(await within(dialog).findByText(/Nobody has the same phone number/)).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Find the other customer'), 'karim')
    await user.click(await within(dialog).findByRole('button', { name: /Karim/ }))
    expect(await within(dialog).findByText(/01812345678 is not kept as a contact detail/)).toBeInTheDocument()
  })

  it('says so when the server refuses, and nothing is lost', async () => {
    const user = userEvent.setup()
    const refused = vi.spyOn(toast, 'error')
    setup('/customers', MANAGER, { 'POST /customers/1/merge': { status: 422, body: { success: false, error: { code: 'CUSTOMER_MERGED', message: 'CUS-2 was already merged into another customer.', details: {} }, meta: {} } } })
    await user.click(await screen.findByRole('tab', { name: 'Duplicates' }))
    await user.click(await screen.findByRole('button', { name: 'Compare and merge Rahim (CUS-2)' }))
    await user.click(await screen.findByRole('checkbox', { name: /same person/ }))
    await user.click(screen.getByRole('button', { name: 'Merge' }))
    await waitFor(() => expect(refused).toHaveBeenCalledWith('CUS-2 was already merged into another customer.'))
    expect(screen.getByRole('dialog', { name: 'Merge customers' })).toBeInTheDocument()
  })

  it('a merged duplicate leads to the kept customer and cannot be restored', async () => {
    setup('/customers/2', MANAGER, { 'GET /customers/2': ok({ ...ONLINE, archived_at: '2026-12-27T10:00:00+06:00', merged_into: { id: '1', code: 'CUS-1', name: 'Rahim Uddin' } }) })
    expect(await screen.findByRole('link', { name: 'Merged into Rahim Uddin (CUS-1)' })).toHaveAttribute('href', '/customers/1')
    expect(screen.queryByRole('button', { name: 'More for Rahim' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add note' })).not.toBeInTheDocument()
  })

  it('is only there with customers.manage', async () => {
    setup('/customers', ['branches.view', 'customers.view', 'customers.create'])
    expect(await screen.findByRole('tab', { name: 'Groups' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Duplicates' })).not.toBeInTheDocument()
  })
})
