// The server of the settings pages of U6, fifth group: HR, loyalty, tracking, product feeds and text
// messages (scenarios/app-design-settings-2.mjs). What is sent is kept in `sent`, what is saved in `saved`.
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const refuse = (details, status = 422, code = 'VALIDATION_FAILED', message = 'The given data was invalid.') => ({ status, json: { success: false, error: { code, message, details }, meta: { request_id: 'run' } } })

export const SETTINGS_PERMISSIONS = [
  'hr.view', 'hr.manage', 'attendance.view', 'leave.request', 'leave.approve', 'payroll.view', 'payroll.manage', 'loyalty.view', 'loyalty.manage',
  'marketing.view', 'marketing.manage', 'social.view', 'social.manage', 'cms.manage', 'storefront.custom_html', 'sms.view', 'sms.manage', 'settings.manage',
]
/** The same person, who may only look. */
export const VIEW_PERMISSIONS = ['hr.view', 'hr.manage', 'loyalty.view', 'marketing.view', 'social.view', 'sms.view']

const text = (en, bn, enabled = true) => ({ enabled, en, bn })
const TEMPLATES = {
  order_placed: text('{shop}: Order {order} received. Total Tk {total}. Track: {link}', '{shop}: আপনার অর্ডার {order} গৃহীত হয়েছে। মোট ৳{total}।'),
  order_confirmed: text('{shop}: Payment for order {order} received. Thank you!', '', false),
  order_shipped: text('{shop}: Order {order} handed to {courier}, tracking {tracking} {tracking_link}', ''),
  order_delivered: text('{shop}: Order {order} delivered. Thank you!', '{shop}: অর্ডার {order} পৌঁছে গেছে।'),
  order_cancelled: text('{shop}: Order {order} was cancelled.', ''),
  sale_receipt: text('{shop}: Thank you! Invoice {invoice}, total Tk {total}. {link}', '', false),
  due_reminder: text('{shop}: {name}, Tk {due} is due. {link}', '', false),
  cart_reminder: text('{shop}: {name}, your cart is waiting. {link}', '', false),
  batch_recall: text('{shop}: please bring back {product}, batch {batch}. Call {shop_phone}.', ''),
  birthday_points: text('{shop}: Happy birthday {name}! {points} points for you.', '', false),
  layaway_due: text('{shop}: {name}, Tk {due} on {order} is due by {date}.', '', false),
  order_ready: text('{shop}: Order {order} is ready at {branch}.', ''),
}
const message = (id, to_phone, purpose, body, status, more = {}) => ({ id, to_phone, purpose, body, segments: 1, encoding: 'gsm', driver: 'http', status, error: null, attempts: 1, created_at: '2026-12-24T08:30:00Z', sent_at: null, related: null, ...more })
const MESSAGES = [
  message('m-1', '01712345678', 'order_placed', 'Green Basket: Order W-10025 received. Total Tk 1,250.00.', 'sent'),
  message('m-2', '01811223344', 'otp', 'Your code is 4821.', 'failed', { error: 'gateway_refused', attempts: 3 }),
  message('m-3', '01911000000', 'batch_recall', 'গ্রিন বাস্কেট: অনুগ্রহ করে পণ্যটি ফেরত আনুন।', 'skipped', { encoding: 'unicode', segments: 2, driver: 'log' }),
]
const leaveType = (id, name, code, more = {}) => ({ id, name, code, paid: true, days_per_year: '10.0', accrual: 'fixed', carry_forward_max: null, requires_document: false, is_active: true, ...more })

