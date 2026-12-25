import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { couriers, orderManager, orderRow, remitter, webOrder } from '@/features/web-orders/test-data'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** WD1: any web order can be deleted for good — what goes, what stays, the stock and the typed number. */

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

describe('WD1 delete any order', () => {
  it('deletes a delivered, remitted order once its number is typed, with the stock choice', async () => {
    const user = userEvent.setup()
    let body: unknown = null
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders/wo-1': ok(webOrder({ status: 'delivered', status_label: 'Delivered', allowed_actions: ['create_return', 'delete'] })),
      'GET /web-orders/wo-1/permanent': ok({
        deletable: true, reason: null, clean: false, status: 'delivered', history: ['money', 'shipment', 'remittance'],
        holds_stock: true, restock: false, paid_total: '1560.00', refunded_total: '0.00', remittance: 'REM-000001',
      }),
      'DELETE /web-orders/wo-1/permanent': (init) => {
        body = JSON.parse(String(init.body))
        return { status: 204 }
      },
      'GET /web-orders': paged([]),
    })
    const { router } = renderRoutes(routes, '/web-orders/wo-1')

    await user.click(await screen.findByRole('button', { name: 'Delete permanently' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Delete WEB-000001 permanently?' })
    await within(ask).findByText(/This order has history/)
    expect(within(ask).getByTestId('purge-goes')).toHaveTextContent('Its parcel and tracking updates')
    const stays = within(ask).getByTestId('purge-stays')
    expect(stays).toHaveTextContent('1,560.00 paid, in Payments and the accounts')
    expect(stays).toHaveTextContent('Its line on COD remittance REM-000001')
    const restock = within(ask).getByRole('checkbox', { name: 'Put the items back in stock' })
    expect(restock).not.toBeChecked()
    expect(within(ask).getByText('The parcel has left the shop: tick it only if the items came back.')).toBeInTheDocument()

    const confirm = within(ask).getByRole('button', { name: 'Delete permanently' })
    expect(confirm).toBeDisabled()
    await user.type(within(ask).getByLabelText('Type WEB-000001 to confirm'), 'WEB-00000')
    expect(confirm).toBeDisabled()
    await user.type(within(ask).getByLabelText('Type WEB-000001 to confirm'), '1')
    await user.click(restock)
    await user.click(confirm)

    await waitFor(() => expect(body).toEqual({ restock: true, confirm_number: 'WEB-000001' }))
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('WEB-000001 deleted permanently.'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/web-orders'))
  })

  it('offers delete in the row menu of an open order and keeps the plain question for a clean one', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(orderManager()),
      ...common,
      'GET /web-orders': paged([orderRow({ status: 'confirmed' })]),
      'GET /web-orders/wo-1': ok(webOrder({ status: 'confirmed', allowed_actions: ['process', 'cancel', 'delete'] })),
      'GET /web-orders/wo-1/permanent': ok({ deletable: true, reason: null, clean: false, status: 'confirmed', history: [], holds_stock: true, restock: true, paid_total: '0.00', refunded_total: '0.00', remittance: null }),
    })
    renderRoutes(routes, '/web-orders')

    await user.click(await screen.findByRole('button', { name: 'Actions for WEB-000001' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete permanently' }))
    const ask = await screen.findByRole('alertdialog', { name: 'Delete WEB-000001 permanently?' })
    expect(await within(ask).findByRole('checkbox', { name: 'Put the items back in stock' })).toBeChecked()
    expect(within(ask).getByText('The items it still holds go back on the shelf.')).toBeInTheDocument()
    expect(within(ask).getByTestId('purge-stays')).toHaveTextContent('The stock movements already made')
    expect(within(ask).getByTestId('purge-stays')).not.toHaveTextContent('paid')
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  })

  it('shows a deleted order on its COD remittance by number, without a link', async () => {
    mockApi({
      'GET /auth/me': ok(remitter()),
      'GET /cod-remittances/rem-1': ok({
        id: 'rem-1', number: 'REM-000001', courier_id: 'c-1', courier: { id: 'c-1', name: 'Pathao' }, reference: null, received_at: '2026-11-01',
        method: 'cash', gross_amount: '2560.00', fee_amount: '50.00', net_amount: '2510.00', order_count: 2, currency: 'BDT', note: null,
        created_by: { id: 'u-1', name: 'Rahim Uddin' }, expense: null, created_at: '2026-11-01T09:00:00Z',
        lines: [
          { order_id: 'wo-1', number: 'WEB-000001', amount: '1560.00', tracking_number: 'PT1001', contact_name: 'Karim Ahmed', contact_phone: null, delivered_at: '2026-10-22T09:00:00Z' },
          { order_id: null, number: 'WEB-000002', amount: '1000.00', tracking_number: null, contact_name: null, contact_phone: null, delivered_at: null },
        ],
      }),
    })
    renderRoutes(routes, '/cod-remittances/rem-1')

    expect(await screen.findByRole('link', { name: 'WEB-000001' })).toHaveAttribute('href', '/web-orders/wo-1')
    expect(screen.getByText('(order deleted)')).toBeInTheDocument()
    expect(screen.getByText(/WEB-000002/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /WEB-000002/ })).not.toBeInTheDocument()
  })
})
