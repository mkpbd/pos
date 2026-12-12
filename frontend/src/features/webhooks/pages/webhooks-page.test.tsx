import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { visibleNavItems } from '@/app/navigation'
import type { WebhookDelivery, WebhookEndpoint } from '@/features/webhooks/api'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

const manager = () => makeCurrentUser({ permissions: ['webhooks.manage'] })
const body = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>

const EVENTS = [
  { key: 'sale.completed', description: 'A sale was completed at a till.' },
  { key: 'order.placed', description: 'A web order was placed.' },
  { key: 'order.status_changed', description: "A web order's status changed." },
  { key: 'stock.low', description: 'Stock fell to or below the reorder level.' },
]

const endpoint = (overrides: Partial<WebhookEndpoint> = {}): WebhookEndpoint => ({
  id: 'w-1', url: 'https://erp.example.com/hooks', description: 'ERP sync', events: ['sale.completed'], is_active: true,
  secret_hint: 'whsec_…ab12', last_delivery: { status: 'failed', event: 'sale.completed', at: '2026-12-10T04:00:00Z' },
  created_at: '2026-12-01T04:00:00Z', updated_at: '2026-12-01T04:00:00Z', ...overrides,
})

const delivery = (overrides: Partial<WebhookDelivery> = {}): WebhookDelivery => ({
  id: 'd-1', webhook_endpoint_id: 'w-1', event: 'sale.completed', event_id: 'e-1', status: 'failed', attempts: 6,
  response_status: 503, error: 'http_503', duration_ms: 120, next_attempt_at: null, delivered_at: null, created_at: '2026-12-10T04:00:00Z', ...overrides,
})

const list = (endpoints: WebhookEndpoint[]) => ok(endpoints, { events: EVENTS, max_endpoints: 20 })
const page1 = (items: WebhookDelivery[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

describe('WebhooksPage (WH1)', () => {
  beforeEach(() => {
    document.cookie = 'XSRF-TOKEN=t'
  })

  it('is in the menu only with webhooks.manage', () => {
    expect(visibleNavItems(manager()).some((i) => i.to === '/settings/webhooks')).toBe(true)
    expect(visibleNavItems(makeCurrentUser()).some((i) => i.to === '/settings/webhooks')).toBe(false)
  })

  it('adds an endpoint after checking address and events, then shows the secret once', async () => {
    const user = userEvent.setup()
    let endpoints: WebhookEndpoint[] = []
    let sent: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /webhooks': () => list(endpoints),
      'GET /webhooks/w-2/deliveries': page1([]),
      'POST /webhooks': (init) => {
        sent = body(init)
        const created = endpoint({ id: 'w-2', url: String(sent.url), events: sent.events as string[], description: null, last_delivery: null })
        endpoints = [created]
        return ok({ ...created, secret: 'whsec_0123456789abcdef' })
      },
    })
    renderRoutes(routes, '/settings/webhooks')

    expect(await screen.findByText('No webhooks yet')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add endpoint' }))
    const form = await screen.findByRole('form', { name: 'Webhook endpoint' })
    const dialog = screen.getByRole('dialog')
    await user.type(within(form).getByLabelText('Address'), 'http://erp.example.com')
    await user.click(within(dialog).getByRole('button', { name: 'Add endpoint' }))
    expect(within(form).getByText('Use an address starting with https://.')).toBeInTheDocument()
    expect(within(form).getByText('Choose at least one event.')).toBeInTheDocument()

    await user.clear(within(form).getByLabelText('Address'))
    await user.type(within(form).getByLabelText('Address'), 'https://erp.example.com/new')
    await user.click(within(form).getByRole('checkbox', { name: /stock\.low/ }))
    await user.click(within(form).getByRole('checkbox', { name: /sale\.completed/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Add endpoint' }))

    expect(await screen.findByTestId('webhook-secret')).toHaveTextContent('whsec_0123456789abcdef')
    // Catalog order, not click order.
    expect(sent).toEqual({ url: 'https://erp.example.com/new', description: null, events: ['sale.completed', 'stock.low'], is_active: true })
    await user.click(screen.getByRole('button', { name: "I've saved it" }))
    await waitFor(() => expect(screen.queryByTestId('webhook-secret')).not.toBeInTheDocument())
    expect(await screen.findByRole('table', { name: 'Endpoints' })).toHaveTextContent('https://erp.example.com/new')
  })

  it('shows a server refusal of the address on the field', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /webhooks': list([]),
      'POST /webhooks': fail(422, 'VALIDATION_FAILED', 'Invalid', { url: ['Use an https address on the public internet (local and private network addresses are refused).'] }),
    })
    renderRoutes(routes, '/settings/webhooks')

    await user.click(await screen.findByRole('button', { name: 'Add endpoint' }))
    const form = await screen.findByRole('form', { name: 'Webhook endpoint' })
    await user.type(within(form).getByLabelText('Address'), 'https://intranet.example.com')
    await user.click(within(form).getByRole('checkbox', { name: /order\.placed/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add endpoint' }))
    expect(await within(form).findByText(/local and private network addresses are refused/)).toBeInTheDocument()
  })

  it('lists deliveries, shows the payload, sends a failed one again and sends a test', async () => {
    const user = userEvent.setup()
    let retried = false
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /webhooks': list([endpoint()]),
      'GET /webhooks/w-1/deliveries': () => page1([delivery(retried ? { status: 'pending', attempts: 6 } : {})]),
      'GET /webhooks/deliveries/d-1': ok({ ...delivery(), payload: { event: 'sale.completed', data: { sale: { number: 'S-0001' } } }, response_body: 'Service Unavailable' }),
      'POST /webhooks/deliveries/d-1/retry': () => {
        retried = true
        return ok(delivery({ status: 'pending' }))
      },
      'POST /webhooks/w-1/test': ok(delivery({ id: 'd-2', event: 'ping', status: 'succeeded', response_status: 200, error: null, attempts: 1 })),
    })
    renderRoutes(routes, '/settings/webhooks')

    const deliveries = await screen.findByRole('table', { name: 'Deliveries' })
    expect(within(deliveries).getByText('HTTP 503 · 120 ms')).toBeInTheDocument()
    expect(within(deliveries).getByText('6 tries')).toBeInTheDocument()

    await user.click(within(deliveries).getByRole('button', { name: 'View' }))
    expect(await screen.findByTestId('webhook-payload')).toHaveTextContent('S-0001')
    expect(screen.getByText('Service Unavailable')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(within(deliveries).getByRole('button', { name: 'Send again' }))
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Deliveries' })).getByText('Pending')).toBeInTheDocument())

    await user.click(within(screen.getByRole('table', { name: 'Endpoints' })).getByRole('button', { name: 'Send test' }))
    expect(await screen.findByTestId('webhook-test-result')).toHaveTextContent('Delivered')
  })

  it('makes a new secret only after confirming', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /webhooks': list([endpoint()]),
      'GET /webhooks/w-1/deliveries': page1([]),
      'POST /webhooks/w-1/secret': ok({ ...endpoint(), secret: 'whsec_new' }),
    })
    renderRoutes(routes, '/settings/webhooks')

    await user.click(await within(await screen.findByRole('table', { name: 'Endpoints' })).findByRole('button', { name: 'New secret' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(confirm).toHaveTextContent('The current secret stops working at once')
    await user.click(within(confirm).getByRole('button', { name: 'New secret' }))
    expect(await screen.findByTestId('webhook-secret')).toHaveTextContent('whsec_new')
  })
})
