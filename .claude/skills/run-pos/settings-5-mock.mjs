// The server of the settings with protected content (U6, last group; scenarios/app-design-settings-5.mjs):
// organization, profile, webhooks, tills and payment methods. What is sent is kept in `sent`, what is saved in `saved`.
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const refuse = (details, status = 422, code = 'VALIDATION_FAILED', message = 'The given data was invalid.') => ({ status, json: { success: false, error: { code, message, details }, meta: { request_id: 'run' } } })
const listed = (data, per_page = 20) => envelope(data, { pagination: { current_page: 1, per_page, total: data.length, last_page: 1 } })

export const SETTINGS_PERMISSIONS = ['organization.view', 'organization.update', 'ai.manage', 'webhooks.manage', 'pos.terminals.manage', 'branches.view', 'storefront.view', 'storefront.manage', 'payment_gateways.manage']
/** The same person, who may only look at the organization. */
export const VIEW_PERMISSIONS = ['organization.view']

const store = (id, branch_id, name, code) => ({ id, branch_id, name, code, is_active: true, is_default: true })
const BRANCHES = [
  { id: 'b-1', name: 'Main Branch', code: 'MAIN', is_active: true, stores: [store('s-1', 'b-1', 'Main store', 'MAIN-1')] },
  { id: 'b-2', name: 'Uttara', code: 'UTT', is_active: true, stores: [store('s-2', 'b-2', 'Uttara shop', 'UTT-1')] },
]
const delivery = (id, status, more) => ({ id, webhook_endpoint_id: 'w-1', event: 'sale.completed', event_id: `evt-${id}`, status, attempts: 1, response_status: 200, error: null, duration_ms: 120, next_attempt_at: null, delivered_at: '2026-12-26T10:00:00Z', created_at: '2026-12-26T10:00:00Z', payload: { sale: 'S-1' }, response_body: 'ok', ...more })
const till = (id, name, at, more) => ({ id, name, store: at, created_by: { id: 'u-1', name: 'Nadia Karim' }, created_at: '2026-12-01T08:00:00Z', last_used_at: '2026-12-26T12:00:00Z', revoked_at: null, is_this_device: false, ...more })
const gateway = (code, display_name, is_enabled, settings, more) => ({ code, display_name, is_enabled, instructions: null, settings, sort_order: 0, translations: {}, ...more })

