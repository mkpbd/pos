import { act, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestQueryClient, mockApi, ok, renderRoutes } from '@/test/utils'
import { CanvasApp } from './builder/canvas/canvas-app'
import { envelope, type ParentMessage } from './builder/canvas/protocol'
import { createCanvasQueryClient } from './builder/canvas/query-client'
import { elementMeta, isAllowedIn, isAllowedInTemplate, isTranslatableKey } from './builder/registry'
import { templateHasH1 } from './builder/templates/enabled'
import { ORDER_PART_TYPES, readOrderFields, standardOrderFields, type OrderPartType } from './builder/templates/order-parts'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import type { Element } from './builder/types'
import { elementPropProblems } from './builder/prop-problems'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, orderFixture, resetLocale } from './test-fixtures'
import type { OrderView, StorefrontBootstrap } from './types'

/* OP1: the order page made of its own parts — what each shows of the shopper's order, in the design's words and order. */

afterEach(() => resetLocale())

const TEMPLATES = { shop: false, category: false, brand: false, search: false, blog_post: false, order: true, not_found: false, cart: false, checkout: false }
const bootstrap = (): StorefrontBootstrap => ({ ...bootstrapFixture(), builder: { home: false, templates: TEMPLATES } })
const template = (...elements: Element[]) => payloadOf(documentOf(elements), { key: 'template:order', title: 'order' })
const part = (type: OrderPartType, props: Record<string, unknown> = {}) => elementNode(type, `e_${type}`, props)
/** A part's list with some entries changed and own lines after them. */
const fields = (type: OrderPartType, changes: Record<string, { label?: string; hidden?: boolean }>, ...lines: [string, string][]) => [
  ...standardOrderFields(type).map((field) => ({ ...field, ...changes[field.id] })),
  ...lines.map(([id, label]) => ({ id, label, hidden: false })),
]

