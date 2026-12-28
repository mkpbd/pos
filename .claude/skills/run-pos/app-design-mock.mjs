// Mocked backend for the page builder on the admin's own pages (U1; Customers unless `target` names
// another page of app-pages.json, U2; `also`: pages the list shows besides it, each with a design of
// its own once one is made (U4, `backend.others`); `answers`: their data; `branches`: those the person works in). The person
// signed in may design and publish admin pages and has no right to the online store, so any call
// the server would refuse them is answered 403 and logged in `backend.refused`.
// The starting design is built from the server's own list of pages (app-pages.json) the way
// AppPages::starter does; `app-elements.json` is ElementRegistry::metadata() for the context `app`.
import { readFileSync } from 'node:fs'

const PAGES = JSON.parse(readFileSync(new URL('../../../backend/app/Modules/Storefront/Domain/Builder/app-pages.json', import.meta.url), 'utf8'))
const ELEMENTS = JSON.parse(readFileSync(new URL('./app-elements.json', import.meta.url), 'utf8'))

export const APP_DOC_ID = '01a1c9d9-0000-7000-8000-0000000000d1'

const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const refusal = (status, code, message) => ({ status, json: { success: false, error: { code, message, details: {} }, meta: { request_id: 'run' } } })
const VIS = { desktop: true, tablet: true, mobile: true }

const GROUPS = [
  { id: 'g-1', name: 'Traders', description: 'Buys in bulk', discount_percent: '5.00', price_level: 'wholesale', customers_count: 4 },
  { id: 'g-2', name: 'Members', description: null, discount_percent: '0.00', price_level: 'retail', customers_count: 8 },
]
const NAMES = ['Rina Akter', 'Kamrul Islam', 'Shirin Sultana', 'Abdul Karim', 'Nusrat Jahan', 'Tanvir Ahmed', 'Farzana Yasmin', 'Rafiq Uddin', 'Sadia Rahman', 'Jashim Mia', 'Mitu Das', 'Habib Khan']
const CUSTOMERS = NAMES.map((name, i) => ({ id: `c-${i + 1}`, code: `CUS-${String(i + 1).padStart(5, '0')}`, name, phone: i % 4 === 3 ? null : `0171100${String(1000 + i)}`, email: null, group: i % 3 === 2 ? null : { id: GROUPS[i % 2].id, name: GROUPS[i % 2].name, discount_percent: GROUPS[i % 2].discount_percent }, credit_limit: i % 2 ? '0.00' : '5000.00', opening_balance: '0.00', is_active: true, archived_at: null }))

// A page's parts one by one (U4), in the page's own width and columns (U5), else the page as a whole (U2).
export function starter(target) {
  const { parts, layout } = PAGES[target]
  const single = Object.keys(parts).filter((id) => !parts[id].whole)
  const below = (gap, width) => (gap > 0 || width ? { base: { ...(width && { size: { max_width: width } }), ...(gap > 0 && { spacing: { margin: { bottom: `${gap}px` } } }) } } : {})
  const node = (rest) => ({ ...rest, visibility: VIS, hidden: false, schedule: null, translations: {} })
  const element = (id, gap = parts[id].gap) => node({ id: `p-${id.replaceAll('_', '-')}`, type: 'app_part', props: { part: `${target}:${id}`, fields: parts[id].fields.map((f) => ({ id: f.id, label: '', hidden: false, width: null })) }, style: below(gap, parts[id].width) })
  const elements = (layout?.parts ?? (single.length > 0 ? single : Object.keys(parts))).map((entry, i) =>
    typeof entry === 'string'
      ? element(entry)
      : node({ id: `r-${i}`, type: 'inner_row', props: {}, style: below(8), columns: entry.map((column, n) => ({ id: `c-${i}-${n}`, type: 'column', width: column.width, style: {}, elements: column.parts.map((id, at) => element(id, at === column.parts.length - 1 ? 0 : undefined)) })) }),
  )
  const style = layout?.width ? { base: { size: { max_width: layout.width }, spacing: { margin: { left: 'auto', right: 'auto' } } } } : {}
  return { schema_version: 1, sections: [node({ id: 's_page', type: 'section', props: { layout: 'full-bleed', anchor: null }, style: {}, columns: [{ id: 'c_page', type: 'column', width: { base: 100 }, style, elements }] })] }
}

