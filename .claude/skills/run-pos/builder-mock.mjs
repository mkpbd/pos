// Mocked backend for the store builder (page builder) editor, so the admin SPA can be driven with no
// Laravel server or database. Ported from frontend/e2e/store-builder-b12a.spec.ts: one page
// ("Sweets") with a heading, a text and a button in one section, a second page ("Eid offers"),
// and a draft endpoint that keeps whatever the editor saves in `backend.content`.
// R3 (from frontend/e2e/store-builder.spec.ts): the Image element, two section templates
// (Templates panel; inserting one is logged in `backend.instantiated`), a media library of two
// pictures in a folder (the image picker; `/favicon.svg` stands in for the files), and the page
// list (/admin/storefront/pages). Calls no route answers are logged in `backend.unmocked`.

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
  meta('image', 'content', 'Image', ['alt'], { media_id: null, alt: '', link: null, aspect: 'auto', fit: 'cover' }),
]

// Templates panel: section templates for pages (no picture → the panel draws a placeholder).
const PAGES = ['page']
export const TEMPLATES = [
  { id: 'neutral-hero', scope: 'section', preset: null, category: 'hero', name: 'Welcome hero', description: 'A big welcome with a call to action', thumbnail_url: null, allowed_in: PAGES, source: 'builtin' },
  { id: 'neutral-cta', scope: 'section', preset: null, category: 'cta', name: 'Call-to-action band', description: 'A short message and a button', thumbnail_url: null, allowed_in: PAGES, source: 'builtin' },
]

// Media library: two pictures, one of them in the folder "Shop front".
export const FOLDER_ID = '5a1e0000-0000-4000-8000-0000000000f1'
const mediaItem = (id, alt, folder) => ({ id, url: '/favicon.svg', srcset: '/favicon.svg 1600w', width: 1600, height: 1000, alt, focal: null, folder_id: folder, original_name: `${alt}.jpg`, mime_type: 'image/jpeg', size: 1200, created_at: '2026-12-01T08:00:00+00:00' })
export const MEDIA = [mediaItem('5a1e0000-0000-4000-8000-0000000000a1', 'Summer look', FOLDER_ID), mediaItem('5a1e0000-0000-4000-8000-0000000000b2', 'Market stall', null)]

const VIS = { desktop: true, tablet: true, mobile: true }
const node = (id, type, props, extra = {}) => ({ id, type, props, style: {}, visibility: VIS, hidden: false, schedule: null, translations: {}, ...extra })

// Fresh nodes for an inserted template (the server gives new ids each time).
let tplSeq = 0
const templateNodes = (id) => {
  const n = ++tplSeq
  const elements = id === 'neutral-cta'
    ? [node(`e_tc${n}`, 'heading', { text: 'Ready for the weekend?', level: 2, link: null }), node(`e_tb${n}`, 'button', { label: 'See offers', link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false })]
    : [node(`e_th${n}`, 'heading', { text: 'Welcome to our kitchen', level: 1, link: null }), node(`e_tt${n}`, 'text', { html: '<p>Sweets made fresh every day.</p>' })]
  return [node(`s_tpl${n}`, 'section', { layout: 'boxed', anchor: null }, { columns: [{ id: `c_tpl${n}`, type: 'column', width: { base: 100 }, style: {}, elements }] })]
}

const draft = (title = 'Fresh sweets every morning', label = 'Order now') => ({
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
            node('e_title', 'heading', { text: title, level: 1, link: null }),
            node('e_story', 'text', { html: '<p>Baked by hand since 1998.</p>' }),
            node('e_buy', 'button', { label, link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false }),
          ],
        },
      ],
    }),
  ],
})

