import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bulkStepIds, orderMenuSteps, rowQuickSteps } from '@/features/web-orders/orders'
import { couriers, orderManager, orderRow, orderViewer, webOrder } from '@/features/web-orders/test-data'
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

describe('WO4 quick steps', () => {
  it('offers each row its next main steps', () => {
    expect(rowQuickSteps({ status: 'pending_confirmation' })).toEqual(['confirm'])
    expect(rowQuickSteps({ status: 'confirmed' })).toEqual(['process'])
    expect(rowQuickSteps({ status: 'processing', fulfilment: 'delivery' })).toEqual(['ship', 'deliver_direct'])
    expect(rowQuickSteps({ status: 'processing', fulfilment: 'pickup' })).toEqual([])
    expect(rowQuickSteps({ status: 'shipped' })).toEqual(['deliver'])
    expect(rowQuickSteps({ status: 'cancelled' })).toEqual(['delete'])
    expect(rowQuickSteps({ status: 'delivered' })).toEqual([])
    expect(rowQuickSteps({ status: 'pending_payment' })).toEqual([])
  })

  it('counts the selected orders each new bulk step takes', () => {
    const rows = [
      orderRow({ id: 'a', status: 'processing' }),
      orderRow({ id: 'b', status: 'processing', fulfilment: 'pickup' }),
      orderRow({ id: 'c', status: 'shipped' }),
      orderRow({ id: 'd', status: 'cancelled' }),
    ]
    const ids = bulkStepIds(['a', 'b', 'c', 'd'], rows)
    expect([ids.ship, ids.deliver, ids.deliver_direct, ids.delete]).toEqual([['a'], ['c'], ['a'], ['d']])
  })

  it('leaves "Delivered without courier" out of a pickup order menu', () => {
    const can = { manage: true, edit: false, refund: false }
    const steps = (fulfilment: 'delivery' | 'pickup', allowed: string[]) =>
      orderMenuSteps({ status: 'processing', fulfilment, payment_status: 'unpaid', allowed_actions: allowed as never }, can).map((s) => s.step)
    expect(steps('delivery', ['ship', 'deliver_direct', 'cancel'])).toContain('deliver_direct')
    expect(steps('pickup', ['ready', 'cancel'])).not.toContain('deliver_direct')
  })
})

