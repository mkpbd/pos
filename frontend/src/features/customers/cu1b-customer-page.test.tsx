import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** CU1b: the customer page — figures, one timeline a page at a time, staff notes, who sees what. */

const MANAGER = ['branches.view', 'customers.view', 'customers.create', 'customers.manage', 'sales.view', 'payments.collect']
const loyaltyOff = { is_enabled: false, spend_amount: '100.00', points_per_spend: 1, point_value: '1.00', min_redeem_points: 0 }
const RAHIM = {
  id: 'c-1', code: 'CUS-0001', name: 'Rahim Uddin', phone: '01711000000', email: null, address: 'Mirpur 10', tax_number: null, date_of_birth: null, notes: null,
  group: { id: 'g-1', name: 'VIP', discount_percent: '5.00' }, credit_limit: '1000.00', opening_balance: '250.00', is_active: true, archived_at: null,
  created_at: '2026-01-05T10:00:00+06:00', has_online_account: false, online_account: null, whatsapp_reminder_url: null,
  figures: { due: '265.00', total_spent: '30.00', orders_count: 1, last_purchase_at: '2026-12-20T10:00:00+06:00' },
}
const ADMIN = { id: 'u-1', name: 'Admin Akter' }
const FIRST = {
  events: [
    { key: 'sms:m-1', type: 'sms', at: '2026-12-22T09:00:00.000000+00:00', id: 'm-1', kind: 'due_reminder', status: 'sent', text: 'Dear Rahim, your due is 265 Tk.', actor: null },
    { key: 'payment:p-1', type: 'payment', at: '2026-12-21T09:00:00.000000+00:00', id: 'p-1', number: 'PAY-0001', amount: '5.00', currency: 'BDT', kind: 'cash', text: 'Slip 7', actor: ADMIN },
    { key: 'sale:s-1', type: 'sale', at: '2026-12-20T04:00:00.000000+00:00', id: 's-1', number: 'INV-0001', amount: '30.00', due: '20.00', currency: 'BDT', status: 'completed', actor: ADMIN },
  ],
  next_before: '2026-12-01T00:00:00.000000+00:00',
}
const OLDER = { events: [{ key: 'joined:c-1', type: 'joined', at: '2026-01-05T04:00:00.000000+00:00', id: 'c-1', actor: null }], next_before: null }
const note = (id: string, body: string, extra: Record<string, unknown> = {}) => ({
  id, body, is_pinned: false, created_at: '2026-12-21T10:00:00+06:00', updated_at: '2026-12-21T10:00:00+06:00', author: ADMIN, can_change: true, ...extra,
})

function open(permissions = MANAGER, customer: Record<string, unknown> = RAHIM, extra: Parameters<typeof mockApi>[0] = {}) {
  const timeline: URLSearchParams[] = []
  const api = mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions })),
    'GET /customers/c-1': ok(customer),
    'GET /customers/c-1/timeline': (_init, url) => { timeline.push(url.searchParams); return ok(url.searchParams.has('before') ? OLDER : FIRST) },
    'GET /customers/c-1/notes': ok([note('n-1', 'Ask before giving credit', { is_pinned: true }), note('n-2', 'Written by someone else', { can_change: false })]),
    'GET /customer-groups': ok([]),
    'GET /loyalty/settings': ok(loyaltyOff),
    ...extra,
  })
  const view = renderRoutes(routes, '/customers/c-1')
  return { ...view, api, timeline }
}