// R8: version history — version 2 is live ("Eid sale"), version 1 before it, and a saved copy.
export const LIVE = { version_id: 'v-2', number: 2, published_at: '2026-11-13T08:00:00+00:00' }
const VERSIONS = () => [
  { id: 'cp-1', kind: 'checkpoint', number: null, name: 'Before the Eid changes', note: null, via: null, published_at: null, created_by: { id: 'u-1', name: 'Nadia Store' }, created_at: '2026-11-14T09:00:00+00:00', content: draft() },
  { id: 'v-2', kind: 'version', number: 2, name: 'Eid sale', note: 'Eid banners', via: 'manual', published_at: LIVE.published_at, created_by: { id: 'u-1', name: 'Nadia Store' }, created_at: LIVE.published_at, content: draft('Sweets for Eid', 'Shop the Eid box') },
  { id: 'v-1', kind: 'version', number: 1, name: null, note: null, via: 'manual', published_at: '2026-11-12T08:00:00+00:00', created_by: null, created_at: '2026-11-12T08:00:00+00:00', content: draft('Fresh sweets', 'Order now') },
]
// The render payload drops translations, as the server's does.
const renderOf = (content) => {
  const strip = ({ translations: _t, ...rest }) => rest
  return { sections: content.sections.map((s) => ({ ...strip(s), columns: s.columns.map((c) => ({ ...c, elements: c.elements.map(strip) })) })), data: {}, media: {} }
}
// What changed from one content to another: the text fields of elements found in both, plus added / removed.
const TEXT_FIELDS = { heading: 'text', text: 'html', button: 'label' }
const compareOf = (from, to) => {
  const all = (c) => new Map(c.sections.flatMap((s) => s.columns.flatMap((col) => col.elements)).map((e) => [e.id, e]))
  const a = all(from)
  const b = all(to)
  const changed = [...a.values()].filter((e) => b.has(e.id) && TEXT_FIELDS[e.type] && e.props[TEXT_FIELDS[e.type]] !== b.get(e.id).props[TEXT_FIELDS[e.type]])
    .map((e) => ({ node_id: e.id, type: e.type, fields: [{ field: `props.${TEXT_FIELDS[e.type]}`, before: e.props[TEXT_FIELDS[e.type]], after: b.get(e.id).props[TEXT_FIELDS[e.type]] }] }))
  const side = (x, y) => [...x.values()].filter((e) => !y.has(e.id)).map((e) => ({ id: e.id, type: e.type, kind: 'element', parent_id: null, label: null }))
  return { added: side(b, a), removed: side(a, b), changed, moved: [], device_moved: [] }
}
const entryOf = ({ content: _c, ...rest }) => rest

