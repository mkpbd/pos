import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { BuilderPage } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { isNeeded } from './define-page'
import { appPagesManifest } from './manifest'
import { appPage } from './registry'

/*
 * U6, last group: the settings nobody may lose anything of (organization, profile, webhooks, tills,
 * payment methods). A design names, moves and styles their pieces. Each design here also tries to
 * hide all of them, as an old or a hand-written one could: everything still shows and works.
 */

const PAGES = ['organization', 'profile', 'settings.webhooks', 'settings.tills', 'storefront.payments']

type Field = { id: string; label?: string; help?: string }
const partsOf = (page: string) => Object.keys(appPage(page)!.parts).filter((id) => id !== 'page')

/** Every field hidden; `of`: the words of some, and those first. */
const design = (page: string, of: Record<string, Field[]>, parts = partsOf(page)) =>
  ({
    document: { id: 'd', key: `app:${page}`, title: '', version: 1, source: 'published' },
    sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements: parts.map((id) => {
      const first = of[id] ?? []
      const rest = Object.keys(appPage(page)!.parts[id]!.fields ?? {}).filter((field) => !first.some((one) => one.id === field)).map((field) => ({ id: field }))
      return { id: `e_${id}`, type: 'app_part', props: { part: `${page}:${id}`, fields: [...first, ...rest].map((field) => ({ label: '', width: null, ...field, hidden: true })) }, style: {}, translations: {} }
    }) }] }],
    media: {},
    data: {},
  }) as unknown as BuilderPage

const signedIn = (page: string, permissions: string[], more = {}) => ok({ ...makeCurrentUser({ permissions }), app_designs: { [page]: 1 }, ...more })
const EMPTY = ok([], { pagination: { current_page: 1, per_page: 20, total: 0, last_page: 1 } })
const follows = (a: HTMLElement, b: HTMLElement) => expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})

describe('the pieces of protected settings', () => {
  it.each(PAGES)('%s: no part and nothing in one can be left out, for the server too', (id) => {
    const page = appPage(id)!
    const listed = appPagesManifest([page], routes)[id]!.parts
    for (const part of partsOf(id).filter((one) => one !== 'header' && one !== 'tabs')) {
      const definition = page.parts[part]!
      expect(definition.class, part).toBe('protected')
      expect(isNeeded(definition), part).toBe(true)
      expect(Object.entries(definition.fields ?? {}).filter(([, field]) => field.required !== true), part).toEqual([])
      expect(listed[part]!.required, part).toBe(true)
      expect(listed[part]!.fields.every((field) => field.required), part).toBe(true)
    }
    // A design of the page as a whole stays possible, and is then all it needs.
    expect(listed.page!.required).toBe(false)
  })
})

