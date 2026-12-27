// The server of the store's own settings and theme (U6, sixth group, second half;
// scenarios/app-design-settings-4.mjs). What is sent is kept in `sent`, what is saved in `saved`.
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const refuse = (details, status = 422, code = 'VALIDATION_FAILED', message = 'The given data was invalid.') => ({ status, json: { success: false, error: { code, message, details }, meta: { request_id: 'run' } } })

export const SETTINGS_PERMISSIONS = ['storefront.view', 'storefront.manage', 'storefront.publish', 'storefront.custom_css', 'media.manage', 'branches.view', 'web_orders.view', 'payment_gateways.manage', 'sms.view']
/** The same person, who may only look. */
export const VIEW_PERMISSIONS = ['storefront.view', 'branches.view']

const colors = (primary, accent, canvas) => ({
  primary, primary_foreground: '#ffffff', accent, accent_foreground: '#ffffff', highlight: '#2fb79a', sale: '#c2410c', heading: '#1f2937', text: '#4b5563', canvas, surface: '#ffffff', border: '#e1e1e1',
  button: primary, button_foreground: '#ffffff', button_hover: null, link: accent,
})
const typography = { heading_font: 'baloo', body_font: 'poppins', bangla_heading_font: null, bangla_body_font: null, bangla_line_height: 1.7, bangla_scale: 1, body_size: 16, heading_scale: 1.25, line_height: 1.5, heading_weight: 700, mobile_scale: 1, letter_spacing: 0 }
const layout = { container_width: 1170, sticky_header: true, full_width: false, size_guide_width: 'standard', header_style: 'standard', footer_style: 'columns', card_style: 'standard', hero_style: 'full', heading_case: 'normal', top_bar: 'none' }
const preset = (key, name, description, primary, accent, canvas) => ({ key, name, description, theme: { colors: colors(primary, accent, canvas), typography, shape: { button_style: 'pill', card_radius: 12 }, layout, preset: key } })
const PRESETS = [
  preset('default', 'Standard', 'Warm and friendly.', '#b45309', '#6d28d9', '#f3f7fa'),
  preset('fashion', 'Fashion', 'Quiet and elegant.', '#111827', '#9d174d', '#faf7f2'),
  preset('grocery', 'Grocery', 'Fresh and clear.', '#15803d', '#b45309', '#f6faf3'),
]
const name = (id, branch, code) => ({ id, branch_id: branch, name: id === 's-1' ? 'Main store' : 'Uttara shop', code, is_active: true, is_default: true })
const BRANCHES = [
  { id: 'b-1', name: 'Main Branch', code: 'MAIN', is_active: true, stores: [name('s-1', 'b-1', 'MAIN-1')] },
  { id: 'b-2', name: 'Uttara', code: 'UTT', is_active: true, stores: [name('s-2', 'b-2', 'UTT-1')] },
]

