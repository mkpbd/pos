import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { candidate, candidatesReply } from '@/features/cod-remittances/test-data'
import type { WebOrder } from '@/features/web-orders/api'
import { districts, divisions, orderClerk } from '@/features/web-orders/order-entry-test-data'
import { couriers, orderManager, orderRow, remitter, webOrder } from '@/features/web-orders/test-data'
import { returnsManager, webReturn } from '@/features/web-returns/test-data'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: vi.fn(), message: vi.fn() }) }
})

/** UX-WO-01..05: the Web orders & Shipping UI/UX review fixes (docs/audit/modules/web-orders-shipping-ui-ux-improvement.md). */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const overlay = () => document.querySelector('[data-slot="dialog-overlay"]') as Element
const NOTE = 'Fields marked * are required.'

describe('New order asks before a typed order is dropped (UX-WO-01)', () => {
  const api = () => mockApi({
    'GET /auth/me': ok(orderClerk()),
    'GET /geography/divisions': ok(divisions),
    'GET /geography/districts': ok(districts),
    'GET /web-orders/phone-report': ok({ phone: '', orders: 0, delivered: 0, returned: 0, cancelled: 0, in_progress: 0, success_rate: null, last_order_at: null, blocked: false, block_reason: null }),
    'GET /web-orders': paged([]),
    'GET /shipping/couriers': ok([]),
  })

  it('leaves an untouched form at once', async () => {
    const user = userEvent.setup()
    api()
    const { router } = renderRoutes(routes, '/web-orders/new')
    expect(await screen.findByRole('heading', { name: 'New order' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Cancel' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/web-orders'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('asks before Cancel or a link drops a typed order, and keeps it on Cancel', async () => {
    const user = userEvent.setup()
    api()
    const { router } = renderRoutes(routes, '/web-orders/new')
    expect(await screen.findByRole('heading', { name: 'New order' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Name'), 'Ayesha Rahman')

    await user.click(screen.getByRole('link', { name: 'Cancel' }))
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/web-orders/new')
    expect(screen.getByLabelText('Name')).toHaveValue('Ayesha Rahman')

    act(() => { void router.navigate('/web-orders') })
    await user.click(within(await screen.findByRole('alertdialog', { name: 'Leave without saving?' })).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/web-orders'))
  })
})

describe('New remittance keeps ticked orders (UX-WO-02)', () => {
  it('asks before a courier change clears the ticked orders, and before leaving', async () => {
    const user = userEvent.setup()
    const asked: string[] = []
    mockApi({
      'GET /auth/me': ok(remitter()),
      'GET /shipping/couriers': ok(couriers()),
      'GET /cod-remittances/candidates': (_init: RequestInit, url: URL) => {
        asked.push(url.searchParams.get('courier_id') ?? '')
        return url.searchParams.get('courier_id') === 'c-1'
          ? candidatesReply([
            candidate({ id: 'wo-1', number: 'WEB-000001', amount: '1560.00', total: '1560.00' }),
            candidate({ id: 'wo-2', number: 'WEB-000002', amount: '1000.00', total: '1000.00' }),
          ])
          : candidatesReply([])
      },
      'GET /cod-remittances': paged([]),
    })
    const { router } = renderRoutes(routes, '/cod-remittances/new')

    await user.click(await screen.findByLabelText('Courier that paid'))
    await user.click(await screen.findByRole('option', { name: 'Pathao' }))
    const table = await screen.findByRole('table', { name: 'Orders to remit' })
    await user.click(within(table).getByRole('checkbox', { name: 'Select all orders on this page' }))
    expect(screen.getByTestId('running-total')).toHaveTextContent('2 orders selected')

    await user.click(screen.getByLabelText('Courier that paid'))
    await user.click(await screen.findByRole('option', { name: 'Steadfast' }))
    let confirm = await screen.findByRole('alertdialog', { name: 'Switch to Steadfast?' })
    expect(confirm).toHaveTextContent('The 2 ticked orders are cleared')
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('running-total')).toHaveTextContent('2 orders selected')
    expect(asked).not.toContain('c-2')

    act(() => { void router.navigate('/cod-remittances') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/cod-remittances/new')

    await user.click(screen.getByLabelText('Courier that paid'))
    await user.click(await screen.findByRole('option', { name: 'Steadfast' }))
    confirm = await screen.findByRole('alertdialog', { name: 'Switch to Steadfast?' })
    await user.click(within(confirm).getByRole('button', { name: 'Switch courier' }))
    expect(await screen.findByText('Nothing to collect')).toBeInTheDocument()
    expect(screen.getByTestId('running-total')).toHaveTextContent('0 orders selected')
  })
})

describe('Order and return action windows mark what is required (UX-WO-03)', () => {
  it('marks the courier when shipping and keeps the window on a stray click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /web-orders/wo-1': ok(webOrder({ status: 'processing', status_label: 'Processing', payment_method: 'cod', payment_method_label: 'Cash on delivery', allowed_actions: ['ship', 'cancel'] })),
      'GET /shipping/couriers': ok(couriers()),
    })
    renderRoutes(routes, '/web-orders/wo-1')

    await user.click(await screen.findByRole('button', { name: 'Ship' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ship WEB-000001' })
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(await within(dialog).findByLabelText('Courier')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByLabelText('Tracking number (optional)')).not.toHaveAttribute('aria-required')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'Ship WEB-000001' })).toBeInTheDocument()
  })

  it('marks the reason and Paid back by when cancelling a paid order, and keeps a typed reason on a stray click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    const paid: WebOrder = webOrder({ status: 'confirmed', status_label: 'Confirmed', payment_status: 'paid', paid_total: '1560.00', refunded_total: '0.00', allowed_actions: ['process', 'cancel'] })
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['web_orders.view', 'web_orders.manage', 'web_orders.refund'] })),
      'GET /web-orders/wo-1': ok(paid),
    })
    renderRoutes(routes, '/web-orders/wo-1')

    await user.click(await screen.findByRole('button', { name: 'Cancel order' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cancel WEB-000001?' })
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Reason')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByRole('combobox', { name: 'Paid back by' })).toHaveAttribute('aria-required', 'true')

    await user.type(within(dialog).getByLabelText('Reason'), 'Customer changed mind')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'Cancel WEB-000001?' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Reason')).toHaveValue('Customer changed mind')
  })

  it('shows no note where nothing is required', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /web-orders/wo-1': ok(webOrder({ status: 'pending_confirmation', status_label: 'Awaiting confirmation', allowed_actions: ['confirm', 'cancel'] })),
    })
    renderRoutes(routes, '/web-orders/wo-1')
    await user.click(await screen.findByRole('button', { name: 'Confirm order' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByText(NOTE)).not.toBeInTheDocument()
  })

  it('marks the reason when rejecting a return and keeps it on a stray click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(returnsManager()),
      'GET /web-order-returns/rt-1': ok(webReturn()),
    })
    renderRoutes(routes, '/web-returns/rt-1')

    await user.click(await screen.findByRole('button', { name: 'Reject' }))
    const dialog = await screen.findByRole('dialog', { name: 'Reject RTN-WEB-000001?' })
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Reason')).toHaveAttribute('aria-required', 'true')
    await user.type(within(dialog).getByLabelText('Reason'), 'Used item')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'Reject RTN-WEB-000001?' })).toBeInTheDocument()
  })

  it('marks Paid back by when recording a return refund', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(returnsManager()),
      'GET /web-order-returns/rt-1': ok(webReturn({ status: 'received', status_label: 'Received' })),
    })
    renderRoutes(routes, '/web-returns/rt-1')

    await user.click(await screen.findByRole('button', { name: 'Record refund' }))
    const dialog = await screen.findByRole('dialog', { name: 'Record refund for RTN-WEB-000001' })
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: 'Paid back by' })).toHaveAttribute('aria-required', 'true')
  })
})