/** Installs the routes on `page` and returns the live backend state (`backend.content` is the saved draft). */
export async function mockBuilder(page) {
  const b = { revision: 1, content: draft(), copies: [], instantiated: [], unmocked: [], versions: VERSIONS(), restored: [] }
  const summary = () => ({
    id: DOC_ID, kind: 'page', key: 'landing:sweets', title: 'Sweets', schema_version: 1, draft_revision: b.revision, has_unpublished_changes: true,
    draft_updated_at: '2026-11-14T08:00:00+00:00', published: LIVE, path: '/p/sweets', preview_url: null, context: null,
  })
  const other = { id: OTHER_ID, kind: 'page', key: 'landing:eid', title: 'Eid offers', schema_version: 1, draft_revision: 4, has_unpublished_changes: false, draft_updated_at: null, published: null, path: '/p/eid', preview_url: null }
  // Catch-all first: Playwright tries the most recently added route first, so the specific ones below win.
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url())
    b.unmocked.push(`${route.request().method()} ${url.pathname.replace('/api/v1', '')}`)
    return route.fulfill({ json: page1([]) })
  })
  await page.route('**/sanctum/csrf-cookie', (route) => route.fulfill({ status: 204, headers: { 'Set-Cookie': 'XSRF-TOKEN=run; Path=/' } }))
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ json: envelope(me) }))
  await page.route('**/api/v1/notifications/unread-count', (route) => route.fulfill({ json: envelope({ count: 0 }) }))
  await page.route('**/api/v1/storefront/link-targets*', (route) => route.fulfill({ json: envelope({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }) }))
  await page.route('**/api/v1/storefront/fonts', (route) => route.fulfill({ json: envelope({ fonts: [], limit: 4, max_bytes: 512000 }) }))
  await page.route('**/api/v1/storefront/theme/draft', (route) => route.fulfill({ json: envelope({ settings: themeSettings, draft_revision: 1, has_unpublished_changes: false, draft_updated_at: null, published: null, preview_url: null, custom_css: null, has_custom_css: false }) }))
  await page.route('**/api/v1/storefront/theme', (route) => route.fulfill({ json: envelope({ settings: themeSettings, custom_css: null, has_custom_css: false, updated_at: null }) }))
  await page.route('**/api/v1/storefront/builder/elements', (route) => route.fulfill({ json: envelope({ types: ELEMENTS, limits: {}, enums: {} }) }))
  await page.route('**/api/v1/storefront/builder/canvas-context*', (route) => route.fulfill({ json: envelope({ bootstrap, store_url: 'https://greenbasket.com.bd', locales: ['en'] }) }))
  await page.route('**/api/v1/storefront/builder/resolve', (route) => {
    const ids = route.request().postDataJSON()?.media_ids ?? []
    const media = Object.fromEntries(ids.map((id) => [id, { url: '/favicon.svg', srcset: '/favicon.svg 1600w', width: 1600, height: 1000, alt: null }]))
    return route.fulfill({ json: envelope({ data: {}, media, errors: {} }) })
  })
  await page.route('**/api/v1/storefront/builder/templates*', (route) => {
    const scope = new URL(route.request().url()).searchParams.get('scope')
    return route.fulfill({ json: envelope(scope && scope !== 'section' ? [] : TEMPLATES) })
  })
  await page.route('**/api/v1/storefront/builder/templates/*/instantiate', (route) => {
    const id = new URL(route.request().url()).pathname.split('/templates/')[1].split('/')[0]
    b.instantiated.push(id)
    return route.fulfill({ json: envelope({ context: 'page', nodes: templateNodes(id), imported: { media: 0, banners: 0, banners_reused: 0 } }) })
  })
  await page.route((url) => url.pathname.endsWith('/api/v1/media'), (route) => {
    const q = new URL(route.request().url()).searchParams
    const ids = q.get('ids')?.split(',')
    const folder = q.get('folder')
    const search = q.get('search')?.toLowerCase()
    const items = MEDIA.filter((m) => (!ids || ids.includes(m.id)) && (!folder || (folder === 'none' ? m.folder_id === null : m.folder_id === folder)) && (!search || m.alt.toLowerCase().includes(search)))
    return route.fulfill({ json: page1(items) })
  })
  await page.route('**/api/v1/media/folders', (route) => route.fulfill({ json: envelope([{ id: FOLDER_ID, name: 'Shop front', media_count: 1 }], { unfiled_count: 1, total_count: MEDIA.length }) }))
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
  // R8: version history — list, rename, delete a saved copy, save one, a version as the canvas draws it, compare, restore.
  const docPath = `/api/v1/storefront/builder/documents/${DOC_ID}/`
  await page.route((url) => url.pathname.startsWith(docPath) && /^(versions|checkpoints|compare)(\/|$)/.test(url.pathname.slice(docPath.length)), (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const [what, id, action] = url.pathname.slice(docPath.length).split('/')
    const version = b.versions.find((v) => v.id === id)
    const contentOf = (side) => (side === 'draft' ? b.content : (b.versions.find((v) => v.id === (side === 'live' ? LIVE.version_id : side)) ?? {}).content)
    const missing = () => route.fulfill({ status: 404, json: { success: false, error: { code: 'NOT_FOUND', message: 'Not found', details: {} }, meta: { request_id: 'run' } } })
    if (what === 'compare') {
      const from = contentOf(url.searchParams.get('from'))
      const to = contentOf(url.searchParams.get('to'))
      return from && to ? route.fulfill({ json: envelope(compareOf(from, to)) }) : missing()
    }
    if (what === 'checkpoints') {
      const item = { id: `cp-${b.versions.length + 1}`, kind: 'checkpoint', number: null, name: request.postDataJSON().name, note: null, via: null, published_at: null, created_by: { id: 'u-1', name: 'Nadia Store' }, created_at: '2026-11-15T09:00:00+00:00', content: structuredClone(b.content) }
      b.versions.unshift(item)
      return route.fulfill({ status: 201, json: envelope(entryOf(item)) })
    }
    if (!id) return route.fulfill({ json: envelope(b.versions.map(entryOf)) })
    if (!version) return missing()
    if (action === 'render') return route.fulfill({ json: envelope({ ...renderOf(version.content), snapshot: { kind: version.kind, id: version.id, number: version.number, name: version.name } }) })
    if (action === 'restore') {
      b.revision += 1
      b.content = structuredClone(version.content)
      b.restored.push(id)
      return route.fulfill({ json: envelope({ ...summary(), content: b.content, global: null }) })
    }
    if (request.method() === 'PATCH') {
      version.name = request.postDataJSON().name
      return route.fulfill({ json: envelope(entryOf(version)) })
    }
    if (request.method() === 'DELETE') {
      b.versions = b.versions.filter((v) => v !== version)
      return route.fulfill({ status: 204, body: '' })
    }
    return missing()
  })
  return b
}

/** Element types of the first column, in order — handy to check what the editor saved. */
export const elementTypes = (b) => b.content.sections[0].columns[0].elements.map((e) => e.type)
