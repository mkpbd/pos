import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { changeableIds, rowChanges } from '@/features/web-orders/orders'
import { couriers, orderManager, orderRow, orderViewer, webOrder } from '@/features/web-orders/test-data'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: toastSuccess, message: vi.fn() }) }
})

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 }, status_counts: {} })
const common = { 'GET /shipping/couriers': ok(couriers()), 'GET /geography/districts': ok([]) }

beforeEach(() => {
  toastSuccess.mockReset()
  toastError.mockReset()
})

describe('WO1 row changes', () => {
  it('offers each step by status and payment', () => {
    expect(rowChanges({ status: 'confirmed', payment_status: 'unpaid' })).toEqual(['process', 'back_to_pending', 'cancel'])
    expect(rowChanges({ status: 'processing', payment_status: 'paid' })).toEqual(['back_to_pending'])
    expect(rowChanges({ status: 'pending_confirmation', payment_status: 'unpaid' })).toEqual(['cancel'])
    expect(rowChanges({ status: 'shipped', payment_status: 'unpaid' })).toEqual([])
    expect(rowChanges({ status: 'cancelled', payment_status: 'unpaid' })).toEqual(['delete'])
    const rows = [orderRow({ id: 'a', status: 'confirmed' }), orderRow({ id: 'b', status: 'shipped' }), orderRow({ id: 'c', status: 'processing', payment_status: 'paid' })]
    expect(changeableIds(['a', 'b', 'c'], rows, 'back_to_pending')).toEqual(['a', 'c'])
    expect(changeableIds(['a', 'b', 'c'], rows, 'cancel')).toEqual(['a'])
  })
})

describe('WO1 web orders board', () => {
  it('cancels the selected unpaid orders with a reason and shows each outcome', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    let key: string | null = null
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged([
        orderRow({ status: 'confirmed', payment_method: 'cod' }),
        orderRow({ id: 'wo-2', number: 'WEB-000002', status: 'processing', payment_status: 'paid' }),
        orderRow({ id: 'wo-3', number: 'WEB-000003', status: 'shipped' }),
      ]),
      'POST /web-orders/bulk/cancel': (init) => {
        body = JSON.parse(String(init.body))
        key = new Headers(init.headers).get('Idempotency-Key')
        return ok({ results: [{ id: 'wo-1', number: 'WEB-000001', ok: true }], succeeded: 1, failed: 0 })
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('checkbox', { name: 'Select all orders on this page' }))
    const bar = screen.getByRole('toolbar', { name: 'Selected orders' })
    // Only the unpaid one can be cancelled here; two can go back to pending.
    await user.click(within(bar).getByRole('button', { name: 'Actions' }))
    expect(screen.getByRole('menuitem', { name: 'Back to pending (2)' })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Cancel (1)' }))

    const dialog = await screen.findByRole('dialog', { name: 'Cancel WEB-000001?' })
    const submit = within(dialog).getByRole('button', { name: 'Cancel order' })
    expect(submit).toBeDisabled()
    await user.type(within(dialog).getByRole('textbox', { name: /Reason/ }), '  Fake order ')
    await user.click(submit)

    await waitFor(() => expect(body).toEqual({ order_ids: ['wo-1'], reason: 'Fake order' }))
    expect(key).toBeTruthy()
    const result = await screen.findByRole('dialog', { name: 'Cancel orders' })
    expect(within(result).getByText('1 order cancelled.')).toBeInTheDocument()
  })

  it('a row menu offers the order page steps, greys the ones not reached with why, and runs them', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    let current = webOrder({ status: 'confirmed', status_label: 'Confirmed', payment_method: 'cod', allowed_actions: ['process', 'back_to_pending', 'cancel', 'edit'] })
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['web_orders.view', 'web_orders.manage', 'web_orders.edit', 'shipping.manage'] })),
      ...common,
      'GET /web-orders': () => paged([orderRow({ status: current.status, payment_method: 'cod' })]),
      'GET /web-orders/wo-1': () => ok(current),
      'POST /web-orders/wo-1/back-to-pending': (init) => {
        body = JSON.parse(String(init.body))
        current = { ...current, status: 'pending_confirmation', status_label: 'Awaiting confirmation', allowed_actions: ['confirm', 'cancel', 'edit'] }
        return ok(current)
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('button', { name: 'Actions for WEB-000001' }))
    await screen.findByRole('menuitem', { name: 'Start processing' })
    const items = screen.getAllByRole('menuitem')
    expect(items.map((i) => i.textContent?.trim())).toEqual([
      'Open order', 'Quick view', 'Start processing', 'ShipStart processing first', 'Mark deliveredStart processing first', 'Delivered without courierStart processing first', 'Back to pending', 'Cancel order', 'Edit order', 'Print packing slip', 'Print invoice', 'Delete permanently',
    ])
    expect(screen.getByRole('menuitem', { name: /^Ship/ })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('menuitem', { name: 'Back to pending' }))
    const dialog = await screen.findByRole('dialog', { name: 'Move WEB-000001 back to pending?' })
    await user.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Customer asked to wait')
    await user.click(within(dialog).getByRole('button', { name: 'Back to pending' }))

    await waitFor(() => expect(body).toEqual({ reason: 'Customer asked to wait' }))
    expect(toastSuccess).toHaveBeenCalledWith('WEB-000001 is awaiting confirmation again.')
    // The list shows the new status without a reload.
    expect(await screen.findByText('Awaiting confirmation', { selector: '[data-slot="badge"]' })).toBeInTheDocument()
  })

  it('opens the quick view from a row with the order and its steps', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged([orderRow({ status: 'confirmed', payment_method: 'cod' })]),
      'GET /web-orders/wo-1': ok(webOrder({ status: 'confirmed', status_label: 'Confirmed', payment_method: 'cod', allowed_actions: ['process', 'cancel'] })),
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('button', { name: 'Actions for WEB-000001' }))
    await user.click(screen.getByRole('menuitem', { name: 'Quick view' }))
    const sheet = await screen.findByRole('dialog', { name: /WEB-000001/ })
    expect(within(sheet).getByRole('group', { name: 'Order actions' })).toHaveTextContent('Start processing')
    expect(within(sheet).getByRole('list', { name: 'Status history' })).toBeInTheDocument()
    expect(within(sheet).getByRole('link', { name: 'Open order' })).toHaveAttribute('href', '/web-orders/wo-1')
    await user.click(within(sheet).getByRole('button', { name: 'Start processing' }))
    expect(await screen.findByRole('dialog', { name: 'Start processing WEB-000001?' })).toBeInTheDocument()
  })

  it('explains why a cancelled order cannot be deleted, and deletes a clean one', async () => {
    const user = userEvent.setup()
    let deleted = false
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged([orderRow({ status: 'cancelled' }), orderRow({ id: 'wo-2', number: 'WEB-000002', status: 'cancelled' })]),
      'GET /web-orders/wo-1': ok(webOrder({ status: 'cancelled', allowed_actions: [] })),
      'GET /web-orders/wo-2': ok(webOrder({ id: 'wo-2', number: 'WEB-000002', status: 'cancelled', allowed_actions: ['delete'] })),
      'GET /web-orders/wo-1/permanent': ok({ deletable: false, reason: 'money' }),
      'GET /web-orders/wo-2/permanent': ok({ deletable: true, reason: null }),
      'DELETE /web-orders/wo-2/permanent': () => {
        deleted = true
        return { status: 204 }
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('button', { name: 'Actions for WEB-000001' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete permanently' }))
    const blocked = await screen.findByRole('alertdialog', { name: 'WEB-000001 cannot be deleted' })
    expect(within(blocked).getByText('Money was paid or refunded on it, so it stays for the accounts.')).toBeInTheDocument()
    await user.click(within(blocked).getByRole('button', { name: 'Close' }))

    await user.click(screen.getByRole('button', { name: 'Actions for WEB-000002' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete permanently' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Delete WEB-000002 permanently?' })
    expect(await within(ask).findByText(/removed for good/)).toBeInTheDocument()
    await user.click(within(ask).getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() => expect(deleted).toBe(true))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('WEB-000002 deleted permanently.'))
  })

  it('gives viewers only open, quick view and print in a row menu', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderViewer()),
      ...common,
      'GET /web-orders': paged([orderRow({ status: 'confirmed' })]),
      'GET /web-orders/wo-1': ok(webOrder({ status: 'confirmed', allowed_actions: [] })),
    })
    renderRoutes(routes, '/web-orders')
    await user.click(await screen.findByRole('button', { name: 'Actions for WEB-000001' }))
    await waitFor(() => expect(screen.getAllByRole('menuitem').map((i) => i.textContent?.trim())).toEqual(['Open order', 'Quick view', 'Print packing slip', 'Print invoice']))
  })
})

