import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { AlertSettings, Organization } from '@/features/organization/api'
import { daysLateLabel, toExpectedDelivery } from '@/features/purchasing/deliveries'
import { makeCurrentUser, stockManager } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** SC5 §3: late-delivery tracking — Expected deliveries, the PO detail's date history and follow-ups, supplier quality, the overdue alert. */

const toastSuccess = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: toastSuccess, error: vi.fn(), message: vi.fn() }) }
})
beforeEach(() => toastSuccess.mockReset())

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const viewer = () => makeCurrentUser({ permissions: ['branches.view', 'purchases.view'] })

const supplier = { id: 'sup-1', code: 'SUP-000001', name: 'Local Mills' }
const supplierRow = { ...supplier, contact_person: null, email: 'orders@mills.test', phone: null, address: null, tax_number: null, payment_terms_days: 30, opening_balance: '0.00', notes: null, is_active: true, archived_at: null }
const store = { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' }
const juice = { id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L', unit_code: 'pcs', allow_decimal: false, track_batches: false }

const lateRow = {
  id: 'po-7', number: 'PO-000007', supplier, branch: { id: 'b-1', name: 'Main Branch' }, currency: 'BDT',
  expected_date: '2026-11-27', original_expected_date: '2026-11-20', days_late: 3,
  open_lines: 2, open_quantity: '15.000', open_value: '1500.00', reminder_count: 1,
  last_follow_up: { id: 'f-1', kind: 'note', note: 'Truck left Chattogram', next_follow_up_on: null, by: { id: 'u-1', name: 'Rina Buyer' }, created_at: '2026-11-29T05:00:00Z' },
}
const todayRow = { ...lateRow, id: 'po-8', number: 'PO-000008', expected_date: '2026-11-30', original_expected_date: null, days_late: 0, last_follow_up: null, reminder_count: 0 }

describe('Expected deliveries helpers', () => {
  it('normalises a row (flat or with the PO nested) and labels days late', () => {
    const row = toExpectedDelivery(lateRow)
    expect(row).toMatchObject({ id: 'po-7', number: 'PO-000007', days_late: 3, open_lines: 2, reminder_count: 1, original_expected_date: '2026-11-20' })
    expect(row.last_follow_up).toMatchObject({ note: 'Truck left Chattogram', by: { name: 'Rina Buyer' } })
    expect(toExpectedDelivery({ purchase_order: { id: 'po-9', number: 'PO-000009' }, days_late: '2' })).toMatchObject({ id: 'po-9', number: 'PO-000009', days_late: 2, last_follow_up: null })
    expect(daysLateLabel(1)).toBe('1 day late')
    expect(daysLateLabel(3)).toBe('3 days late')
    expect(daysLateLabel(0)).toBe('Due today')
    expect(daysLateLabel(-2)).toBe('Due in 2 days')
  })
})

describe('Expected deliveries page', () => {
  it('opens on Overdue, shows days late in red, switches tabs and offers the export', async () => {
    const user = userEvent.setup()
    const views: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/expected-deliveries': (_init, url) => {
        views.push(url.searchParams.get('view'))
        return paged(url.searchParams.get('view') === 'today' ? [todayRow] : [lateRow])
      },
    })
    renderRoutes(routes, '/purchasing/expected-deliveries')

    expect(await screen.findByRole('link', { name: 'PO-000007' })).toHaveAttribute('href', '/purchasing/orders/po-7')
    expect(views[0]).toBe('overdue')
    expect(within(screen.getByRole('navigation', { name: 'Purchasing sections' })).getByRole('link', { name: 'Expected deliveries' })).toHaveAttribute('aria-current', 'page')
    const late = screen.getByTestId('days-late-po-7')
    expect(late).toHaveTextContent('3 days late')
    expect(late).toHaveClass('text-destructive')
    const row = screen.getByRole('row', { name: 'PO-000007' })
    expect(row).toHaveTextContent('originally 2026-11-20')
    expect(row).toHaveTextContent('1,500.00')
    expect(row).toHaveTextContent('Truck left Chattogram')
    expect(screen.getByRole('button', { name: 'Export' })).toBeEnabled()

    await user.click(screen.getByRole('tab', { name: 'Today' }))
    expect(await screen.findByRole('link', { name: 'PO-000008' })).toBeInTheDocument()
    expect(views).toContain('today')
    expect(screen.getByTestId('days-late-po-8')).toHaveTextContent('Due today')
    expect(screen.getByTestId('days-late-po-8')).not.toHaveClass('text-destructive')
  })

  it('changes the date with a reason and adds a follow-up from the row actions', async () => {
    const user = userEvent.setup()
    let patched: unknown
    let followUp: unknown
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/expected-deliveries': paged([lateRow]),
      'PATCH /purchasing/orders/po-7/expected-date': (init) => {
        patched = JSON.parse(String(init.body))
        return ok({})
      },
      'POST /purchasing/orders/po-7/follow-ups': (init) => {
        followUp = JSON.parse(String(init.body))
        return ok({})
      },
    })
    renderRoutes(routes, '/purchasing/expected-deliveries')

    await user.click(await screen.findByRole('button', { name: 'Actions for PO-000007' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Change date' }))
    let dialog = await screen.findByRole('dialog', { name: 'Change expected date of PO-000007' })
    expect(within(dialog).getByLabelText('New expected date')).toHaveValue('2026-11-27')
    await user.click(within(dialog).getByRole('button', { name: 'Change date' }))
    expect(await within(dialog).findByText('Give a reason.')).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('New expected date'), { target: { value: '2026-12-05' } })
    await user.type(within(dialog).getByLabelText('Reason'), 'Port congestion')
    await user.click(within(dialog).getByRole('button', { name: 'Change date' }))
    await waitFor(() => expect(patched).toEqual({ expected_date: '2026-12-05', reason: 'Port congestion' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toastSuccess).toHaveBeenCalledWith('PO-000007 now expected on 2026-12-05.')

    await user.click(screen.getByRole('button', { name: 'Actions for PO-000007' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Add follow-up' }))
    dialog = await screen.findByRole('dialog', { name: 'Follow up PO-000007' })
    await user.type(within(dialog).getByLabelText('Note'), 'Called: arriving Monday')
    fireEvent.change(within(dialog).getByLabelText('Next follow-up (optional)'), { target: { value: '2026-12-01' } })
    await user.click(within(dialog).getByRole('button', { name: 'Add follow-up' }))
    await waitFor(() => expect(followUp).toEqual({ note: 'Called: arriving Monday', next_follow_up_on: '2026-12-01' }))
  })

  it('tells the user when the supplier was already reminded today (429)', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/expected-deliveries': paged([lateRow]),
      'GET /suppliers/sup-1': ok(supplierRow),
      'POST /purchasing/orders/po-7/remind': fail(429, 'REMINDER_ALREADY_SENT', 'Already reminded today.'),
    })
    renderRoutes(routes, '/purchasing/expected-deliveries')

    await user.click(await screen.findByRole('button', { name: 'Actions for PO-000007' }))
    await user.click(await screen.findByRole('menuitem', { name: 'E-mail reminder' }))
    const dialog = await screen.findByRole('dialog', { name: 'E-mail a reminder for PO-000007' })
    await waitFor(() => expect(within(dialog).getByLabelText('To')).toHaveValue('orders@mills.test'))
    await user.click(within(dialog).getByRole('button', { name: 'Send reminder' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A reminder was already e-mailed for this order today. Try again tomorrow.')
  })

  it('hides the actions without purchases.manage', async () => {
    mockApi({ 'GET /auth/me': ok(viewer()), 'GET /purchasing/expected-deliveries': paged([lateRow]) })
    renderRoutes(routes, '/purchasing/expected-deliveries')

    expect(await screen.findByRole('link', { name: 'PO-000007' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions for PO-000007' })).not.toBeInTheDocument()
  })
})

describe('Purchase order detail — date history and follow-ups', () => {
  const order = {
    id: 'po-7', number: 'PO-000007', status: 'ordered', supplier, store, currency: 'BDT', subtotal: '1500.00', tax_total: '0.00', total: '1500.00',
    notes: null, created_at: '2026-11-10T00:00:00Z', order_date: '2026-11-10', expected_date: '2026-12-05', original_expected_date: '2026-11-20', ordered_at: '2026-11-10T00:00:00Z',
    lines: [{ id: 'pol-1', variant: juice, quantity: '15.000', received_quantity: '0.000', unit_cost: '100.0000', tax_rate: '0.0000', line_subtotal: '1500.00', line_tax: '0.00', line_total: '1500.00' }],
    // As GET /purchasing/orders/{id} sends it: the tracking nested.
    delivery_tracking: {
      original_expected_date: '2026-11-20',
      expected_date_history: [
        { id: 'h-1', from_date: '2026-11-20', to_date: '2026-11-27', reason: 'Supplier short of stock', by: { id: 'u-1', name: 'Rina Buyer' }, created_at: '2026-11-18T04:00:00Z' },
        { id: 'h-2', from_date: '2026-11-27', to_date: '2026-12-05', reason: 'Port congestion', by: { id: 'u-1', name: 'Rina Buyer' }, created_at: '2026-11-28T04:00:00Z' },
      ],
      follow_ups: [{ id: 'f-1', kind: 'reminder', note: 'Reminder e-mailed to orders@mills.test', next_follow_up_on: '2026-12-01', by: { id: 'u-1', name: 'Rina Buyer' }, created_at: '2026-11-29T05:00:00Z' }],
      reminder_count: 1,
    },
  }

  it('shows "originally", the date changes and follow-ups, and e-mails a reminder', async () => {
    const user = userEvent.setup()
    let reminded: unknown
    mockApi({
      'GET /auth/me': ok(stockManager()),
      'GET /purchasing/orders/po-7': ok(order),
      'GET /suppliers/sup-1': ok(supplierRow),
      'POST /purchasing/orders/po-7/remind': (init) => {
        reminded = JSON.parse(String(init.body))
        return ok({ emailed_to: 'orders@mills.test' })
      },
    })
    renderRoutes(routes, '/purchasing/orders/po-7')

    expect(await screen.findByText('(originally 2026-11-20)')).toBeInTheDocument()
    const changes = screen.getByRole('list', { name: 'Expected date changes' })
    expect(within(changes).getAllByRole('listitem')).toHaveLength(2)
    expect(changes).toHaveTextContent('2026-11-27 → 2026-12-05')
    expect(changes).toHaveTextContent('Port congestion')
    expect(changes).toHaveTextContent('Rina Buyer')
    const followUps = screen.getByRole('list', { name: 'Follow-ups' })
    expect(followUps).toHaveTextContent('Reminder e-mailed to orders@mills.test')
    expect(followUps).toHaveTextContent('next follow-up 2026-12-01')
    expect(screen.getByRole('button', { name: 'Change date' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add follow-up' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'E-mail reminder' }))
    const dialog = await screen.findByRole('dialog', { name: 'E-mail a reminder for PO-000007' })
    expect(dialog).toHaveTextContent('due on 2026-12-05')
    await waitFor(() => expect(within(dialog).getByLabelText('To')).toHaveValue('orders@mills.test'))
    await user.type(within(dialog).getByLabelText('Message (optional)'), 'Please confirm the new date.')
    await user.click(within(dialog).getByRole('button', { name: 'Send reminder' }))
    await waitFor(() => expect(reminded).toEqual({ to: 'orders@mills.test', message: 'Please confirm the new date.' }))
    expect(toastSuccess).toHaveBeenCalledWith('Reminder for PO-000007 e-mailed to orders@mills.test.')
  })

  it('shows no tracking actions on a received order', async () => {
    mockApi({ 'GET /auth/me': ok(stockManager()), 'GET /purchasing/orders/po-7': ok({ ...order, status: 'received', original_expected_date: null, delivery_tracking: { original_expected_date: null, expected_date_history: [], follow_ups: [] } }) })
    renderRoutes(routes, '/purchasing/orders/po-7')

    expect(await screen.findByRole('heading', { name: 'PO-000007' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change date' })).not.toBeInTheDocument()
    expect(screen.queryByText(/originally/)).not.toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Follow-ups' })).not.toBeInTheDocument()
  })
})

describe('Supplier performance — quality', () => {
  const metrics = {
    orders: 6, spend: '48250.50', on_time_rate: '83.33', fill_rate: '97.5', avg_lead_days: '3.25', return_rate: '1.2', quality_rate: '96.25', price_change_pct: '4.04',
    quote_response_rate: '100', quotes_won: 2, score: '88.6',
  }

  it('shows the quality rate column and sorts by it', async () => {
    const user = userEvent.setup()
    const sorts: (string | null)[] = []
    mockApi({
      'GET /auth/me': ok(viewer()),
      'GET /purchasing/supplier-performance': (_init, url) => {
        sorts.push(url.searchParams.get('sort'))
        return paged([{ supplier, ...metrics }])
      },
    })
    renderRoutes(routes, '/purchasing/supplier-performance')

    const table = await screen.findByRole('table', { name: 'Supplier performance' })
    expect(within(table).getByRole('columnheader', { name: /Quality/ })).toBeInTheDocument()
    expect(within(table).getByRole('row', { name: /Local Mills/ })).toHaveTextContent('96.3%')
    await user.click(within(table).getByRole('button', { name: /Quality/ }))
    await waitFor(() => expect(sorts).toContain('-quality_rate'))
  })

  it('shows the quality KPI and the rejections on the supplier page', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['branches.view', 'suppliers.view', 'purchases.view'] })),
      'GET /suppliers/sup-1': ok({ ...supplierRow, email: null }),
      'GET /purchasing/supplier-products': paged([]),
      'GET /purchasing/suppliers/sup-1/performance': ok({
        supplier, date_from: '2026-09-01', date_to: '2026-11-30', metrics, trend: [], problem_deliveries: [],
        rejections: [{
          line_id: 'grl-1', goods_receipt: { id: 'gr-1', number: 'GRN-000001' }, date: '2026-11-21', variant: { id: 'v-1', product_name: 'Mango Juice 1L', variant_name: null, sku: 'JUICE-1L' },
          delivered_quantity: '10.000', rejected_quantity: '2.000', rejection_reason: 'damaged', rejection_reason_label: 'Damaged', rejection_note: 'Crushed cartons',
        }],
      }),
    })
    renderRoutes(routes, '/suppliers/sup-1')

    await user.click(await screen.findByRole('tab', { name: 'Performance' }))
    expect(await screen.findByTestId('kpi-quality')).toHaveTextContent('96.3%')
    const rejections = screen.getByRole('table', { name: 'Rejections' })
    expect(within(rejections).getByRole('link', { name: 'GRN-000001' })).toHaveAttribute('href', '/purchasing/receipts/gr-1')
    const row = within(rejections).getByRole('row', { name: /Mango Juice 1L/ })
    expect(row).toHaveTextContent('2 of 10')
    expect(row).toHaveTextContent('Damaged')
    expect(row).toHaveTextContent('Crushed cartons')
  })
})

describe('Alerts → Overdue purchase orders', () => {
  const organization: Organization = {
    id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', legal_name: null, tax_number: null, email: null, phone: null, address: null,
    base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', settings: {},
  }
  const settings = (): AlertSettings => ({
    daily_summary: true, daily_summary_hour: 21, expiry_alert_days: 30, register_open_hours: 14, due_reminders: 'off', due_reminder_min: '100.00', due_reminder_weekday: 6,
    supplier_bills_due: true, supplier_bills_days_ahead: 3, purchase_orders_overdue: true,
  })

  it('turns the overdue purchase order alert off', async () => {
    document.cookie = 'XSRF-TOKEN=t'
    const user = userEvent.setup()
    const patches: Partial<AlertSettings>[] = []
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /organization': ok(organization),
      'GET /settings/alerts': ok(settings()),
      'PATCH /settings/alerts': (init) => {
        const patch = JSON.parse(String(init.body)) as Partial<AlertSettings>
        patches.push(patch)
        return ok({ ...settings(), ...patch })
      },
    })
    renderRoutes(routes, '/organization')

    const toggle = await screen.findByRole('switch', { name: 'Overdue purchase orders' })
    expect(toggle).toBeChecked()
    await user.click(toggle)
    await user.click(screen.getByRole('button', { name: 'Save alerts' }))
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({ purchase_orders_overdue: false, supplier_bills_due: true })
  })
})
