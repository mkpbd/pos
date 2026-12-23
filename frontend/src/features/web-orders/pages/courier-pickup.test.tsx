import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Courier } from '@/features/shipping/api'
import type { WebOrder } from '@/features/web-orders/api'
import { pickupRequestIds } from '@/features/web-orders/orders'
import { couriers, orderManager, orderRow, shipment, webOrder } from '@/features/web-orders/test-data'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const toastSuccess = vi.hoisted(() => vi.fn())
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: toastSuccess, message: vi.fn() }) }
})

beforeEach(() => {
  toastSuccess.mockReset()
  toastError.mockReset()
})

/** Steadfast linked to its API (SHIP1); Pathao shipped by hand. */
const withApi = (): Courier[] => couriers().map((c) => (c.id === 'c-2' ? { ...c, provider: 'steadfast', api_connected: true } : c))

const counts = { pending_payment: 0, confirmed: 1, processing: 2, shipped: 0, delivered: 0, cancelled: 0, cod_unremitted: 0 }
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 }, status_counts: counts })

describe('pickup requests (SHIP1)', () => {
  it('takes only processing delivery orders from the selection', () => {
    const rows = [
      { id: 'a', status: 'processing' as const, fulfilment: 'delivery' as const },
      { id: 'b', status: 'confirmed' as const },
      { id: 'c', status: 'processing' as const, fulfilment: 'pickup' as const },
      { id: 'd', status: 'processing' as const },
    ]
    expect(pickupRequestIds(['a', 'b', 'c', 'd'], rows)).toEqual(['a', 'd'])
  })

  it('sends the selected processing orders to the courier and reports each one', async () => {
    const user = userEvent.setup()
    let body: unknown
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': ok(withApi()),
      'GET /geography/districts': ok([]),
      'GET /web-orders': paged([
        orderRow({ status: 'processing' }),
        orderRow({ id: 'wo-2', number: 'WEB-000002', status: 'processing' }),
        orderRow({ id: 'wo-3', number: 'WEB-000003', status: 'confirmed' }),
      ]),
      'POST /web-orders/bulk/courier-booking': (init) => {
        body = JSON.parse(String(init.body))
        return ok({
          results: [
            { id: 'wo-1', number: 'WEB-000001', ok: true, tracking_number: 'SF9001', consignment_id: '9001' },
            { id: 'wo-2', number: 'WEB-000002', ok: false, error_code: 'COURIER_API_ERROR', message: 'WEB-000002: The recipient phone must be 11 digits.' },
          ],
          succeeded: 1,
          failed: 1,
        })
      },
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('checkbox', { name: 'Select all orders on this page' }))
    const toolbar = screen.getByRole('toolbar', { name: 'Selected orders' })
    await user.click(within(toolbar).getByRole('button', { name: 'Actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Send to courier (2)' }))
    const dialog = await screen.findByRole('dialog', { name: 'Send 2 orders to the courier' })
    expect(dialog).toHaveTextContent('Courier: Steadfast')
    await user.click(within(dialog).getByRole('button', { name: 'Send pickup request' }))

    const result = await screen.findByRole('dialog', { name: 'Pickup request to Steadfast' })
    expect(body).toEqual({ order_ids: ['wo-1', 'wo-2'], courier_id: 'c-2' })
    expect(result).toHaveTextContent('1 orders booked and shipped; 1 not sent.')
    const items = within(result).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('SF9001')
    expect(items[1]).toHaveTextContent('The recipient phone must be 11 digits.')
    await user.click(within(result).getByRole('button', { name: 'Done' }))
    // The refused order and the confirmed one stay selected.
    expect(screen.getByRole('toolbar', { name: 'Selected orders' })).toHaveTextContent('2 selected')
  })

  it('offers no pickup request without an API-linked courier', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /shipping/couriers': ok(couriers()),
      'GET /geography/districts': ok([]),
      'GET /web-orders': paged([orderRow({ status: 'processing' })]),
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('checkbox', { name: 'Select all orders on this page' }))
    await user.click(within(screen.getByRole('toolbar', { name: 'Selected orders' })).getByRole('button', { name: 'Actions' }))
    expect(screen.getByRole('menuitem', { name: /Start processing/ })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Send to courier/ })).not.toBeInTheDocument()
  })

  it('ships one order as a pickup request when the courier is API-linked', async () => {
    const user = userEvent.setup()
    let body: unknown
    let current: WebOrder = webOrder({ status: 'processing', payment_method: 'cod', allowed_actions: ['ship', 'cancel'] })
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /web-orders/wo-1': () => ok(current),
      'GET /shipping/couriers': ok(withApi()),
      'POST /web-orders/wo-1/courier-booking': (init) => {
        body = JSON.parse(String(init.body))
        current = webOrder({
          status: 'shipped',
          payment_method: 'cod',
          shipment: shipment({ courier_id: 'c-2', courier_name: 'Steadfast', tracking_number: 'SF9001', tracking_url: null, consignment_id: '9001', courier_status: 'in_review', courier_status_label: 'Booked, under review', courier_synced_at: '2026-10-31T08:00:00Z' }),
          allowed_actions: ['deliver', 'add_shipment_event', 'sync_courier_status'],
        })
        return ok(current)
      },
    })
    renderRoutes(routes, '/web-orders/wo-1')

    await user.click(await screen.findByRole('button', { name: 'Ship' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ship WEB-000001' })
    await user.click(await within(dialog).findByLabelText('Courier'))
    await user.click(await screen.findByRole('option', { name: 'Steadfast (pickup request)' }))
    expect(within(dialog).getByTestId('pickup-request-note')).toHaveTextContent('Steadfast gets a pickup request')
    expect(within(dialog).queryByLabelText('Tracking number (optional)')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Send pickup request' }))

    await waitFor(() => expect(body).toEqual({ courier_id: 'c-2', note: null }))
    expect(toastSuccess).toHaveBeenCalledWith('WEB-000001 booked with Steadfast (SF9001).')
    const card = await screen.findByTestId('shipment-card')
    expect(card).toHaveTextContent('9001')
    expect(within(card).getByTestId('courier-status')).toHaveTextContent('Booked, under review')
  })

  it('checks the courier status from the shipment card', async () => {
    const user = userEvent.setup()
    const booked = shipment({ courier_id: 'c-2', courier_name: 'Steadfast', consignment_id: '9001', courier_status: 'in_review', courier_status_label: 'Booked, under review' })
    let current: WebOrder = webOrder({ status: 'shipped', payment_method: 'cod', shipment: booked, allowed_actions: ['deliver', 'add_shipment_event', 'sync_courier_status'] })
    let synced = 0
    mockApi({
      'GET /auth/me': ok(orderManager()),
      'GET /web-orders/wo-1': () => ok(current),
      'POST /web-orders/wo-1/shipment/sync': () => {
        synced++
        current = { ...current, shipment: { ...booked, status: 'in_transit', courier_status: 'pending', courier_status_label: 'On the way' } }
        return ok(current)
      },
    })
    renderRoutes(routes, '/web-orders/wo-1')

    const card = await screen.findByTestId('shipment-card')
    await user.click(within(card).getByRole('button', { name: 'Check status' }))
    await waitFor(() => expect(synced).toBe(1))
    expect(toastSuccess).toHaveBeenCalledWith('Courier status: On the way.')
    expect(await within(card).findByText('On the way')).toBeInTheDocument()
  })
})