describe('WO1 order page', () => {
  it('goes back to pending with a reason', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    let current = webOrder({ status: 'confirmed', status_label: 'Confirmed', payment_method: 'cod', allowed_actions: ['process', 'back_to_pending', 'cancel'] })
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders/wo-1': () => ok(current),
      'POST /web-orders/wo-1/back-to-pending': (init) => {
        body = JSON.parse(String(init.body))
        current = { ...current, status: 'pending_confirmation', status_label: 'Awaiting confirmation', allowed_actions: ['confirm', 'cancel'] }
        return ok(current)
      },
    })
    renderRoutes(routes, '/web-orders/wo-1')

    const group = await screen.findByRole('group', { name: 'Order actions' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Start processing', 'Back to pending', 'Cancel order'])
    await user.click(within(group).getByRole('button', { name: 'Back to pending' }))
    const dialog = await screen.findByRole('dialog', { name: 'Move WEB-000001 back to pending?' })
    await user.type(within(dialog).getByRole('textbox', { name: /Reason/ }), 'Wait for Eid')
    await user.click(within(dialog).getByRole('button', { name: 'Back to pending' }))
    await waitFor(() => expect(body).toEqual({ reason: 'Wait for Eid' }))
    expect(toastSuccess).toHaveBeenCalledWith('WEB-000001 is awaiting confirmation again.')
  })

  it('deletes a clean cancelled order and returns to the list', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders/wo-1': ok(webOrder({ status: 'cancelled', status_label: 'Cancelled', allowed_actions: ['delete'] })),
      'GET /web-orders/wo-1/permanent': ok({ deletable: true, reason: null }),
      'DELETE /web-orders/wo-1/permanent': { status: 204 },
      'GET /web-orders': paged([]),
    })
    const { router } = renderRoutes(routes, '/web-orders/wo-1')

    await user.click(await screen.findByRole('button', { name: 'Delete permanently' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Delete WEB-000001 permanently?' })
    expect(await within(ask).findByText(/removed for good/)).toBeInTheDocument()
    await user.click(within(ask).getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('WEB-000001 deleted permanently.'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/web-orders'))
  })
})