describe('CU1b: customer page', () => {
  it('shows the figures and one timeline, older events a page at a time', async () => {
    const user = userEvent.setup()
    const { timeline } = open()
    expect(await screen.findByRole('heading', { name: 'Rahim Uddin' })).toBeInTheDocument()
    expect(screen.getByText('CUS-0001 · 01711000000')).toBeInTheDocument()
    expect(screen.getByText('BDT 265.00')).toBeInTheDocument()
    expect(screen.getByText('VIP')).toBeInTheDocument()

    const events = await screen.findAllByTestId('timeline-event')
    expect(events.map((e) => e.dataset.type)).toEqual(['sms', 'payment', 'sale'])
    expect(within(events[2]!).getByRole('link', { name: 'INV-0001' })).toHaveAttribute('href', '/sales/s-1')
    expect(within(events[2]!).getByText('Due BDT 20.00')).toBeInTheDocument()
    expect(within(events[1]!).getByText(/Slip 7/)).toBeInTheDocument()
    expect(within(events[0]!).getByText('Dear Rahim, your due is 265 Tk.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show older' }))
    await waitFor(() => expect(screen.getAllByTestId('timeline-event')).toHaveLength(4))
    expect(timeline.at(-1)?.get('before')).toBe('2026-12-01T00:00:00.000000+00:00')
    expect(screen.getByText('Became a customer')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument()
  })

  it('opens from the list by the name, with the way back to the filtered list', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: MANAGER })),
      'GET /customers': ok([RAHIM], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
      'GET /customers/c-1': ok(RAHIM),
      'GET /customers/c-1/timeline': ok(OLDER),
      'GET /customers/c-1/notes': ok([]),
      'GET /customer-groups': ok([]),
      'GET /loyalty/settings': ok(loyaltyOff),
    })
    const { router } = renderRoutes(routes, '/customers?due=1')
    await user.click(await screen.findByRole('link', { name: 'Rahim Uddin' }))
    expect(await screen.findByRole('heading', { name: 'Rahim Uddin' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/customers/c-1')
    expect(screen.getByRole('link', { name: 'All customers' })).toHaveAttribute('href', '/customers?due=1')
  })

  it('adds, pins and removes staff notes; notes by others cannot be changed', async () => {
    const user = userEvent.setup()
    const calls: { method: string; path: string; body: unknown }[] = []
    const record = (method: string, path: string) => (init: RequestInit) => {
      calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : null })
      return method === 'DELETE' ? { status: 204 } : ok(note('n-3', 'Prefers delivery after 5pm'))
    }
    open(MANAGER, RAHIM, {
      'POST /customers/c-1/notes': record('POST', '/customers/c-1/notes'),
      'PATCH /customer-notes/n-1': record('PATCH', '/customer-notes/n-1'),
      'DELETE /customer-notes/n-1': record('DELETE', '/customer-notes/n-1'),
    })
    const notes = await screen.findAllByTestId('customer-note')
    expect(notes).toHaveLength(2)
    expect(within(notes[1]!).queryByRole('button', { name: 'Remove note' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add note' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Write the note first.')
    await user.type(screen.getByPlaceholderText(/Only staff see notes/), 'Prefers delivery after 5pm')
    await user.click(screen.getByRole('checkbox', { name: 'Pin to top' }))
    await user.click(screen.getByRole('button', { name: 'Add note' }))
    await waitFor(() => expect(calls[0]).toEqual({ method: 'POST', path: '/customers/c-1/notes', body: { body: 'Prefers delivery after 5pm', is_pinned: true } }))

    await user.click(within(notes[0]!).getByRole('button', { name: 'Unpin' }))
    await waitFor(() => expect(calls[1]).toEqual({ method: 'PATCH', path: '/customer-notes/n-1', body: { is_pinned: false } }))

    await user.click(within(notes[0]!).getByRole('button', { name: 'Remove note' }))
    const confirm = await screen.findByRole('alertdialog')
    await user.click(within(confirm).getByRole('button', { name: 'Remove note' }))
    await waitFor(() => expect(calls[2]?.method).toBe('DELETE'))
  })

  it('shows only what the user may see', async () => {
    open(['branches.view', 'customers.view'], { ...RAHIM, figures: undefined })
    expect(await screen.findByRole('heading', { name: 'Rahim Uddin' })).toBeInTheDocument()
    await screen.findAllByTestId('customer-note')
    expect(screen.queryByText('BDT 265.00')).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Statement' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add note' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Receive payment' })).not.toBeInTheDocument()
  })

  it('an archived customer opens, with restore instead of edit', async () => {
    const user = userEvent.setup()
    open(MANAGER, { ...RAHIM, archived_at: '2026-12-24T10:00:00+06:00' })
    expect(await screen.findByText('Archived')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More for Rahim Uddin' }))
    expect(await screen.findByRole('menuitem', { name: 'Restore' })).toBeInTheDocument()
  })
})
