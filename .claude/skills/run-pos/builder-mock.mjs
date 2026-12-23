// Mocked backend for the store builder (page builder) editor, so the admin SPA can be driven with no
// Laravel server or database. Ported from frontend/e2e/store-builder-b12a.spec.ts: one page
// ("Sweets") with a heading, a text and a button in one section, a second page ("Eid offers"),
// and a draft endpoint that keeps whatever the editor saves in `backend.content`.

export const DOC_ID = '01a1c9d9-0000-7000-8000-0000000000c1'
export const OTHER_ID = '01a1c9d9-0000-7000-8000-0000000000c2'

const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const page1 = (items) => envelope(items, { pagination: { current_page: 1, per_page: 24, total: items.length, last_page: 1 } })

const me = {
  user: { id: 'u-1', name: 'Nadia Store', email: 'nadia@berry.test', phone: null, is_platform_admin: false, last_login_at: null },
  organization: { id: 'o-1', name: 'Green Basket', slug: 'green-basket', base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', ai_enabled: false },
  roles: [{ id: 'r-9', name: 'Online Store Manager', system_key: 'online_store_manager' }],
  permissions: ['branches.view', 'media.manage', 'storefront.manage', 'storefront.view', 'storefront.publish'],
  branches: [{ id: 'b-1', code: 'MAIN', name: 'Main Branch', is_active: true }],
  ai_enabled: false,
}

const themeSettings = {
  colors: { primary: '#0f766e', primary_foreground: '#ffffff', accent: '#134e4a', accent_foreground: '#ffffff', highlight: '#15803d', sale: '#c2410c', heading: '#10302c', text: '#475569', canvas: '#f0fdfa', surface: '#ffffff', border: '#cce7e1' },
  typography: { heading_font: 'baloo', body_font: 'poppins' },
  shape: { button_style: 'pill', card_radius: 12 },
  layout: { container_width: 1170, sticky_header: true },
  logo_media_id: null,
  favicon_media_id: null,
  announcement: { enabled: false, text: null, link: null, background: '#6f55c2', foreground: '#ffffff', starts_at: null, ends_at: null },
  footer: { about: null, copyright: null, contact: { email: null, phone: null, address: null }, social: { facebook: null, instagram: null, youtube: null, tiktok: null, x: null, linkedin: null }, payment_logo_media_ids: [] },
}

const bootstrap = {
  store: { name: 'Green Basket', description: 'Organic groceries', prices_include_tax: true, currency: 'BDT', locales: ['en'], default_locale: 'en' },
  locale: 'en',
  preview: false,
  builder: { home: false },
  theme: { ...themeSettings, logo: null, favicon: null, announcement: null, footer: { about: null, copyright: null, contact: { email: null, phone: null, address: null }, social: {}, payment_logos: [] }, custom_css: null },
  menus: {},
}

const meta = (type, group, label, translatable, props, children = null) => ({ type, group, label, translatable, props, children })
const ELEMENTS = [
  meta('heading', 'content', 'Heading', ['text'], { text: 'Heading', level: 2, link: null }),
  meta('text', 'content', 'Text', ['html'], { html: '<p>Write something here.</p>' }),
  meta('button', 'content', 'Button', ['label'], { label: 'Shop now', link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false }),
  meta('divider', 'layout', 'Divider', [], { line: 'solid', thickness: 1, width: 100, color: 'theme:border', align: 'center' }),
  meta('spacer', 'layout', 'Spacer', [], {}),
  meta('inner_row', 'layout', 'Inner row', [], {}, 'columns'),
]

const VIS = { desktop: true, tablet: true, mobile: true }
const node = (id, type, props, extra = {}) => ({ id, type, props, style: {}, visibility: VIS, hidden: false, schedule: null, translations: {}, ...extra })

const draft = () => ({
  schema_version: 1,
  sections: [
    node('s_intro', 'section', { layout: 'boxed', anchor: null }, {
      columns: [
        {
          id: 'c_intro',
          type: 'column',
          width: { base: 100 },
          style: {},
          elements: [
            node('e_title', 'heading', { text: 'Fresh sweets every morning', level: 1, link: null }),
            node('e_story', 'text', { html: '<p>Baked by hand since 1998.</p>' }),
            node('e_buy', 'button', { label: 'Order now', link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false }),
          ],
        },
      ],
    }),
  ],
})

/** Installs the routes on `page` and returns the live backend state (`backend.content` is the saved draft). */
export async function mockBuilder(page) {
  const b = { revision: 1, content: draft(), copies: [] }
  const summary = () => ({
    id: DOC_ID, kind: 'page', key: 'landing:sweets', title: 'Sweets', schema_version: 1, draft_revision: b.revision, has_unpublished_changes: true,
    draft_updated_at: '2026-11-14T08:00:00+00:00', published: null, path: '/p/sweets', preview_url: null, context: null,
  })
  const other = { id: OTHER_ID, kind: 'page', key: 'landing:eid', title: 'Eid offers', schema_version: 1, draft_revision: 4, has_unpublished_changes: false, draft_updated_at: null, published: null, path: '/p/eid', preview_url: null }
  // Catch-all first: Playwright tries the most recently added route first, so the specific ones below win.
  await page.route('**/api/v1/**', (route) => route.fulfill({ json: page1([]) }))
  await page.route('**/sanctum/csrf-cookie', (route) => route.fulfill({ status: 204, headers: { 'Set-Cookie': 'XSRF-TOKEN=run; Path=/' } }))
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: envelope(me) }))
  await page.route('**/api/v1/notifications/unread-count', (route) => route.fulfill({ json: envelope({ count: 0 }) }))
  await page.route('**/api/v1/storefront/link-targets*', (route) => route.fulfill({ json: envelope({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }) }))
  await page.route('**/api/v1/storefront/fonts', (route) => route.fulfill({ json: envelope({ fonts: [], limit: 4, max_bytes: 512000 }) }))
  await page.route('**/api/v1/storefront/theme/draft', (route) => route.fulfill({ json: envelope({ settings: themeSettings, draft_revision: 1, has_unpublished_changes: false, draft_updated_at: null, published: null, preview_url: null, custom_css: null, has_custom_css: false }) }))
  await page.route('**/api/v1/storefront/theme', (route) => route.fulfill({ json: envelope({ settings: themeSettings, custom_css: null, has_custom_css: false, updated_at: null }) }))
  await page.route('**/api/v1/storefront/builder/elements', (route) => route.fulfill({ json: envelope({ types: ELEMENTS, limits: {}, enums: {} }) }))
  await page.route('**/api/v1/storefront/builder/canvas-context*', (route) => route.fulfill({ json: envelope({ bootstrap, store_url: 'https://greenbasket.com.bd', locales: ['en'] }) }))
  await page.route('**/api/v1/storefront/builder/resolve', (route) => route.fulfill({ json: envelope({ data: {}, media: {}, errors: {} }) }))
  await page.route((url) => url.pathname.endsWith('/storefront/builder/documents'), (route) => route.fulfill({ json: envelope([summary(), other]) }))
  await page.route('**/api/v1/storefront/builder/sections/copy', (route) => {
    const body = route.request().postDataJSON()
    b.copies.push(body)
    return route.fulfill({ json: envelope({ results: body.document_ids.map((id) => ({ document_id: id, title: 'Eid offers', status: 'copied', section_id: 's_copy', revision: 5 })) }) })
  })
  await page.route(`**/api/v1/storefront/builder/documents/${DOC_ID}`, (route) => route.fulfill({ json: envelope({ ...summary(), content: b.content, global: null }) }))
  await page.route(`**/api/v1/storefront/builder/documents/${DOC_ID}/draft`, (route) => {
    b.revision += 1
    b.content = route.request().postDataJSON().content
    return route.fulfill({ json: envelope({ ...summary(), content: b.content, global: null }) })
  })
  return b
}

/** Element types of the first column, in order — handy to check what the editor saved. */
export const elementTypes = (b) => b.content.sections[0].columns[0].elements.map((e) => e.type)