export function settingsAnswers() {
  const state = { broken: null, wrong: null, conflict: false }
  const sent = []
  const saved = {
    store: {
      is_enabled: true, site_name: 'Green Basket', meta_description: 'Fresh food in Dhaka', fulfilment_store_id: 's-1', guest_checkout_enabled: true, return_window_days: 7, allow_indexing: true,
      bangla_enabled: true, default_locale: 'en', bangla_digits: false, share_buttons: true, whatsapp_number: '8801712345678', whatsapp_order_button: true, whatsapp_chat_button: false,
      checkout_email: 'optional', checkout_phone_verification: 'off', checkout_division: 'optional', checkout_postcode: 'optional', checkout_area: 'list', checkout_notes: 'optional',
      checkout_custom_fields: [{ key: 'gift', label: 'Gift note', label_bn: 'উপহারের কথা', type: 'text', required: false, options: [] }], checkout_field_labels: { phone: { en: 'Mobile' } }, sms_ready: true, otp_ready: false,
      cod_review: 'risky', cod_review_min_success_rate: 70, cod_review_new_numbers: false, cod_advance: 'risky', cod_advance_amount: 'fixed', cod_advance_fixed: '100.00', cod_advance_hold_hours: 24, cod_advance_ready: false,
      cart_reminders: true, cart_reminder_after_hours: 3, email_shipped: true, email_delivered: false, updated_at: '2026-12-20T10:00:00Z',
    },
    domains: [
      { id: 'd-1', host: 'shop.greenbasket.test', is_primary: true, entry_path: null, created_at: null },
      { id: 'd-2', host: 'eid.greenbasket.test', is_primary: false, entry_path: '/p/eid-sale', created_at: null },
    ],
    theme: {
      settings: {
        colors: colors('#b45309', '#6d28d9', '#f3f7fa'), typography, palette: [{ name: 'Leaf', hex: '#15803d' }], shape: { button_style: 'pill', card_radius: 12 },
        layout: { ...layout, product: { gallery: 'left', thumbnails: 'bottom', sticky_summary: true, details: 'tabs' } }, preset: 'default', logo_media_id: 'md-1', logo_height: { desktop: 48, mobile: null }, dark_mode: 'toggle', favicon_media_id: null,
        announcement: { enabled: true, text: 'Free delivery over 2,000', link: '/offers', background: '#6d28d9', foreground: '#ffffff', starts_at: null, ends_at: null, translations: { bn: { text: '২,০০০ টাকার উপরে ফ্রি ডেলিভারি' } } },
        footer: { about: 'Fresh food since 1998.', copyright: '© Green Basket', contact: { email: 'hello@greenbasket.test', phone: '01712345678', address: null }, social: { facebook: 'https://facebook.com/greenbasket', instagram: null, youtube: null, tiktok: null, x: null, linkedin: null }, payment_logo_media_ids: [] },
        effects: { add_to_cart: 'bump', button_feedback: true },
      },
      draft_revision: 5, has_unpublished_changes: true, draft_updated_at: '2026-12-20T10:00:00Z', published: { version_id: 'v-2', number: 2, published_at: '2026-12-10T10:00:00Z' }, preview_url: 'https://shop.greenbasket.test/?preview=draft', custom_css: '.price { color: green; }', has_custom_css: true,
    },
  }
  const get = (what, data) => () => (state.broken === what ? refuse({}, 500, 'SERVER_ERROR', 'Something went wrong.') : envelope(data()))
  /** Kept in `sent`; refused while `wrong` is set, else answered with what is kept from now on. */
  const put = (to, keep) => (_q, body) => {
    sent.push({ to, body })
    if (state.wrong) return refuse(state.wrong)
    return envelope(keep(body))
  }
  const image = { id: 'md-1', url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='48'%3E%3Crect width='120' height='48' fill='%2315803d'/%3E%3C/svg%3E", alt: 'Logo', title: 'Logo', original_name: 'logo.svg', mime_type: 'image/svg+xml', size: 900, width: 120, height: 48, variants: {}, created_at: '2026-12-01T10:00:00Z' }
  const answers = {
    'GET /storefront/settings': get('store', () => saved.store),
    'PATCH /storefront/settings': put('PATCH /storefront/settings', (body) => Object.assign(saved.store, body, { updated_at: '2026-12-24T10:00:00Z' })),
    'GET /storefront/domains': get('domains', () => saved.domains),
    'POST /storefront/domains': put('POST /storefront/domains', (body) => { const domain = { id: 'd-3', host: body.host, is_primary: false, entry_path: null, created_at: null }; saved.domains.push(domain); return domain }),
    'PATCH /storefront/domains/d-2': put('PATCH /storefront/domains/d-2', (body) => Object.assign(saved.domains[1], body)),
    'DELETE /storefront/domains/d-2': put('DELETE /storefront/domains/d-2', () => { saved.domains = saved.domains.filter((d) => d.id !== 'd-2'); return null }),
    'GET /storefront/cart-reminders/summary': get('reminders', () => ({ sent_30d: 14, ordered_30d: 3 })),
    'GET /branches': () => envelope(BRANCHES, { pagination: { current_page: 1, per_page: 100, total: 2, last_page: 1 } }),
    'GET /storefront/builder/documents': () => envelope([{ id: 'doc-1', kind: 'page', key: 'landing:eid-sale', title: 'Eid sale', schema_version: 1, draft_revision: 1, has_unpublished_changes: false, draft_updated_at: null, published: { version_id: 'v-1', number: 1, published_at: null }, path: '/p/eid-sale', preview_url: null }]),
    'GET /storefront/theme/draft': get('theme', () => saved.theme),
    'PUT /storefront/theme/draft': (_q, body) => {
      sent.push({ to: 'PUT /storefront/theme/draft', body })
      if (state.wrong) return refuse(state.wrong)
      return envelope(Object.assign(saved.theme, { settings: body.settings, draft_revision: body.revision + 1, has_unpublished_changes: true }))
    },
    'POST /storefront/theme/publish': put('POST /storefront/theme/publish', () => Object.assign(saved.theme, { has_unpublished_changes: false, published: { version_id: 'v-3', number: 3, published_at: '2026-12-24T10:00:00Z' } })),
    'POST /storefront/theme/presets/grocery/apply': put('POST /storefront/theme/presets/grocery/apply', () => Object.assign(saved.theme, { settings: { ...saved.theme.settings, ...PRESETS[2].theme, layout: saved.theme.settings.layout }, draft_revision: saved.theme.draft_revision + 1 })),
    'PUT /storefront/theme/custom-css': put('PUT /storefront/theme/custom-css', (body) => { Object.assign(saved.theme, { custom_css: body.custom_css }); return { settings: saved.theme.settings, custom_css: body.custom_css, has_custom_css: true } }),
    'GET /storefront/theme/presets': get('presets', () => PRESETS),
    'GET /storefront/theme/versions': () => envelope([{ id: 'v-2', number: 2, note: 'Eid colours', published_at: '2026-12-10T10:00:00Z', created_by: { id: 'u-1', name: 'Nadia' }, created_at: null }]),
    'GET /storefront/fonts': () => envelope({ fonts: [], limit: 4, max_bytes: 512000 }),
    'GET /media': () => envelope([image], { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }),
    'GET /media/folders': () => envelope([]),
  }
  return { state, sent, saved, answers }
}