// The render payload in one language: translated words put in place, hidden nodes left out.
function render({ id, page, content }, lang) {
  const put = (props, key, value) => {
    const path = key.split('.')
    const last = path.pop()
    const at = path.reduce((o, k) => (Array.isArray(o) ? o.find((x) => x.id === k) : o?.[k]), props)
    if (at && value) at[last] = value
  }
  const node = ({ translations, ...rest }) => {
    const out = structuredClone(rest)
    for (const [key, value] of Object.entries(translations?.[lang] ?? {})) if (out.props) put(out.props, key, value)
    if (out.columns) out.columns = out.columns.map((c) => ({ ...c, elements: c.elements.filter((e) => !e.hidden).map(node) }))
    return out
  }
  return { document: { id, key: `app:${page}`, title: PAGES[page].title, version: 1, source: 'published' }, sections: content.sections.filter((s) => !s.hidden).map(node), device_order: null, media: {}, data: {} }
}

export async function mockAppDesigns(page, { locale = 'en', content = null, permissions = [], target = 'customers.list', also = [], answers: more = {}, branches = [{ id: 'b-1', code: 'MAIN', name: 'Main Branch', is_active: true }] } = {}) {
  const others = {}
  const b = { id: APP_DOC_ID, page: target, content, revision: 1, live: null, liveVersion: 0, refused: [], writes: [], created: [], broken: false, locale, others, ai: false, styles: null }
  const designs = () => [b, ...Object.values(others)]
  const me = () => ({
    user: { id: 'u-1', name: 'Nadia Karim', email: 'nadia@berry.test', phone: null, is_platform_admin: false, last_login_at: null, locale: b.locale },
    organization: { id: 'o-1', name: 'Green Basket', slug: 'green-basket', base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', ai_enabled: b.ai },
    roles: [{ id: 'r-1', name: 'Organization Admin', system_key: 'organization_admin' }],
    permissions: ['app_design.manage', 'app_design.publish', 'customers.view', 'customers.create', 'customers.manage', 'dashboard.view', 'sales.view', ...permissions],
    branches,
    ai_enabled: b.ai,
    app_styles: b.styles, // U7: the published styles of the admin
    app_designs: Object.fromEntries(designs().filter((d) => d.live).map((d) => [d.page, d.liveVersion])),
  })
  const published = (d) => (d.live ? { version_id: `v-${d.liveVersion}`, number: d.liveVersion, published_at: '2026-12-25T08:00:00+00:00' } : null)
  const summary = (d) => ({ id: d.id, kind: 'app', key: `app:${d.page}`, title: PAGES[d.page].title, schema_version: 1, draft_revision: d.revision, has_unpublished_changes: JSON.stringify(d.content) !== JSON.stringify(d.live), draft_updated_at: '2026-12-25T08:00:00+00:00', published: published(d), path: null, preview_url: null, context: null })
  const detail = (d) => ({ ...summary(d), content: d.content, global: null })
  // Everything the editor and the page ask about one design.
  const answersOf = (d) => {
    const DOC = `/storefront/builder/documents/${d.id}`
    return {
      [`GET /app-designs/${d.page}`]: (q) => (b.broken ? refusal(500, 'SERVER_ERROR', 'Something went wrong.') : d.live ? envelope(render({ ...d, content: d.live }, q.get('lang') ?? b.locale)) : refusal(404, 'NO_APP_DESIGN', 'This page has no published design.')),
      [`GET ${DOC}`]: () => envelope(detail(d)),
      [`PUT ${DOC}/draft`]: (_q, body) => {
        d.revision += 1
        d.content = body.content
        return envelope(detail(d))
      },
      [`POST ${DOC}/publish`]: () => {
        d.live = structuredClone(d.content)
        d.liveVersion += 1
        return envelope(detail(d))
      },
      [`POST ${DOC}/unpublish`]: () => {
        d.live = null
        return envelope(detail(d))
      },
      [`POST ${DOC}/check`]: () => envelope({ issues: [], counts: { error: 0, warning: 0, tip: 0 }, checked_at: '2026-12-25T08:00:00+00:00' }),
      [`DELETE ${DOC}/presence`]: () => envelope(null),
      [`POST ${DOC}/presence`]: () => envelope({ editors: [], lock: null, you: { can_edit: true } }),
      [`GET ${DOC}/comments`]: () => envelope([]),
      [`GET ${DOC}/versions`]: () => envelope(d.live ? [{ id: `v-${d.liveVersion}`, kind: 'version', number: d.liveVersion, name: null, note: null, via: 'manual', published_at: '2026-12-25T08:00:00+00:00', created_by: { id: 'u-1', name: 'Nadia Karim' }, created_at: '2026-12-25T08:00:00+00:00' }] : []),
    }
  }
  const answers = {
    'GET /auth/me': () => envelope(me()),
    'GET /notifications/unread-count': () => envelope({ count: 0 }),
    'GET /customer-groups': () => envelope(GROUPS),
    'GET /sales/customer-balances': () => envelope(Object.fromEntries(CUSTOMERS.map((c, i) => [c.id, i % 5 === 0 ? '1250.00' : '0.00']))),
    'GET /customers': (q) => {
      const found = CUSTOMERS.filter((c) => c.name.toLowerCase().includes((q.get('search') ?? '').toLowerCase()))
      const current = Number(q.get('page') ?? 1)
      return envelope(found.slice((current - 1) * 8, current * 8), { pagination: { current_page: current, per_page: 8, total: found.length, last_page: Math.max(1, Math.ceil(found.length / 8)) } })
    },
    'GET /app-designs': () => envelope([target, ...also].map((id) => ({ page: id, title: PAGES[id].title, route: PAGES[id].route, document: designs().filter((d) => d.page === id && d.content).map(summary)[0] ?? null }))),
    'GET /storefront/builder/elements': () => envelope({ types: ELEMENTS, limits: {}, enums: {} }),
    'POST /storefront/builder/resolve': () => envelope({ data: {}, media: {}, errors: {} }),
    'POST /storefront/builder/documents': (_q, body) => {
      b.created.push(body)
      const id = body.key.replace(/^app:/, '')
      const design = id === target ? b : (others[id] = { id: `${APP_DOC_ID.slice(0, -1)}${also.indexOf(id) + 2}`, page: id, revision: 1, live: null, liveVersion: 0 })
      design.content = starter(id)
      if (design !== b) Object.assign(answers, answersOf(design))
      return envelope(detail(design))
    },
    'GET /loyalty/settings': () => envelope({ enabled: false }),
    ...answersOf(b),
  }
  Object.assign(answers, more)
  await page.route('**/sanctum/csrf-cookie', (route) => route.fulfill({ status: 204, headers: { 'Set-Cookie': 'XSRF-TOKEN=run; Path=/' } }))
  await page.route('**/api/v1/**', (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api/v1', '')
    const name = `${request.method()} ${path}`
    if (request.method() !== 'GET') b.writes.push(name)
    const answer = answers[name]
    if (!answer) {
      b.refused.push(name)
      return route.fulfill(refusal(403, 'FORBIDDEN', 'You do not have permission to do this.'))
    }
    const body = answer(url.searchParams, request.postDataJSON())
    return route.fulfill(body.status ? body : { json: body })
  })
  return b
}

/** Every part of a saved design, those in a row of columns too (U5). */
export const partsOf = (content) => {
  const all = (elements) => elements.flatMap((e) => (e.columns ? e.columns.flatMap((c) => all(c.elements)) : e.type === 'app_part' ? [e] : []))
  return all(content.sections.flatMap((s) => s.columns.flatMap((c) => c.elements)))
}

/** Part ids of the saved draft in page order, extra elements by their type. */
export const draftOrder = (b) => b.content.sections.flatMap((s) => s.columns.flatMap((c) => c.elements)).map((e) => (e.type === 'app_part' ? e.props.part.split(':')[1] : e.type))
