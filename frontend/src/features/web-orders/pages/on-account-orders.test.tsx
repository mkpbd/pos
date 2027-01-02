import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { WebOrder } from '@/features/web-orders/api'
import { onAccountTerms, orderPaymentBadge } from '@/features/web-orders/orders'
import { orderManager, webOrder } from '@/features/web-orders/test-data'
import { returnsManager, webReturn } from '@/features/web-returns/test-data'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/* CT3 (staff): web orders on account and their returns. */

const onAccount = (overrides: Partial<WebOrder> = {}): WebOrder =>
  webOrder({ status: 'confirmed', status_label: 'Confirmed', payment_status: 'unpaid', payment_method: 'on_account', payment_method_label: 'On account', customer_id: 'c-1', payments: [], payment_instructions: null, allowed_actions: ['process', 'deliver_direct', 'cancel'], on_account: { amount: '960.00', credit_days: 30, due_date: null }, ...overrides })

describe('an order on account', () => {
  it('reads "Pays later", never "Unpaid", until something is refunded', () => {
    expect(orderPaymentBadge(onAccount()).label).toBe('Pays later')
    expect(orderPaymentBadge(onAccount({ payment_method: 'cod' })).label).toBe('Unpaid')
    expect(orderPaymentBadge(onAccount({ payment_status: 'refunded' })).label).toBe('Refunded')
    expect(orderPaymentBadge(onAccount({ status: 'cancelled' })).label).toBe('Unpaid')
    const day = (d: string) => d
    expect(onAccountTerms({ amount: '1.00', credit_days: 30, due_date: null }, day)).toBe('Pay within 30 days of delivery.')
    expect(onAccountTerms({ amount: '1.00', credit_days: 1, due_date: null }, day)).toBe('Pay within 1 day of delivery.')
    expect(onAccountTerms({ amount: '1.00', credit_days: 0, due_date: null }, day)).toBe('Pay on the day of delivery.')
    expect(onAccountTerms({ amount: '1.00', credit_days: 30, due_date: '2027-02-05' }, day)).toBe('Pay by 2027-02-05.')
  })

  it('tells staff not to collect money when handing it over', async () => {
    mockApi({ 'GET /auth/me': ok(orderManager()), 'GET /web-orders/wo-1': ok(onAccount()) })
    renderRoutes(routes, '/web-orders/wo-1')
    const user = userEvent.setup()
    const note = await screen.findByTestId('order-on-account')
    expect(note).toHaveTextContent('BDT 960.00 goes on the customer’s account when the order is delivered. Pay within 30 days of delivery.')
    expect(screen.queryByText('No payment recorded yet.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /deliver/i }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('Do not collect money: BDT 960.00 goes on the customer’s account when it is delivered.')
  })

  it('shows the day to pay by and what returns took off once delivered', async () => {
    mockApi({ 'GET /auth/me': ok(orderManager()), 'GET /web-orders/wo-1': ok(onAccount({ status: 'delivered', allowed_actions: [], on_account: { amount: '760.00', credit_days: 30, due_date: '2027-02-05' }, credited_total: '200.00' })) })
    renderRoutes(routes, '/web-orders/wo-1')
    const note = await screen.findByTestId('order-on-account')
    expect(note).toHaveTextContent('BDT 760.00 of this order is on the customer’s account. Pay by Feb 5, 2027.')
    expect(note).toHaveTextContent('Returns took BDT 200.00 off it.')
  })

  it('asks for nothing any more once all of it was refunded', async () => {
    mockApi({ 'GET /auth/me': ok(orderManager()), 'GET /web-orders/wo-1': ok(onAccount({ status: 'delivered', payment_status: 'refunded', allowed_actions: [], on_account: { amount: '0.00', credit_days: 30, due_date: '2027-02-05' }, credited_total: '960.00' })) })
    renderRoutes(routes, '/web-orders/wo-1')
    const note = await screen.findByTestId('order-on-account')
    expect(note).toHaveTextContent('Returns took BDT 960.00 off it.')
    expect(note).not.toHaveTextContent(/Pay by|is on the customer’s account/)
  })
})

describe('a refunded return of an order on account', () => {
  const show = async (on_account: { credited: string; payout: string }, refund_method: 'cash' | null) => {
    const ret = webReturn({ status: 'refunded', status_label: 'Refunded', refund_amount: '200.00', refund_method, refund_method_label: refund_method ? 'Cash' : null, refunded_at: '2027-01-02T08:00:00Z', allowed_actions: [], on_account })
    mockApi({ 'GET /auth/me': ok(returnsManager()), [`GET /web-order-returns/${ret.id}`]: ok(ret) })
    renderRoutes(routes, `/web-returns/${ret.id}`)
    await screen.findByTestId('refund-amount')
  }

  it('shows what came off the dues next to what was paid back', async () => {
    await show({ credited: '150.00', payout: '50.00' }, 'cash')
    expect(screen.getByTestId('refund-credited')).toHaveTextContent('BDT 150.00')
    expect(screen.getByText('Paid back').parentElement).toHaveTextContent('BDT 50.00 · Cash')
  })

  it('says nothing about paying back when all of it came off the dues', async () => {
    await show({ credited: '200.00', payout: '0.00' }, null)
    expect(screen.getByText('Taken off what the customer owes')).toBeInTheDocument()
    expect(screen.queryByText('Paid back')).not.toBeInTheDocument()
  })
})

describe('refunding a return of an order on account', () => {
  const received = (on_account: { credited: string; payout: string }) => webReturn({ status: 'received', status_label: 'Received', refund_amount: '200.00', allowed_actions: ['refund'], on_account })

  const open = async (on_account: { credited: string; payout: string }) => {
    const bodies: unknown[] = []
    const ret = received(on_account)
    mockApi({
      'GET /auth/me': ok(returnsManager()),
      [`GET /web-order-returns/${ret.id}`]: ok(ret),
      [`POST /web-order-returns/${ret.id}/refund`]: (init) => {
        bodies.push(JSON.parse(String(init.body)))
        return ok({ ...ret, status: 'refunded', allowed_actions: [] })
      },
    })
    renderRoutes(routes, `/web-returns/${ret.id}`)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /refund/i }))
    return { user, bodies, dialog: await screen.findByRole('dialog') }
  }

  it('asks for no payment method when the whole refund comes off the due', async () => {
    const { user, bodies, dialog } = await open({ credited: '200.00', payout: '0.00' })
    expect(within(dialog).getByTestId('refund-credited')).toHaveTextContent('BDT 200.00')
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: /refund/i }))
    await waitFor(() => expect(bodies).toEqual([{}]))
  })

  it('asks how the rest is paid back when only a part comes off it', async () => {
    const { dialog } = await open({ credited: '150.00', payout: '50.00' })
    expect(within(dialog).getByTestId('refund-credited')).toHaveTextContent('BDT 150.00')
    expect(within(dialog).getByTestId('refund-due')).toHaveTextContent('BDT 50.00')
    expect(within(dialog).getByRole('combobox')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /refund/i })).toBeDisabled()
  })
})