describe('a design of the organization page', () => {
  const page = 'organization'
  const organization = {
    id: 'o-1', name: 'Green Basket', slug: 'green-basket', legal_name: null, tax_number: null, email: null, phone: null, address: null, base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active',
    settings: { receipt_header: null, receipt_footer: null, receipt_language: 'en', invoice_prefix: 'GB', invoice_numbering: 'continuous', cash_rounding: null, two_factor_policy: 'optional' },
  }
  const alerts = { daily_summary: true, daily_summary_hour: 21, expiry_alert_days: 30, register_open_hours: 14, due_reminders: 'off', due_reminder_min: '100.00', due_reminder_weekday: 6, supplier_bills_due: true, supplier_bills_days_ahead: 3, purchase_orders_overdue: true, write_offs_pending: false }

  function open(refuse?: Record<string, string[]>) {
    const sent: { settings?: unknown; phone?: unknown }[] = []
    mockApi({
      'GET /auth/me': signedIn(page, ['organization.view', 'organization.update', 'ai.manage']),
      [`GET /app-designs/${page}`]: ok(design(page, {
        details: [{ id: 'phone', label: 'Shop phone', help: 'As printed on receipts' }],
        receipts: [{ id: 'cash_rounding', label: 'Rounding' }],
        actions: [{ id: 'save', label: 'Keep' }],
        alerts: [{ id: 'write_offs_pending', label: 'Losses to approve' }],
        ai: [{ id: 'enabled', label: 'Use the assistant' }],
      }, ['alerts', 'actions', 'ai', 'security', 'receipts', 'pricing', 'details', 'header'])),
      'GET /organization': ok(organization),
      'GET /settings/alerts': ok(alerts),
      'GET /ai/settings': ok({ enabled: false, monthly_token_budget: null, default_monthly_token_budget: 1000, data_sharing_level: 'aggregates', available: true }),
      'GET /ai/usage': ok({ month: '2026-12', requests: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0, budget: null, by_feature: [] }),
      'PATCH /organization': (init) => {
        sent.push(JSON.parse(String(init.body)))
        return refuse ? fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', refuse) : ok({ ...organization, ...sent.at(-1) })
      },
    })
    renderRoutes(routes, '/organization')
    return sent
  }

  it('has its words and its order; nothing is missing; the form is sent as before from wherever its parts stand', async () => {
    const press = userEvent.setup()
    const sent = open()
    const phone = await screen.findByLabelText('Shop phone')
    expect(phone).toHaveAccessibleDescription('As printed on receipts')
    for (const name of ['Trading name', 'Tax / VAT registration no.', 'Timezone', 'Address', 'Invoice number prefix', 'Receipt footer']) expect(screen.getByLabelText(name)).toBeInTheDocument()
    // A list keeps the name it shows for screen readers too.
    expect(screen.getByRole('combobox', { name: 'Rounding' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Two-factor sign-in' })).toBeInTheDocument()
    expect(await screen.findByRole('switch', { name: 'Losses to approve' })).not.toBeChecked()
    expect(await screen.findByRole('switch', { name: 'Use the assistant' })).toHaveAccessibleDescription()
    follows(phone, screen.getByLabelText('Trading name'))
    follows(screen.getByRole('button', { name: 'Keep' }), phone)

    await press.type(phone, '01700000000')
    await press.click(screen.getByRole('button', { name: 'Keep' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({
      name: 'Green Basket', legal_name: null, tax_number: null, email: null, phone: '01700000000', address: null, timezone: 'Asia/Dhaka', tax_mode: 'exclusive',
      settings: { receipt_header: null, receipt_footer: null, receipt_language: 'en', invoice_prefix: 'GB', invoice_numbering: 'continuous', cash_rounding: null },
    })
  })

  it('what the server refuses is said beside the input', async () => {
    const press = userEvent.setup()
    open({ phone: ['Not a phone number.'] })
    await press.type(await screen.findByLabelText('Shop phone'), '12')
    await press.click(screen.getByRole('button', { name: 'Keep' }))
    await waitFor(() => expect(screen.getByLabelText('Shop phone')).toHaveAccessibleDescription('Not a phone number.'))
  })
})

describe('a design of the profile page', () => {
  const page = 'profile'

  it('names the ways in; password, two-step sign-in, till PIN and devices all stay', async () => {
    const press = userEvent.setup()
    const sent: unknown[] = []
    mockApi({
      'GET /auth/me': signedIn(page, []),
      [`GET /app-designs/${page}`]: ok(design(page, {
        password: [{ id: 'submit', label: 'Use the new password' }, { id: 'current_password', label: 'Password you have now' }],
        two_factor: [{ id: 'turn_off', label: 'Stop' }, { id: 'heading', label: 'Second step' }],
        activity: [{ id: 'result', label: 'Outcome' }],
      })),
      'GET /auth/two-factor': ok({ enabled: true, confirmed_at: null, required: false, recovery_codes_left: 8, pending_setup: false }),
      'GET /auth/tokens': ok([{ id: 2, name: 'Tablet', last_used_at: null, expires_at: null, created_at: null, is_current: false }]),
      'GET /auth/login-activity': ok([{ id: 'a-1', channel: 'session', succeeded: true, failure_reason: null, ip_address: '203.0.113.5', user_agent: null, created_at: '2026-12-26T10:00:00Z' }], { pagination: { current_page: 1, per_page: 10, total: 1, last_page: 1 } }),
      'PUT /auth/password': (init) => {
        sent.push(JSON.parse(String(init.body)))
        return ok(null)
      },
    })
    renderRoutes(routes, '/profile')
    // The card's title still says whether it is on.
    const stop = await screen.findByRole('button', { name: 'Stop' })
    expect(screen.getByText('Second step')).toHaveTextContent('Second stepOn')
    follows(stop, screen.getByRole('button', { name: 'New recovery codes' }))
    expect(screen.getByRole('button', { name: 'Set PIN' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Revoke' })).toBeInTheDocument()
    expect((await screen.findAllByRole('columnheader')).map((head) => head.textContent)).toEqual(['Outcome', 'When', 'Via', 'IP address'])

    await press.type(screen.getByLabelText('Password you have now'), 'Old-pass-123')
    await press.type(screen.getByLabelText('New password'), 'New-pass-12345')
    await press.type(screen.getByLabelText('Confirm new password'), 'New-pass-12345')
    await press.click(screen.getByRole('button', { name: 'Use the new password' }))
    await waitFor(() => expect(sent).toEqual([{ current_password: 'Old-pass-123', password: 'New-pass-12345', password_confirmation: 'New-pass-12345' }]))
  })
})

describe('a design of the webhooks page', () => {
  const page = 'settings.webhooks'

  it('names buttons and columns; the secret, the test and the deletion stay', async () => {
    const press = userEvent.setup()
    const tested: string[] = []
    const endpoint = { id: 'w-1', url: 'https://erp.test/hooks', description: null, events: ['sale.completed'], is_active: true, secret_hint: 'whsec_…9f2c', last_delivery: null, created_at: null, updated_at: null }
    const delivery = { id: 'd-1', webhook_endpoint_id: 'w-1', event: 'sale.completed', event_id: 'e-1', status: 'failed', attempts: 4, response_status: 500, error: 'http_500', duration_ms: 90, next_attempt_at: null, delivered_at: null, created_at: '2026-12-26T10:00:00Z' }
    mockApi({
      'GET /auth/me': signedIn(page, ['webhooks.manage']),
      [`GET /app-designs/${page}`]: ok(design(page, {
        header: [{ id: 'add', label: 'One more address' }],
        endpoints: [{ id: 'actions' }, { id: 'events', label: 'Sent when' }, { id: 'test', label: 'Try it' }],
        deliveries: [{ id: 'retry', label: 'Once more' }, { id: 'status_filter', label: 'Show only' }],
      })),
      'GET /webhooks': ok([endpoint], { events: [{ key: 'sale.completed', description: 'A sale' }], max_endpoints: 20 }),
      'GET /webhooks/w-1/deliveries': ok([delivery], { pagination: { current_page: 1, per_page: 20, total: 1, last_page: 1 } }),
      'POST /webhooks/w-1/test': () => {
        tested.push('w-1')
        return ok({ ...delivery, status: 'succeeded', response_status: 200, error: null })
      },
    })
    renderRoutes(routes, '/settings/webhooks')
    const table = await screen.findByRole('table', { name: 'Endpoints' })
    expect(within(table).getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Actions', 'Sent when', 'Address', 'Last delivery'])
    for (const name of ['One more address', 'New secret', 'Edit', 'Delete']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Once more' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Show only' })).toBeInTheDocument()
    expect(screen.getByText('Checking a delivery')).toBeInTheDocument()
    await press.click(screen.getByRole('button', { name: 'Try it' }))
    await waitFor(() => expect(tested).toEqual(['w-1']))
    expect(await screen.findByTestId('webhook-test-result')).toHaveTextContent('HTTP 200')
  })
})

describe('a design of the tills page', () => {
  const page = 'settings.tills'

  it('names what sets a till up; which tills there are and how to revoke one stays', async () => {
    const till = { id: 't-1', name: 'Till 1', store: { id: 's-1', name: 'Main store' }, created_by: null, created_at: '2026-12-01T08:00:00Z', last_used_at: null, revoked_at: null, is_this_device: false }
    mockApi({
      'GET /auth/me': signedIn(page, ['pos.terminals.manage']),
      [`GET /app-designs/${page}`]: ok(design(page, {
        this_device: [{ id: 'name', label: 'Name on the counter', help: 'Short is best' }, { id: 'store_id', label: 'Sells from' }, { id: 'set_up', label: 'Make it a till' }],
        tills: [{ id: 'revoke', label: 'Take away' }],
      }, ['tills', 'this_device', 'header'])),
      'GET /pos/terminals': ok([till]),
      'GET /branches': EMPTY,
    })
    renderRoutes(routes, '/settings/tills')
    const name = await screen.findByLabelText('Name on the counter')
    expect(name).toHaveAccessibleDescription('Short is best')
    follows(name, screen.getByLabelText('Sells from'))
    follows(screen.getByRole('table', { name: 'Tills' }), name)
    expect(screen.getByRole('button', { name: 'Make it a till' })).toBeInTheDocument()
    // It says which till it takes away, whatever its words.
    expect(screen.getByRole('button', { name: 'Revoke Till 1' })).toHaveTextContent('Take away')
  })
})

describe('a design of the payment methods page', () => {
  const page = 'storefront.payments'

  it('is one for all methods; the number, the switch and the save button of each stay', async () => {
    const press = userEvent.setup()
    const sent: unknown[] = []
    const gateway = { code: 'bkash_manual', display_name: 'bKash', is_enabled: true, instructions: null, settings: { hold_hours: 24, account_number: '01712345678', account_type: 'personal' }, sort_order: 2, translations: {} }
    mockApi({
      'GET /auth/me': signedIn(page, ['storefront.view', 'payment_gateways.manage']),
      [`GET /app-designs/${page}`]: ok(design(page, {
        methods: [{ id: 'account_number', label: 'Our number' }, { id: 'display_name', label: 'What shoppers read' }, { id: 'max_order_total', label: 'No words of its own' }],
        intro: [{ id: 'text', label: 'Ask the owner before you change a number.' }],
      })),
      'GET /payment-gateways': ok([gateway, { ...gateway, code: 'cod', display_name: 'Cash on delivery', settings: { max_order_total: null }, sort_order: 0 }]),
      'PUT /payment-gateways/bkash_manual': (init) => {
        sent.push(JSON.parse(String(init.body)))
        return ok(gateway)
      },
    })
    renderRoutes(routes, '/storefront/payments')
    const number = await screen.findByLabelText('Our number')
    expect(screen.getByText('Ask the owner before you change a number.')).toBeInTheDocument()
    expect(screen.getAllByLabelText('What shoppers read')).toHaveLength(2)
    expect(screen.queryByText('No words of its own')).toBeNull()
    expect(screen.getByLabelText(/^Maximum order total/)).toBeInTheDocument()
    expect(screen.getAllByRole('switch')).toHaveLength(2)
    await press.clear(number)
    await press.type(number, '01812345678')
    await press.click(screen.getByRole('button', { name: 'Save bKash (Send Money)' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ is_enabled: true, display_name: 'bKash', settings: { hold_hours: 24, account_number: '01812345678', account_type: 'personal' } })
  })
})