export function settingsAnswers() {
  const state = { broken: null, wrong: null }
  const sent = []
  const saved = {
    organization: {
      id: 'o-1', name: 'Green Basket', slug: 'green-basket', legal_name: 'Green Basket Ltd', tax_number: '123456', email: 'hello@greenbasket.test', phone: '01712345678', address: 'Banani, Dhaka', base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active',
      settings: { receipt_header: 'Welcome', receipt_footer: 'Thank you', receipt_language: 'en', invoice_prefix: 'GB', invoice_numbering: 'continuous', cash_rounding: '1.00', two_factor_policy: 'optional' },
      two_factor_summary: { users: 12, enabled: 5, required_missing: 2 },
    },
    alerts: { daily_summary: true, daily_summary_hour: 21, expiry_alert_days: 30, register_open_hours: 14, due_reminders: 'weekly', due_reminder_min: '100.00', due_reminder_weekday: 6, supplier_bills_due: true, supplier_bills_days_ahead: 3, purchase_orders_overdue: true, write_offs_pending: false },
    ai: { enabled: true, monthly_token_budget: 500000, default_monthly_token_budget: 1000000, data_sharing_level: 'aggregates', available: true },
    usage: { month: '2026-12', requests: 42, input_tokens: 60000, output_tokens: 20000, total_tokens: 80000, budget: 500000, by_feature: [{ feature: 'ask', requests: 30, tokens: 60000 }, { feature: 'insights', requests: 12, tokens: 20000 }] },
    twoFactor: { enabled: false, confirmed_at: null, required: false, recovery_codes_left: null, pending_setup: false },
    tokens: [
      { id: 1, name: 'Chrome on Windows', last_used_at: '2026-12-26T10:00:00Z', expires_at: null, created_at: null, is_current: true },
      { id: 2, name: 'Tablet at the door', last_used_at: null, expires_at: '2027-02-01T10:00:00Z', created_at: null, is_current: false },
    ],
    activity: [
      { id: 'a-1', channel: 'session', succeeded: true, failure_reason: null, ip_address: '203.0.113.5', user_agent: null, created_at: '2026-12-26T10:00:00Z' },
      { id: 'a-2', channel: 'token', succeeded: false, failure_reason: 'invalid_credentials', ip_address: null, user_agent: null, created_at: '2026-12-25T10:00:00Z' },
    ],
    webhooks: [
      { id: 'w-1', url: 'https://erp.greenbasket.test/hooks', description: 'Accounts', events: ['sale.completed', 'order.placed'], is_active: true, secret_hint: 'whsec_…9f2c', last_delivery: { status: 'succeeded', event: 'sale.completed', at: '2026-12-26T10:00:00Z' }, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' },
      { id: 'w-2', url: 'https://stock.greenbasket.test/in', description: null, events: ['stock.low'], is_active: false, secret_hint: 'whsec_…11aa', last_delivery: null, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' },
    ],
    maxWebhooks: 20,
    deliveries: [delivery('d-1', 'succeeded'), delivery('d-2', 'failed', { attempts: 4, response_status: null, error: 'timeout' }), delivery('d-3', 'pending', { attempts: 2, response_status: 500, error: 'http_500', next_attempt_at: '2026-12-26T11:00:00Z' })],
    tills: [
      till('t-1', 'Till 1', { id: 's-1', name: 'Main store' }, { is_this_device: true }),
      till('t-2', 'Till 2', { id: 's-2', name: 'Uttara shop' }, { last_used_at: null }),
      till('t-3', 'Old till', null, { revoked_at: '2026-12-20T10:00:00Z' }),
    ],
    gateways: [
      gateway('cod', 'Cash on delivery', true, { max_order_total: '5000.00' }, { instructions: 'Pay the rider.', translations: { bn: { display_name: 'ক্যাশ অন ডেলিভারি' } } }),
      gateway('bank_transfer', 'Bank transfer', false, { hold_hours: 48 }),
      gateway('bkash_manual', 'bKash', true, { hold_hours: 24, account_number: '01712345678', account_type: 'personal' }),
      gateway('nagad_manual', 'Nagad', false, { hold_hours: 24 }),
      gateway('rocket_manual', 'Rocket', false, { hold_hours: 24 }),
    ],
  }
  const get = (what, data) => () => (state.broken === what ? refuse({}, 500, 'SERVER_ERROR', 'Something went wrong.') : data())
  /** Kept in `sent`; refused while `wrong` is set, else answered with what is kept from now on. */
  const put = (to, keep = () => null) => [to, (_q, body) => {
    sent.push({ to, body })
    return state.wrong ? refuse(state.wrong) : envelope(keep(body))
  }]
  const answers = {
    'GET /organization': get('organization', () => envelope(saved.organization)),
    'GET /settings/alerts': get('alerts', () => envelope(saved.alerts)),
    'GET /ai/settings': get('ai', () => envelope(saved.ai)),
    'GET /ai/usage': get('ai', () => envelope(saved.usage)),
    'GET /auth/two-factor': get('profile', () => envelope(saved.twoFactor)),
    'GET /auth/tokens': get('profile', () => envelope(saved.tokens)),
    'GET /auth/login-activity': get('profile', () => listed(saved.activity, 10)),
    'GET /webhooks': get('webhooks', () => envelope(saved.webhooks, { events: [{ key: 'sale.completed', description: 'A sale is completed' }, { key: 'order.placed', description: 'An order is placed' }, { key: 'stock.low', description: 'Stock is low' }], max_endpoints: saved.maxWebhooks })),
    'GET /pos/terminals': get('tills', () => envelope(saved.tills)),
    'GET /payment-gateways': get('gateways', () => envelope(saved.gateways)),
    'GET /branches': () => listed(BRANCHES, 100),
    ...Object.fromEntries([
      put('PATCH /organization', (body) => Object.assign(saved.organization, body, { settings: { ...saved.organization.settings, ...body.settings } })),
      put('PATCH /settings/alerts', (body) => Object.assign(saved.alerts, body)),
      put('PATCH /ai/settings', (body) => Object.assign(saved.ai, body)),
      put('PUT /auth/password'),
      put('PUT /profile/pin'),
      put('DELETE /auth/tokens/2', () => { saved.tokens = saved.tokens.filter((token) => token.id !== 2); return null }),
      put('POST /webhooks/w-1/test', () => delivery('d-9', 'succeeded')),
      put('POST /webhooks/w-1/secret', () => ({ ...saved.webhooks[0], secret: 'whsec_new' })),
      put('DELETE /webhooks/w-2', () => { saved.webhooks = saved.webhooks.filter((one) => one.id !== 'w-2'); return null }),
      put('POST /webhooks/deliveries/d-2/retry', () => delivery('d-2', 'pending')),
      put('POST /pos/terminals', (body) => { const made = till('t-4', body.name, { id: body.store_id, name: 'Main store' }, { is_this_device: true }); saved.tills = [...saved.tills.map((one) => ({ ...one, is_this_device: false })), made]; return made }),
      put('DELETE /pos/terminals/t-2', () => { Object.assign(saved.tills[1], { revoked_at: '2026-12-27T10:00:00Z' }); return null }),
      ...['cod', 'bank_transfer', 'bkash_manual', 'nagad_manual', 'rocket_manual'].map((code) => put(`PUT /payment-gateways/${code}`, (body) => Object.assign(saved.gateways.find((one) => one.code === code), body))),
    ]),
    ...Object.fromEntries(['w-1', 'w-2'].map((id) => [`GET /webhooks/${id}/deliveries`, (q) => listed(id === 'w-1' ? saved.deliveries.filter((one) => !q.get('status') || one.status === q.get('status')) : [])])),
    ...Object.fromEntries(['d-1', 'd-2', 'd-3'].map((id) => [`GET /webhooks/deliveries/${id}`, () => envelope(saved.deliveries.find((one) => one.id === id))])),
  }
  return { state, sent, saved, answers }
}