function open(order: OrderView, elements: Element[], placed = false) {
  mockApi({ 'GET /store/bootstrap': ok(bootstrap()), 'GET /store/orders/WEB-000001': ok(order), 'GET /store/builder/templates/order': ok(template(...elements)) })
  if (!placed) return void renderRoutes(storefrontRoutes, '/order/WEB-000001?token=abc')
  const router = createMemoryRouter(storefrontRoutes, { initialEntries: [{ pathname: '/order/WEB-000001', search: '?token=abc', state: { placed: true } }] })
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('the parts’ rules', () => {
  it('registers them for the order page only, with defaults that pass', () => {
    for (const type of ORDER_PART_TYPES) {
      expect(elementPropProblems(type, elementMeta(type)!.props), type).toEqual([])
      expect([isAllowedInTemplate(type, 'order'), isAllowedInTemplate(type, 'checkout'), isAllowedIn(type, 'page')], type).toEqual([true, false, false])
      expect(isTranslatableKey(type, 'fields.f_own.label'), type).toBe(true)
    }
  })

  it('checks the props like the server', () => {
    const bad = [{ id: 'steps', label: '', hidden: true }, { id: 'f_a', label: '', hidden: false }]
    expect(elementPropProblems('order_timeline', { ...elementMeta('order_timeline')!.props, fields: bad, title: 'x'.repeat(81), accent_color: 'red' }).map((problem) => problem.path).sort()).toEqual(['accent_color', 'fields.0.hidden', 'fields.1.label', 'title'])
  })

  it('reads any list as whole: every standard line once, own ones with words, nothing essential left out', () => {
    expect(readOrderFields('order_payment', [{ id: 'f_a', label: 'Hi' }, { id: 'pay', hidden: true }, { id: 'f_b', label: ' ' }, { id: 'f_a', label: 'Again' }])).toEqual([
      { id: 'f_a', label: 'Hi', hidden: false },
      { id: 'pay', label: '', hidden: false },
    ])
    expect(readOrderFields('order_delivery', null)).toEqual(standardOrderFields('order_delivery'))
  })

  it('has a main heading unless its title is left out', () => {
    const sections = (...elements: Element[]) => template(...elements).sections
    expect(templateHasH1(sections(part('order_heading')))).toBe(true)
    expect(templateHasH1(sections(part('order_heading', { fields: fields('order_heading', { title: { hidden: true } }) })))).toBe(false)
  })
})

describe('the order page made of parts', () => {
  it('greets in the design’s words and order, with the shopper’s own details, leaving out what it says', async () => {
    open(
      orderFixture(),
      [
        part('order_heading', { fields: fields('order_heading', { title: { label: 'Dhonnobad {name}!' }, text: { label: 'Order {number}, total {total}.' }, date: { hidden: true } }, ['f_help', 'Questions? Call 01700.']) }),
        part('order_payment'),
      ],
      true,
    )
    const heading = await screen.findByTestId('builder-order-heading')
    expect(within(heading).getByRole('heading', { level: 1, name: 'Dhonnobad Rina!' })).toBeInTheDocument()
    expect(heading).toHaveTextContent('Order WEB-000001, total ৳960.00.')
    expect(heading).toHaveTextContent('Questions? Call 01700.')
    expect(heading).toHaveTextContent('Confirmed')
    expect(within(heading).queryByText(/2026/)).toBeNull()
    // Nothing to pay: the part is not there, not even its box. No other heading from the standard page.
    expect(screen.queryByTestId('builder-order-payment')).toBeNull()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('names the order when it is opened again later', async () => {
    open(orderFixture(), [part('order_heading', { later_title: 'Your order {number}', fields: fields('order_heading', { title: { label: 'Dhonnobad!' } }) }), part('order_payment')])
    expect(await screen.findByRole('heading', { level: 1, name: 'Your order WEB-000001' })).toBeInTheDocument()
    expect(screen.queryByText('Dhonnobad!')).toBeNull()
  })

  it('shows the products, amounts, address, delivery and steps as designed', async () => {
    open(
      orderFixture({ courier_name: null, history: [{ status: 'confirmed', label: 'Confirmed', at: '2026-10-31T10:00:00+06:00' }, { status: 'shipped', label: 'Shipped', at: '2026-11-01T10:00:00+06:00' }] }),
      [
        part('order_payment'),
        part('order_items', { title: 'What you bought', show_sku: false, show_quantity: false }),
        part('order_totals', { total_label: 'To pay on delivery', show_title: false }),
        part('order_address', { fields: fields('order_address', { phone: { hidden: true }, division: { hidden: true } }) }),
        part('order_delivery', { fields: [...fields('order_delivery', { payment: { label: 'Paying by' } })].reverse() }),
        part('order_timeline', { newest_first: true, show_dates: false }),
      ],
    )
    const items = await screen.findByRole('region', { name: 'What you bought' })
    expect(items).toHaveTextContent('Kids Tee')
    expect(items).not.toHaveTextContent('TEE-RM')
    expect(items).not.toHaveTextContent('450.00')
    const totals = screen.getByTestId('builder-order-totals')
    expect(within(totals).getByText('To pay on delivery')).toBeInTheDocument()
    // The amounts are the order's own; a heading switched off is still read out.
    expect(totals).toHaveTextContent('৳960.00')
    expect(within(totals).getByRole('heading', { level: 2 })).toHaveClass('sr-only')
    const address = screen.getByTestId('builder-order-address')
    expect(address).toHaveTextContent('House 12, Road 5')
    expect(address).not.toHaveTextContent('01712345678')
    const delivery = screen.getByTestId('builder-order-delivery')
    // No courier yet: its line is not there.
    expect(within(delivery).getAllByRole('term').map((term) => term.textContent)).toEqual(['Contact', 'Paying by', 'Delivery'])
    const steps = within(screen.getByTestId('builder-order-timeline')).getAllByRole('listitem')
    expect(steps.map((step) => step.textContent)).toEqual(['Shipped', 'Confirmed'])
    expect(steps[0]).toHaveAttribute('aria-current', 'step')
  })

  it('shows where to collect a pickup order instead of the address', async () => {
    const branch = { name: 'Dhanmondi', address: 'Road 27', phone: null }
    const point = { id: 'pp-1', name: 'Dhanmondi shop', instructions: 'Bring your order number.', branch }
    open(orderFixture({ fulfilment: 'pickup', shipping_address: null, pickup_point: point }), [part('order_payment'), part('order_address', { pickup_title: 'Collect it here', fields: fields('order_address', { name: { hidden: true } }) })])
    const address = await screen.findByRole('region', { name: 'Collect it here' })
    expect(address).toHaveTextContent('Dhanmondi shop')
    expect(address).toHaveTextContent('Bring your order number.')
  })

  it('always says how to pay an order that waits for the money', async () => {
    const waiting = orderFixture({ payment_method: 'bank_transfer', payment_instructions: 'Send to account 123-456.' })
    open(waiting, [part('order_heading'), part('order_payment', { title: 'Please pay', fields: fields('order_payment', {}, ['f_soon', 'We send it the same day.']) })])
    const card = await screen.findByTestId('builder-order-payment')
    expect(within(card).getByRole('heading', { name: 'Please pay' })).toBeInTheDocument()
    expect(card).toHaveTextContent('Send to account 123-456.')
    expect(card).toHaveTextContent('We send it the same day.')
  })

  it('draws the standard page when a design has no payment details for an order that needs them', async () => {
    open(orderFixture({ payment_instructions: 'Send to account 123-456.' }), [part('order_items', { title: 'What you bought' })])
    expect(await screen.findByText('Send to account 123-456.')).toBeInTheDocument()
    expect(screen.queryByText('What you bought')).toBeNull()
  })
})

describe('without an e-mail address', () => {
  const noEmail = orderFixture({ contact: { name: 'Rina Akter', email: null, phone: '01712345678' } })

  it('does not say a confirmation was sent', async () => {
    open(noEmail, [part('order_heading'), part('order_payment')], true)
    const heading = await screen.findByTestId('builder-order-heading')
    expect(heading).toHaveTextContent('Your order number is WEB-000001.')
    expect(heading).not.toHaveTextContent('sent a confirmation')
  })

  it('nor on the standard page', async () => {
    open(noEmail, [elementNode('order_summary', 'e_sum', {})], true)
    expect(await screen.findByTestId('order-page')).toHaveTextContent('Your order number is WEB-000001.')
    expect(screen.getByTestId('order-page')).not.toHaveTextContent('sent a confirmation')
  })
})

describe('on the editor canvas', () => {
  it('shows every part of the sample order, its lines named for a click', async () => {
    vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    render(
      <QueryClientProvider client={createCanvasQueryClient()}>
        <MemoryRouter>
          <CanvasApp parent={window} origin={window.location.origin} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: window })))
    const page = template(...ORDER_PART_TYPES.map((type) => part(type)))
    send({ type: 'init', bootstrap: bootstrap(), locale: 'en' })
    send({ type: 'render', sections: page.sections, data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [] })
    expect(await screen.findAllByTestId('template-outline')).toHaveLength(ORDER_PART_TYPES.length)
    send({ type: 'page-context', context: { template: 'order', store: { name: 'Berry Kids', phone: null, email: null, address: null } }, sample: { order: orderFixture() } })
    // Also what this order has no need of: the payment details and the note about a call.
    const payment = await screen.findByTestId('builder-order-payment')
    expect(payment).toHaveTextContent('Your payment details show here')
    const heading = screen.getByTestId('builder-order-heading')
    expect([...heading.querySelectorAll('[data-builder-item]')].map((item) => item.getAttribute('data-builder-item'))).toEqual(['placed', 'title', 'text', 'status', 'date', 'call', 'account'])
    for (const type of ORDER_PART_TYPES) expect(document.querySelector(`[data-b="e_${type}"].b-picks [data-builder-item]`), type).not.toBeNull()
  })
})