describe('Bulk confirm asks once first (UX-WO-04)', () => {
  it('sends nothing until the reminder is confirmed', async () => {
    const user = userEvent.setup()
    const sent: unknown[] = []
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': ok(couriers()),
      'GET /geography/districts': ok([]),
      'GET /web-orders': paged([
        orderRow({ id: 'wo-1', number: 'WEB-000001', status: 'pending_confirmation', payment_method: 'cod' }),
        orderRow({ id: 'wo-2', number: 'WEB-000002', status: 'pending_confirmation', payment_method: 'cod' }),
      ]),
      'POST /web-orders/bulk/confirm': (init: RequestInit) => {
        sent.push(JSON.parse(String(init.body)))
        return ok([{ id: 'wo-1', number: 'WEB-000001', ok: true }, { id: 'wo-2', number: 'WEB-000002', ok: true }])
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('checkbox', { name: 'Select all orders on this page' }))
    const toolbar = screen.getByRole('toolbar', { name: 'Selected orders' })
    await user.click(within(toolbar).getByRole('button', { name: 'Actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Confirm (2)' }))
    let ask = await screen.findByRole('alertdialog', { name: 'Confirm 2 orders?' })
    expect(ask).toHaveTextContent('Only orders whose customers you have spoken with')
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(sent).toEqual([])

    await user.click(within(toolbar).getByRole('button', { name: 'Actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Confirm (2)' }))
    ask = await screen.findByRole('alertdialog', { name: 'Confirm 2 orders?' })
    await user.click(within(ask).getByRole('button', { name: 'Confirm 2' }))
    await waitFor(() => expect(sent).toEqual([{ ids: ['wo-1', 'wo-2'] }]))
  })
})

describe('Zone and courier windows keep their work (UX-WO-05)', () => {
  it('marks the zone name and keeps ticked districts on a stray click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/zones': ok([]),
      'GET /geography/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: 'ঢাকা' }]),
      'GET /geography/districts': ok([{ id: 26, division_id: 3, name: 'Dhaka', name_bn: 'ঢাকা' }, { id: 47, division_id: 3, name: 'Gazipur', name_bn: 'গাজীপুর' }]),
    })
    renderRoutes(routes, '/storefront/shipping')

    await user.click(await screen.findByRole('button', { name: 'New zone' }))
    const dialog = await screen.findByRole('dialog', { name: 'New shipping zone' })
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Zone name')).toHaveAttribute('aria-required', 'true')
    await user.click(await within(dialog).findByRole('checkbox', { name: 'Gazipur' }))
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'New shipping zone' })).toBeInTheDocument()
    expect(within(dialog).getByRole('checkbox', { name: 'Gazipur' })).toBeChecked()
  })

  it('marks the courier name and keeps the window on a stray click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': ok(couriers()),
    })
    renderRoutes(routes, '/storefront/shipping/couriers')

    await user.click(await screen.findByRole('button', { name: 'New courier' }))
    const dialog = await screen.findByRole('dialog', { name: 'New courier' })
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-required', 'true')
    await user.type(within(dialog).getByLabelText('Name'), 'Sundarban')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'New courier' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Sundarban')
  })
})