export function settingsAnswers() {
  const state = { broken: null, wrong: null }
  const sent = []
  const saved = {
    hr: {
      weekly_off_days: [5], work_starts_at: '10:00', work_hours_per_day: '8.00', late_after_minutes: 15, half_day_after_minutes: 120, earned_leave_days_per: 18,
      absence_basis: 'gross', half_day_counts: '0.50', late_days_per_absence: 3, unmarked_as: 'present', overtime_multiplier: '2.00', overtime_hours_basis: 208, pf_employee_percent: '7.50', pf_employer_percent: '7.50',
      round_net_to: '1', festival_bonus_percent: '100.00', festival_bonus_min_service_months: 6, festival_bonus_prorate: true, payroll_second_approver: false,
      branches: [{ id: 'b-1', name: 'Main Branch', weekly_off_days: null }, { id: 'b-2', name: 'North', weekly_off_days: [5, 6] }],
    },
    types: [
      leaveType('lt-1', 'Casual leave', 'CL'), leaveType('lt-2', 'Earned leave', 'EL', { accrual: 'earned', days_per_year: null, carry_forward_max: '60.0' }),
      leaveType('lt-3', 'Leave without pay', 'LWP', { paid: false, days_per_year: null, is_active: false }),
    ],
    loyalty: {
      is_enabled: true, spend_amount: '100.00', points_per_spend: 1, point_value: '1.00', min_redeem_points: 50, expiry_months: 12, birthday_points: 25,
      tiers: [{ name: 'Silver', min_points: 500, bonus_percent: 5 }, { name: 'Gold', min_points: 2000, bonus_percent: 10 }],
    },
    tracking: {
      meta_pixel_id: '123456789012345', meta_capi_enabled: true, meta_capi_token_set: true, meta_test_event_code: 'TEST61537', ga4_measurement_id: 'G-ABCD123456', tiktok_pixel_id: 'C4A1B2C3D4E5F6G7H8I9',
      head_code: '<meta name="verify" content="1">', body_code: null, capi_last_status: 'failed', capi_last_error: 'The token has expired.', capi_last_sent_at: '2026-12-23T10:15:00Z', can_edit_code: true,
    },
    feeds: ['meta', 'tiktok', 'pinterest'].map((channel, i) => ({
      channel, enabled: i === 0, xml_url: `https://shop.example.com/feeds/${channel}/k3Jx9Qa.xml`, csv_url: `https://shop.example.com/feeds/${channel}/k3Jx9Qa.csv`,
      item_count: i === 0 ? 1240 : null, last_generated_at: i === 0 ? '2026-12-24T04:00:00Z' : null, updated_at: null,
    })),
    sms: {
      is_enabled: true, driver: 'http', http_url: 'https://sms.example.com/api', http_method: 'POST', http_body: 'form', param_to: 'to', param_message: 'msg', param_sender: 'from', param_api_key: 'key', api_key_set: true, sender_id: 'GREENBKT',
      extra_params: { type: 'text' }, success_contains: 'OK', phone_format: '880', monthly_limit: 5000, templates: TEMPLATES, default_templates: TEMPLATES,
      placeholders: ['shop', 'name', 'order', 'total', 'link', 'courier', 'tracking', 'tracking_link'], ready: true, otp_ready: true, usage: { month_sent: 1234, month_failed: 5, month_segments: 1502 },
    },
  }
  const get = (name, data) => () => (state.broken === name ? refuse({}, 500, 'SERVER_ERROR', 'Something went wrong.') : envelope(data()))
  /** Kept in `sent`; refused while `wrong` is set, else answered with what is kept from now on. */
  const put = (method, path, keep) => (_q, body) => {
    sent.push({ to: `${method} ${path}`, body })
    if (state.wrong) return refuse(state.wrong)
    return envelope(keep(body))
  }
  const answers = {
    'GET /hr/settings': get('hr', () => saved.hr),
    'PUT /hr/settings': put('PUT', '/hr/settings', (body) => Object.assign(saved.hr, body)),
    'PUT /hr/settings/branches/b-1': put('PUT', '/hr/settings/branches/b-1', (body) => { saved.hr.branches[0].weekly_off_days = body.weekly_off_days; return saved.hr }),
    'GET /hr/leave-types': get('types', () => saved.types),
    'POST /hr/leave-types': put('POST', '/hr/leave-types', (body) => { const made = { id: `lt-${saved.types.length + 1}`, ...body }; saved.types.push(made); return made }),
    'PUT /hr/leave-types/lt-1': put('PUT', '/hr/leave-types/lt-1', (body) => Object.assign(saved.types[0], body)),
    'GET /loyalty/settings': get('loyalty', () => saved.loyalty),
    'PUT /loyalty/settings': put('PUT', '/loyalty/settings', (body) => Object.assign(saved.loyalty, body)),
    'GET /marketing/tracking': get('tracking', () => saved.tracking),
    'PATCH /marketing/tracking': put('PATCH', '/marketing/tracking', ({ meta_capi_token, ...body }) => Object.assign(saved.tracking, body, meta_capi_token === undefined ? {} : { meta_capi_token_set: meta_capi_token !== null })),
    'POST /marketing/tracking/test': put('POST', '/marketing/tracking/test', () => ({ status: 'sent', error: null })),
    'GET /social/feeds': get('feeds', () => saved.feeds),
    'PATCH /social/feeds/tiktok': put('PATCH', '/social/feeds/tiktok', (body) => Object.assign(saved.feeds[1], body, { item_count: 1240 })),
    'POST /social/feeds/meta/rotate': put('POST', '/social/feeds/meta/rotate', () => Object.assign(saved.feeds[0], { xml_url: 'https://shop.example.com/feeds/meta/new.xml' })),
    'GET /sms/settings': get('sms', () => saved.sms),
    'PATCH /sms/settings': put('PATCH', '/sms/settings', ({ api_key, ...body }) => Object.assign(saved.sms, body, api_key === undefined ? {} : { api_key_set: api_key !== null })),
    'POST /sms/test': put('POST', '/sms/test', () => ({ status: 'sent', error: null, provider_status: 200, provider_response: 'OK 1701', segments: 1, encoding: 'gsm' })),
    'GET /sms/messages': (q) => {
      if (state.broken === 'messages') return refuse({}, 500, 'SERVER_ERROR', 'Something went wrong.')
      const rows = MESSAGES.filter((m) => !q.get('status') || m.status === q.get('status'))
      return envelope(rows, { pagination: { current_page: Number(q.get('page') ?? 1), per_page: 20, total: rows.length === 3 ? 43 : rows.length, last_page: rows.length === 3 ? 3 : 1 } })
    },
  }
  return { state, sent, saved, answers }
}
