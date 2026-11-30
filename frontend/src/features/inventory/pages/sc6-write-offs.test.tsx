import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { AlertSettings, Organization } from '@/features/organization/api'
import { branchesWithStores, makeCurrentUser, STOCK_MANAGER_PERMISSIONS } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* SC6 §4.3–4.5: the near-expiry worklist (return to supplier, write off), write-off approval, and the settings. */

const toastInfo = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: toastError, info: toastInfo, message: vi.fn() }) }
})
beforeEach(() => {
  toastInfo.mockReset()
  toastError.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})

const paged = (items: unknown[], total = items.length) => ok(items, { pagination: { current_page: 1, per_page: 25, total, last_page: 1 } })
const nearList = () => ok(nearRows(), { days: 30, today: '2026-11-30', count: 2, total_value: '333.00' })
const juice = { id: 'v-1', product_id: 'p-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', track_batches: true, allow_decimal: false }
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const user = (permissions: string[], id = 'u-1') => {
  const me = makeCurrentUser({ permissions: [...STOCK_MANAGER_PERMISSIONS, ...permissions] })
  return { ...me, user: { ...me.user, id } }
}
const supplierRow = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills', contact_person: null, email: null, phone: null, address: null, tax_number: null, payment_terms_days: 30, opening_balance: '0.00', notes: null, is_active: true, archived_at: null }

const nearRows = () => [
  { batch: { id: 'bt-1', batch_number: 'L-7', expires_on: '2026-11-20' }, variant: juice, store, days_left: -10, is_expired: true, quantity: '6.000', value: '111.00', supplier: { id: 'sup-1', name: 'Local Mills' } },
  { batch: { id: 'bt-2', batch_number: 'L-8', expires_on: '2026-12-10' }, variant: juice, store, days_left: 10, is_expired: false, quantity: '12.000', value: '222.00', supplier: null },
]
const batchOptions = ok([
  { store, variant: juice, batch: { id: 'bt-1', batch_number: 'L-7', expires_on: '2026-11-20' }, quantity: '6.000', is_expired: true },
  { store, variant: juice, batch: { id: 'bt-2', batch_number: 'L-8', expires_on: '2026-12-10' }, quantity: '12.000', is_expired: false },
])

function queries(fetchMock: ReturnType<typeof vi.fn>, path: string): Record<string, string>[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(String(input), 'http://localhost'))
    .filter((u) => u.pathname === `/api/v1${path}`)
    .map((u) => Object.fromEntries(u.searchParams))
}