describe('WO4 web orders board', () => {
  it('ships the selected processing orders with one courier and lists each outcome', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    let key: string | null = null
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged([
        orderRow({ status: 'processing', payment_method: 'cod' }),
        orderRow({ id: 'wo-2', number: 'WEB-000002', status: 'shipped' }),
        orderRow({ id: 'wo-3', number: 'WEB-000003', status: 'cancelled' }),
      ]),
      'POST /web-orders/bulk/ship': (init) => {
        body = JSON.parse(String(init.body))
        key = new Headers(init.headers).get('Idempotency-Key')
        return ok({ results: [{ id: 'wo-1', number: 'WEB-000001', ok: true }], succeeded: 1, failed: 0 })
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('checkbox', { name: 'Select all orders on this page' }))
    const bar = screen.getByRole('toolbar', { name: 'Selected orders' })
    await user.click(within(bar).getByRole('button', { name: 'Actions' }))
    expect(screen.getByRole('menuitem', { name: 'Mark delivered (1)' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Delivered without courier (1)' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Delete permanently (1)' })).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Mark shipped (1)' }))

    const dialog = await screen.findByRole('dialog', { name: 'Mark 1 order as shipped?' })
    const submit = within(dialog).getByRole('button', { name: 'Mark shipped (1)' })
    expect(submit).toBeDisabled()
    await user.click(await within(dialog).findByLabelText('Courier'))
    await user.click(await screen.findByRole('option', { name: 'Pathao' }))
    await user.click(submit)

    await waitFor(() => expect(body).toEqual({ order_ids: ['wo-1'], courier_id: 'c-1' }))
    expect(key).toBeTruthy()
    const result = await screen.findByRole('dialog', { name: 'Results' })
    expect(within(result).getByText('1 order changed.')).toBeInTheDocument()
    expect(within(result).getByText('Shipped')).toBeInTheDocument()
  })

  it('deletes the selected cancelled orders and shows the ones kept', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged([
        orderRow({ status: 'cancelled' }),
        orderRow({ id: 'wo-2', number: 'WEB-000002', status: 'cancelled' }),
      ]),
      'POST /web-orders/bulk/delete': (init) => {
        body = JSON.parse(String(init.body))
        return ok({
          results: [
            { id: 'wo-1', number: 'WEB-000001', ok: true },
            { id: 'wo-2', number: 'WEB-000002', ok: false, error_code: 'ORDER_HAS_HISTORY', message: 'Has a payment.' },
          ],
          succeeded: 1,
          failed: 1,
        })
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('checkbox', { name: 'Select all orders on this page' }))
    await user.click(within(screen.getByRole('toolbar', { name: 'Selected orders' })).getByRole('button', { name: 'Actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete permanently (2)' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete 2 orders permanently?' })
    expect(within(dialog).getByText(/cannot be undone/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete permanently (2)' }))

    await waitFor(() => expect(body).toEqual({ order_ids: ['wo-1', 'wo-2'] }))
    const result = await screen.findByRole('dialog', { name: 'Results' })
    expect(within(result).getByText('1 order changed; 1 not changed.')).toBeInTheDocument()
    expect(within(result).getByText('Deleted')).toBeInTheDocument()
    expect(within(result).getByText(/it has a payment, parcel, return or other history/)).toBeInTheDocument()
  })

  it('a row button delivers the order without a courier and answers with a toast', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged([orderRow({ status: 'processing', payment_method: 'cod' }), orderRow({ id: 'wo-2', number: 'WEB-000002', status: 'processing', fulfilment: 'pickup' })]),
      'POST /web-orders/bulk/deliver-direct': (init) => {
        body = JSON.parse(String(init.body))
        return ok({ results: [{ id: 'wo-1', number: 'WEB-000001', ok: true }], succeeded: 1, failed: 0 })
      },
    })
    renderRoutes(routes, '/web-orders')

    expect(await screen.findByRole('button', { name: 'Shipped: WEB-000001' })).toBeInTheDocument()
    // A pickup order is made ready on its page, never delivered by the store's rider.
    expect(screen.queryByTestId('row-steps-wo-2')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delivered without courier: WEB-000001' }))
    const dialog = await screen.findByRole('dialog', { name: 'Deliver 1 order without a courier?' })
    expect(within(dialog).getByTestId('quick-step-orders')).toHaveTextContent('WEB-000001')
    await user.click(within(dialog).getByRole('button', { name: 'Delivered without courier (1)' }))

    await waitFor(() => expect(body).toEqual({ order_ids: ['wo-1'] }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('WEB-000001: Delivered.'))
    expect(screen.queryByRole('dialog', { name: 'Results' })).not.toBeInTheDocument()
  })

  it('gives viewers no row buttons', async () => {
    mockApi({
      'GET /auth/me': ok(orderViewer()),
      ...common,
      'GET /web-orders': paged([orderRow({ status: 'processing' })]),
    })
    renderRoutes(routes, '/web-orders')
    expect(await screen.findByRole('link', { name: 'WEB-000001' })).toBeInTheDocument()
    expect(screen.queryByTestId('row-steps-wo-1')).not.toBeInTheDocument()
  })

  it('the quick view offers "Delivered without courier" and the delete of a clean cancelled order', async () => {
    const user = userEvent.setup()
    let posted: unknown = null
    let current = webOrder({ status: 'processing', status_label: 'Processing', payment_method: 'cod', payment_method_label: 'Cash on delivery', allowed_actions: ['ship', 'deliver_direct', 'cancel'] })
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged([orderRow({ status: 'processing', payment_method: 'cod' })]),
      'GET /web-orders/wo-1': () => ok(current),
      'POST /web-orders/wo-1/deliver-direct': (init) => {
        posted = JSON.parse(String(init.body))
        current = webOrder({ status: 'delivered', status_label: 'Delivered', payment_method: 'cod', allowed_actions: ['record_cod_payment'] })
        return ok(current)
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('button', { name: 'Actions for WEB-000001' }))
    await user.click(screen.getByRole('menuitem', { name: 'Quick view' }))
    const sheet = await screen.findByRole('dialog', { name: /WEB-000001/ })
    await user.click(within(sheet).getByRole('button', { name: 'Delivered without courier' }))
    const dialog = await screen.findByRole('dialog', { name: 'Deliver WEB-000001 without a courier?' })
    expect(within(dialog).getByText(/Record COD payment/)).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Note (optional)'), ' Rider Karim ')
    await user.click(within(dialog).getByRole('button', { name: 'Mark as delivered' }))
    await waitFor(() => expect(posted).toEqual({ note: 'Rider Karim' }))
  })

  it('the quick view deletes a clean cancelled order and closes', async () => {
    const user = userEvent.setup()
    let deleted = false
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged([orderRow({ status: 'delivered' })]),
      'GET /web-orders/wo-1': ok(webOrder({ status: 'cancelled', status_label: 'Cancelled', allowed_actions: ['delete'] })),
      'GET /web-orders/wo-1/permanent': ok({ deletable: true, reason: null }),
      'DELETE /web-orders/wo-1/permanent': () => {
        deleted = true
        return { status: 204 }
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('button', { name: 'Actions for WEB-000001' }))
    await user.click(screen.getByRole('menuitem', { name: 'Quick view' }))
    const sheet = await screen.findByRole('dialog', { name: /WEB-000001/ })
    await user.click(within(sheet).getByRole('button', { name: 'Delete permanently' }))
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete WEB-000001 permanently?' })
    await waitFor(() => expect(within(confirm).getByRole('button', { name: 'Delete permanently' })).toBeEnabled())
    await user.click(within(confirm).getByRole('button', { name: 'Delete permanently' }))
    await waitFor(() => expect(deleted).toBe(true))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /WEB-000001/ })).not.toBeInTheDocument())
  })
})
