import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { CodRemittance } from '@/features/cod-remittances/api'
import { couriers, remitter, shipment, webOrder } from '@/features/web-orders/test-data'
import { returnRow, returnsManager, webReturn } from '@/features/web-returns/test-data'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** Module audit 11 (docs/audit/modules/web-orders-shipping-audit.md): WS-02. */

const paged = (items: unknown[], meta: Record<string, unknown> = {}) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 2 }, ...meta })

const remittance = (): CodRemittance => ({
  id: 'rem-1', number: 'REM-000001', courier_id: 'c-1', courier: { id: 'c-1', name: 'Pathao' }, reference: null, received_at: '2026-11-01',
  method: 'bank_transfer', gross_amount: '1560.00', fee_amount: '0.00', net_amount: '1560.00', order_count: 1, currency: 'BDT', note: null,
  created_by: { id: 'u-1', name: 'Rahim Uddin' }, expense: null, created_at: '2026-11-01T09:00:00Z',
  lines: [{ order_id: 'wo-1', number: 'WEB-000001', amount: '1560.00' }],
})

describe('WS-02: return and remittance pages go back where they were opened from', () => {
  it('web returns: the back arrow returns to the filtered list', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(returnsManager()),
      'GET /web-order-returns': paged([returnRow({ status: 'refunded', status_label: 'Refunded' })], { status_counts: { refunded: 1 } }),
      'GET /web-order-returns/rt-1': ok(webReturn()),
    })
    renderRoutes(routes, '/web-returns?status=refunded&search=ayesha&page=2')

    await user.click(await screen.findByRole('link', { name: 'RTN-WEB-000001' }))
    expect(await screen.findByRole('link', { name: 'Back to web returns' })).toHaveAttribute('href', '/web-returns?status=refunded&search=ayesha&page=2')
  })

  it('web returns: opened from the order’s returns card, the back arrow returns to the order', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(returnsManager()),
      'GET /web-orders/wo-1': ok(webOrder({
        status: 'delivered', allowed_actions: [], shipment: shipment({ status: 'delivered' }),
        returns: [{ id: 'rt-1', number: 'RTN-WEB-000001', status: 'requested', status_label: 'Requested', refund_amount: '200.00', created_at: '2026-11-01T04:00:00Z' }],
      })),
      'GET /web-order-returns/rt-1': ok(webReturn()),
    })
    renderRoutes(routes, '/web-orders/wo-1')

    await user.click(await screen.findByRole('link', { name: 'RTN-WEB-000001' }))
    expect(await screen.findByRole('link', { name: 'Back to web returns' })).toHaveAttribute('href', '/web-orders/wo-1')
  })

  it('web returns: opened directly, or with a back path from elsewhere, the back arrow goes to the list', async () => {
    mockApi({ 'GET /auth/me': ok(returnsManager()), 'GET /web-order-returns/rt-1': ok(webReturn()) })
    const { router } = renderRoutes(routes, '/web-returns/rt-1')
    expect(await screen.findByRole('link', { name: 'Back to web returns' })).toHaveAttribute('href', '/web-returns')

    await router.navigate('/web-returns/rt-1', { state: { back: '/settings' } })
    expect(await screen.findByRole('link', { name: 'Back to web returns' })).toHaveAttribute('href', '/web-returns')
  })

  it('COD remittances: the back arrow returns to the filtered list, or to the order it was opened from', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: [...remitter().permissions, 'web_orders.view'] })),
      'GET /shipping/couriers': ok(couriers()),
      'GET /cod-remittances': paged([remittance()]),
      'GET /cod-remittances/rem-1': ok(remittance()),
      'GET /web-orders/wo-1': ok(webOrder({
        status: 'delivered', payment_status: 'paid', payment_method: 'cod', allowed_actions: [],
        shipment: shipment({ status: 'delivered' }), cod_remittance: { id: 'rem-1', number: 'REM-000001', received_at: '2026-11-01' },
      })),
    })
    const { router } = renderRoutes(routes, '/cod-remittances?courier_id=c-1&from=2026-11-01&page=2')

    await user.click(await screen.findByRole('link', { name: 'REM-000001' }))
    expect(await screen.findByRole('link', { name: 'Back to COD remittances' })).toHaveAttribute('href', '/cod-remittances?courier_id=c-1&from=2026-11-01&page=2')

    await router.navigate('/web-orders/wo-1')
    await user.click(await screen.findByRole('link', { name: 'REM-000001' }))
    expect(await screen.findByRole('link', { name: 'Back to COD remittances' })).toHaveAttribute('href', '/web-orders/wo-1')
  })
})