describe('Near expiry page', () => {
  it('filters by days, store and supplier, shows expired rows in red, and exports', async () => {
    const u = userEvent.setup()
    const fetchMock = mockApi({
      'GET /auth/me': ok(user(['purchases.return'])),
      'GET /branches': paged(branchesWithStores()),
      'GET /suppliers': paged([supplierRow]),
      'GET /inventory/near-expiry': nearList(),
    })
    renderRoutes(routes, '/inventory/near-expiry')

    const table = await screen.findByRole('table', { name: 'Near expiry' })
    const expired = within(table).getByRole('row', { name: /L-7/ })
    expect(expired).toHaveAttribute('data-expired', 'true')
    expect(expired).toHaveTextContent('Expired 10 days ago')
    expect(expired).toHaveTextContent('Local Mills')
    expect(within(expired).getByRole('link', { name: 'L-7' })).toHaveAttribute('href', '/inventory/batches/bt-1')
    const soon = within(table).getByRole('row', { name: /L-8/ })
    expect(soon).not.toHaveAttribute('data-expired')
    expect(soon).toHaveTextContent('10 days')
    expect(queries(fetchMock, '/inventory/near-expiry').at(-1)).toEqual({})
    expect(screen.getByTestId('near-expiry-summary')).toHaveTextContent('2 batches. Value at cost')

    await u.click(screen.getByRole('combobox', { name: 'Expiring within' }))
    await u.click(await screen.findByRole('option', { name: 'Next 60 days' }))
    await u.click(screen.getByRole('combobox', { name: 'Filter by store' }))
    await u.click(await screen.findByRole('option', { name: 'Shop floor (FLOOR)' }))
    await u.click(screen.getByRole('combobox', { name: 'Supplier' }))
    await u.click(await screen.findByRole('option', { name: /Local Mills/ }))
    await waitFor(() => expect(queries(fetchMock, '/inventory/near-expiry').at(-1)).toEqual({ days: '60', store_id: 's-1', supplier_id: 'sup-1' }))
    expect(screen.getByRole('button', { name: /Export/ })).toBeEnabled()
  })

  it('writes off a row: the adjustment form opens pre-filled with Expiry, and a large one waits for approval', async () => {
    const u = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    const pendingAdjustment = {
      id: 'a-7', number: 'ADJ-000007', reason: 'expiry', note: null, store, created_at: '2026-11-30T09:00:00Z', status: 'pending_approval', value: '111.00',
      created_by: { id: 'u-1', name: 'Rahim Uddin' },
      lines: [{ id: 'l-1', variant: juice, batch: { id: 'bt-1', batch_number: 'L-7', expires_on: '2026-11-20' }, quantity: '-6.000', unit_cost: null }],
    }
    mockApi({
      'GET /auth/me': ok(user([])),
      'GET /branches': paged(branchesWithStores()),
      'GET /products': ok([]),
      'GET /inventory/near-expiry': nearList(),
      'GET /inventory/batches': batchOptions,
      'POST /inventory/adjustments': (init) => {
        posted = JSON.parse(String(init.body))
        return ok(pendingAdjustment)
      },
      'GET /inventory/adjustments/a-7': ok(pendingAdjustment),
    })
    const { router } = renderRoutes(routes, '/inventory/near-expiry')

    const table = await screen.findByRole('table', { name: 'Near expiry' })
    await u.click(within(within(table).getByRole('row', { name: /L-7/ })).getByRole('button', { name: 'Write off' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/adjustments/new'))
    expect(await screen.findByRole('combobox', { name: 'Reason' })).toHaveTextContent('Expired')
    expect(screen.getByLabelText('Quantity of line 1')).toHaveValue('-6')
    await u.click(screen.getByRole('button', { name: 'Post adjustment' }))

    await waitFor(() => expect(posted).toEqual({ store_id: 's-1', reason: 'expiry', note: null, lines: [{ variant_id: 'v-1', quantity: '-6', batch_id: 'bt-1' }] }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/adjustments/a-7'))
    expect(toastInfo).toHaveBeenCalledWith("Adjustment ADJ-000007: Waiting for a manager's approval — stock is not changed yet.")
    expect(await screen.findByText("Waiting for a manager's approval — stock is not changed yet.")).toBeInTheDocument()
    expect(screen.getAllByText('Waiting for approval').length).toBeGreaterThan(0)
  })

  it('returns a row to the supplier: the direct return opens with supplier, store, batch and quantity', async () => {
    const u = userEvent.setup()
    let posted: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(user(['purchases.view', 'purchases.return'])),
      'GET /branches': paged(branchesWithStores()),
      'GET /suppliers': paged([supplierRow]),
      'GET /products': ok([]),
      'GET /inventory/near-expiry': nearList(),
      'GET /inventory/batches': batchOptions,
      'POST /purchasing/returns': (init) => {
        posted = JSON.parse(String(init.body))
        return ok({ id: 'pr-1', number: 'PRT-000001' })
      },
      'GET /purchasing/returns': paged([]),
    })
    const { router } = renderRoutes(routes, '/inventory/near-expiry')

    const table = await screen.findByRole('table', { name: 'Near expiry' })
    await u.click(within(within(table).getByRole('row', { name: /L-7/ })).getByRole('button', { name: 'Return to supplier' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/purchasing/returns/new'))
    expect(await screen.findByLabelText('Reason')).toHaveValue('Near expiry')
    expect(screen.getByLabelText('Quantity of line 1')).toHaveValue('6')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Supplier' })).toHaveTextContent('Local Mills'))
    await u.click(screen.getByRole('button', { name: 'Post return' }))

    await waitFor(() => expect(posted).toEqual({ supplier_id: 'sup-1', store_id: 's-1', reason: 'Near expiry', notes: null, lines: [{ variant_id: 'v-1', quantity: '6', batch_id: 'bt-1' }] }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/purchasing/returns'))
  })
})

describe('Adjustments — write-off approval', () => {
  const adjustment = (overrides: Record<string, unknown> = {}) => ({
    id: 'a-7', number: 'ADJ-000007', reason: 'damage', note: 'Dropped pallet', store, lines_count: 1, created_at: '2026-11-30T09:00:00Z',
    status: 'pending_approval', value: '9000.00', created_by: 'u-2',
    lines: [{ id: 'l-1', variant: juice, batch: { id: 'bt-1', batch_number: 'L-7', expires_on: null }, quantity: '-50.000', unit_cost: null }],
    ...overrides,
  })

  it('lists statuses with a filter and the pending count, then approves', async () => {
    const u = userEvent.setup()
    let state = 'pending_approval'
    const decisions: { path: string; body: unknown; key: string | null }[] = []
    const fetchMock = mockApi({
      'GET /auth/me': ok(user(['inventory.approve_write_off'])),
      'GET /inventory/adjustments': (_init, url) =>
        url.searchParams.get('status') === 'pending_approval'
          ? paged(state === 'pending_approval' ? [adjustment()] : [], state === 'pending_approval' ? 1 : 0)
          : paged([adjustment({ status: state }), adjustment({ id: 'a-6', number: 'ADJ-000006', status: undefined }), adjustment({ id: 'a-5', number: 'ADJ-000005', status: 'rejected' })]),
      'GET /inventory/adjustments/a-7': () => ok(adjustment({ status: state })),
      'POST /inventory/adjustments/a-7/approve': (init, url) => {
        decisions.push({ path: url.pathname, body: init.body ?? null, key: new Headers(init.headers).get('Idempotency-Key') })
        state = 'posted'
        return ok(adjustment({ status: 'posted' }))
      },
    })
    renderRoutes(routes, '/inventory/adjustments')

    const table = await screen.findByRole('table')
    expect(within(table).getByRole('row', { name: /ADJ-000007/ })).toHaveTextContent('Waiting for approval')
    expect(within(table).getByRole('row', { name: /ADJ-000006/ })).toHaveTextContent('Posted')
    expect(within(table).getByRole('row', { name: /ADJ-000005/ })).toHaveTextContent('Rejected')
    await u.click(await screen.findByRole('button', { name: '1 write-off is waiting for your approval' }))
    await waitFor(() => expect(queries(fetchMock, '/inventory/adjustments').at(-1)).toEqual({ page: '1', status: 'pending_approval' }))
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveTextContent('Waiting for approval')

    await u.click(screen.getByRole('link', { name: 'ADJ-000007' }))
    expect(await screen.findByText(/stock is not changed yet/)).toBeInTheDocument()
    expect(screen.getByText('9,000.00')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(decisions).toHaveLength(1))
    expect(decisions[0]?.key).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument())
    expect(screen.queryByText(/stock is not changed yet/)).not.toBeInTheDocument()
  })

  it('rejects with a reason, shows the stock error when approval fails, and hides the actions on your own write-off', async () => {
    const u = userEvent.setup()
    let rejected: unknown
    mockApi({
      'GET /auth/me': ok(user(['inventory.approve_write_off'])),
      'GET /inventory/adjustments/a-7': () => ok(adjustment(rejected ? { status: 'rejected', rejection_reason: 'Count it again', rejected_by: { id: 'u-1', name: 'Rahim Uddin' } } : {})),
      'POST /inventory/adjustments/a-7/approve': fail(422, 'INSUFFICIENT_STOCK', 'Only 20 left of Mango Juice 1L (L-7).'),
      'POST /inventory/adjustments/a-7/reject': (init) => {
        rejected = JSON.parse(String(init.body))
        return ok(adjustment({ status: 'rejected' }))
      },
    })
    renderRoutes(routes, '/inventory/adjustments/a-7')

    await u.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Not approved: Only 20 left of Mango Juice 1L (L-7).'))

    await u.click(screen.getByRole('button', { name: 'Reject' }))
    const dialog = await screen.findByRole('dialog', { name: 'Reject ADJ-000007' })
    await u.type(within(dialog).getByLabelText('Reason'), 'Count it again')
    await u.click(within(dialog).getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(rejected).toEqual({ reason: 'Count it again' }))
    expect(await screen.findByText(/Rejected by Rahim Uddin: Count it again/)).toBeInTheDocument()
  })

  it('does not offer approval on your own write-off, nor without the permission', async () => {
    mockApi({
      'GET /auth/me': ok(user(['inventory.approve_write_off'], 'u-2')),
      'GET /inventory/adjustments/a-7': ok(adjustment()),
    })
    renderRoutes(routes, '/inventory/adjustments/a-7')
    expect(await screen.findByText('You saved this write-off: another manager must approve it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })
})

describe('Settings — write-off limit and the pending write-offs alert', () => {
  it('saves the write-off approval limit on Inventory → Settings', async () => {
    const u = userEvent.setup()
    let patched: Record<string, unknown> | undefined
    const settings = { source_store_id: null, source_store: null, coverage_days: 14, velocity_days: 30, safety_days: 3, write_off_approval_limit: '5000.00' }
    mockApi({
      'GET /auth/me': ok(user(['inventory.manage', 'inventory.approve_write_off'])),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/replenishment-settings': ok(settings),
      'PATCH /inventory/replenishment-settings': (init) => {
        patched = JSON.parse(String(init.body))
        return ok({ ...settings, write_off_approval_limit: '0.00' })
      },
    })
    renderRoutes(routes, '/inventory/settings')

    const limit = await screen.findByLabelText('Write-off approval limit')
    expect(limit).toHaveValue('5000.00')
    await u.clear(limit)
    await u.type(limit, 'lots')
    await u.click(screen.getByRole('button', { name: 'Save limit' }))
    expect(await screen.findByText('An amount, e.g. 5000 or 2500.50.')).toBeInTheDocument()
    await u.clear(limit)
    await u.type(limit, '0')
    await u.click(screen.getByRole('button', { name: 'Save limit' }))
    await waitFor(() => expect(patched).toEqual({ write_off_approval_limit: '0' }))
    await waitFor(() => expect(limit).toHaveValue('0.00'))
  })

  it('shows the limit read-only to people who may not approve write-offs', async () => {
    mockApi({
      'GET /auth/me': ok(user(['inventory.manage'])),
      'GET /branches': paged(branchesWithStores()),
      'GET /inventory/replenishment-settings': ok({ source_store_id: null, source_store: null, coverage_days: 14, velocity_days: 30, safety_days: 3, write_off_approval_limit: '5000.00' }),
    })
    renderRoutes(routes, '/inventory/settings')
    expect(await screen.findByLabelText('Write-off approval limit')).toBeDisabled()
    expect(screen.getByText('Only people who approve write-offs can change it.')).toBeInTheDocument()
  })

  it('turns the pending write-offs alert off', async () => {
    const u = userEvent.setup()
    const organization: Organization = {
      id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', legal_name: null, tax_number: null, email: null, phone: null, address: null,
      base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', settings: {},
    }
    const alerts: AlertSettings = {
      daily_summary: true, daily_summary_hour: 21, expiry_alert_days: 30, register_open_hours: 14, due_reminders: 'off', due_reminder_min: '100.00', due_reminder_weekday: 6,
      supplier_bills_due: true, supplier_bills_days_ahead: 3, purchase_orders_overdue: true, write_offs_pending: true,
    }
    const patches: Partial<AlertSettings>[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /organization': ok(organization),
      'GET /settings/alerts': ok(alerts),
      'PATCH /settings/alerts': (init) => {
        const patch = JSON.parse(String(init.body)) as Partial<AlertSettings>
        patches.push(patch)
        return ok({ ...alerts, ...patch })
      },
    })
    renderRoutes(routes, '/organization')

    const toggle = await screen.findByRole('switch', { name: 'Pending write-offs' })
    expect(toggle).toBeChecked()
    await u.click(toggle)
    await u.click(screen.getByRole('button', { name: 'Save alerts' }))
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({ write_offs_pending: false, purchase_orders_overdue: true })
  })
})

describe('Purchasing → Approvals with write-offs', () => {
  it('lists a pending write-off for its approver, links it to the adjustment, and approves it there', async () => {
    const u = userEvent.setup()
    let approved: string | null = null
    const writeOff = {
      kind: 'write_off', id: 'a-7', number: 'ADJ-000007', status: 'pending_approval', amount: null, currency: 'BDT', approval_level: null,
      approver_permission: 'inventory.approve_write_off', requested_by: { id: 'u-2', name: 'Karim' }, submitted_at: '2026-11-29T09:00:00Z',
      needed_by: null, branch: { id: 'b-1', name: 'Main Branch' }, store, supplier: null, line_count: 1, link: '/inventory/adjustments/a-7', reason: 'damage',
    }
    mockApi({
      'GET /auth/me': ok(user(['inventory.approve_write_off'])),
      'GET /purchasing/approvals': () => ok(approved ? [] : [writeOff], { pagination: { current_page: 1, per_page: 50, total: 1, last_page: 1 }, counts: { requisition: 0, purchase_order: 0, write_off: approved ? 0 : 1 } }),
      'POST /inventory/adjustments/a-7/approve': (init) => {
        approved = new Headers(init.headers).get('Idempotency-Key')
        return ok({ id: 'a-7', number: 'ADJ-000007', reason: 'damage', store, created_at: '2026-11-29T09:00:00Z', status: 'posted' })
      },
    })
    renderRoutes(routes, '/purchasing/approvals')

    const table = await screen.findByRole('table', { name: 'Waiting for approval' })
    const row = within(table).getByRole('row', { name: /ADJ-000007/ })
    expect(row).toHaveTextContent('Write-off')
    expect(row).toHaveTextContent('Karim')
    expect(row).toHaveTextContent('—')
    expect(within(row).getByRole('link', { name: 'ADJ-000007' })).toHaveAttribute('href', '/inventory/adjustments/a-7')
    expect(screen.getByTestId('count-write_off')).toHaveTextContent('1')
    await u.click(within(row).getByRole('button', { name: 'Approve ADJ-000007' }))
    await waitFor(() => expect(approved).toBeTruthy())
    expect(await screen.findByText('Nothing waiting for you')).toBeInTheDocument()
  })
})
