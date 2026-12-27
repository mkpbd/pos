// The server of the store's settings pages of U6, sixth group: shipping zones, menus, homepage and
// assistant (scenarios/app-design-settings-3.mjs). What is sent is kept in `sent`, what is saved in `saved`.
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const refuse = (details, status = 422, code = 'VALIDATION_FAILED', message = 'The given data was invalid.') => ({ status, json: { success: false, error: { code, message, details }, meta: { request_id: 'run' } } })

export const SETTINGS_PERMISSIONS = ['storefront.view', 'storefront.manage', 'storefront.publish', 'shipping.manage', 'media.manage']
/** The same person, who may only look (the shipping and assistant pages are for managers alone). */
export const VIEW_PERMISSIONS = ['storefront.view', 'shipping.manage']

const divisions = [{ id: 3, name: 'Dhaka' }, { id: 2, name: 'Chattogram' }]
const districts = [
  { id: 26, division_id: 3, name: 'Dhaka' }, { id: 47, division_id: 3, name: 'Gazipur' }, { id: 48, division_id: 3, name: 'Narayanganj' },
  { id: 12, division_id: 2, name: 'Cumilla' }, { id: 15, division_id: 2, name: 'Chattogram' },
]
const method = (id, name, fee, more = {}) => ({ id, name, description: null, fee, free_over: null, cod_allowed: true, cod_fee: '0.00', eta_min_days: 1, eta_max_days: 2, is_active: true, sort_order: 0, weight_included_kg: null, fee_per_extra_kg: '0.00', ...more })
const item = (id, label, url, children = []) => ({ id, type: 'custom', label, url, target_id: null, open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, children })
const section = (id, type, type_label, title, more = {}) => ({ id, type, type_label, title, subtitle: null, config: {}, banner_ids: [], item_ids: [], is_enabled: true, starts_at: null, ends_at: null, state: 'live', sort_order: 0, updated_at: null, ...more })
const TYPES = [
  { type: 'hero_slider', label: 'Hero slider', description: 'Full-width slides.', banner_placement: 'hero_slider', items: { min: 1, max: 10 }, defaults: { autoplay_seconds: 6, height: 'large' } },
  { type: 'rich_text', label: 'Text block', description: 'Formatted text.', banner_placement: null, items: null, defaults: { body_html: '', alignment: 'left', width: 'narrow', background: null } },
  { type: 'newsletter', label: 'Newsletter sign-up', description: 'E-mail form.', banner_placement: null, items: null, defaults: { text: null, button_label: 'Subscribe', image_media_id: null, background: '#c2410c', foreground: '#ffffff' } },
]
const chat = (id, more = {}) => ({ id, started_at: '2026-12-20T08:00:00Z', last_message_at: '2026-12-20T08:05:00Z', language: 'en', signed_in: false, customer_name: null, message_count: 2, handed_off: false, status: 'closed', preview: 'How much is delivery to Sylhet?', ...more })
const CHATS = [chat('c-1'), chat('c-2', { language: 'bn', signed_in: true, customer_name: 'Rina Akter', handed_off: true, message_count: 6, preview: 'আমার অর্ডার কোথায়?' }), chat('c-3', { signed_in: true, preview: 'Do you have mangoes?' })]

export function settingsAnswers() {
  const state = { broken: null, wrong: null }
  const sent = []
  const saved = {
    zones: [
      {
        id: 'z-1', name: 'Inside Dhaka', is_active: true, sort_order: 0, districts: [{ id: 26, name: 'Dhaka' }],
        methods: [
          method('sm-1', 'Home delivery', '60.00', { description: 'To your door', free_over: '2000.00', weight_included_kg: '1.00', fee_per_extra_kg: '15.00' }),
          method('sm-2', 'Express', '120.00', { cod_allowed: false, eta_min_days: 0, eta_max_days: 0, sort_order: 1, is_active: false }),
        ],
      },
      { id: 'z-2', name: 'Outside Dhaka', is_active: true, sort_order: 1, districts: [{ id: 47, name: 'Gazipur' }, { id: 12, name: 'Cumilla' }], methods: [method('sm-3', 'Courier', '130.00', { cod_fee: '20.00', eta_min_days: 3, eta_max_days: 5 })] },
      { id: 'z-3', name: 'Islands', is_active: false, sort_order: 2, districts: [], methods: [] },
    ],
    menus: [
      { id: 'm-1', name: 'Main menu', location: 'main', location_label: 'Main navigation', is_active: true, updated_at: null, items: [item('i-1', 'Fruit', '/fruit', [item('i-2', 'Mango', '/fruit/mango')]), item('i-3', 'Offers', '/offers')] },
      { id: 'm-2', name: 'Help', location: 'footer_1', location_label: 'Footer column 1', is_active: false, updated_at: null, items: [item('i-4', 'Contact', '/contact')] },
    ],
    sections: [
      section('s-1', 'hero_slider', 'Hero slider', 'Fresh this week', { config: { autoplay_seconds: 6, height: 'large' }, banner_ids: ['bn-1', 'bn-2'] }),
      section('s-2', 'rich_text', 'Text block', null, { config: { body_html: '<p>Hello</p>', alignment: 'left', width: 'narrow', background: null }, state: 'scheduled' }),
      section('s-3', 'newsletter', 'Newsletter sign-up', 'Join us', { config: { text: null, button_label: 'Subscribe', image_media_id: null, background: '#c2410c', foreground: '#ffffff' }, is_enabled: false, state: 'disabled' }),
    ],
    store: {
      is_enabled: true, site_name: 'Green Basket', meta_description: null, fulfilment_store_id: null, whatsapp_number: null, updated_at: '2026-12-20T10:00:00Z',
      assistant: { enabled: true, name: 'Shop assistant', greeting: 'Hello! How can I help?', daily_conversation_limit: 200, handoff: 'contact', translations: { bn: { greeting: 'কীভাবে সাহায্য করতে পারি?' } } },
    },
  }
  const get = (name, data) => () => (state.broken === name ? refuse({}, 500, 'SERVER_ERROR', 'Something went wrong.') : envelope(data()))
  /** Kept in `sent`; refused while `wrong` is set, else answered with what is kept from now on. */
  const put = (to, keep) => (_q, body) => {
    sent.push({ to, body })
    if (state.wrong) return refuse(state.wrong)
    return envelope(keep(body))
  }
  const summary = ({ items: _items, ...menu }) => menu
  const answers = {
    'GET /geography/divisions': get('geography', () => divisions),
    'GET /geography/districts': get('geography', () => districts),
    'GET /shipping/zones': get('zones', () => saved.zones),
    'DELETE /shipping/zones/z-3': put('DELETE /shipping/zones/z-3', () => { saved.zones = saved.zones.filter((zone) => zone.id !== 'z-3'); return null }),
    'PATCH /shipping/methods/sm-3': put('PATCH /shipping/methods/sm-3', (body) => Object.assign(saved.zones[1].methods[0], body)),
    'GET /storefront/menus': get('menus', () => saved.menus.map(summary)),
    'GET /storefront/menus/m-1': get('menu', () => saved.menus[0]),
    'GET /storefront/menus/m-2': get('menu', () => saved.menus[1]),
    'PATCH /storefront/menus/m-1': put('PATCH /storefront/menus/m-1', (body) => Object.assign(saved.menus[0], body)),
    'PUT /storefront/menus/m-1/items': put('PUT /storefront/menus/m-1/items', (body) => Object.assign(saved.menus[0], body)),
    'GET /storefront/link-targets': get('targets', () => ({ pages: [{ id: 'pg-1', slug: 'about', title: 'About us', status: 'published' }], categories: [], brands: [], blog_categories: [], blog_posts: [] })),
    'GET /storefront/homepage-sections/types': get('types', () => TYPES),
    'GET /storefront/homepage-sections': get('sections', () => saved.sections),
    'PUT /storefront/homepage-sections/order': put('PUT /storefront/homepage-sections/order', (body) => (saved.sections = body.ids.map((id) => saved.sections.find((s) => s.id === id)))),
    'PATCH /storefront/homepage-sections/s-3': put('PATCH /storefront/homepage-sections/s-3', (body) => Object.assign(saved.sections.find((s) => s.id === 's-3'), body, { state: body.is_enabled ? 'live' : 'disabled' })),
    'GET /storefront/settings': get('store', () => saved.store),
    'PATCH /storefront/settings': put('PATCH /storefront/settings', (body) => Object.assign(saved.store, body, { updated_at: '2026-12-24T10:00:00Z' })),
    'GET /storefront/assistant/summary': get('summary', () => ({ conversations: 8, messages: 30, handed_off: 2, handed_off_share: 0.25, unavailable: 0, limit: 1, budget: 0, top_tools: [{ name: 'store_policies', count: 9 }, { name: 'search_products', count: 4 }] })),
    'GET /storefront/assistant/conversations': (q) => {
      if (state.broken === 'chats') return refuse({}, 500, 'SERVER_ERROR', 'Something went wrong.')
      const rows = CHATS.filter((c) => q.get('handed_off') !== '1' || c.handed_off)
      return envelope(rows, { pagination: { current_page: Number(q.get('page') ?? 1), per_page: 20, total: rows.length === 3 ? 43 : rows.length, last_page: rows.length === 3 ? 3 : 1 } })
    },
  }
  return { state, sent, saved, answers }
}
