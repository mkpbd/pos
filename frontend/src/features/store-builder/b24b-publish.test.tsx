import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage, type ParentMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample, samplePage } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import type { DocumentSummary } from './api'
import { PublishDialog } from './dialogs'
import type { PublishDependency } from './publishing/dependencies'
import { detail, seedFullMode } from './test-helpers'

/* B24b: one Publish for everything the page needs; the store's header and footer drawn around the page. */

const PUBLISH = ['storefront.view', 'storefront.manage', 'storefront.publish']
const EDIT_ONLY = ['storefront.view', 'storefront.manage']

const dep = (id: string, kind: PublishDependency['kind'], over: Partial<PublishDependency> = {}): PublishDependency => ({ id, kind, title: kind === 'global' ? 'Eid strip' : null, firstTime: false, blocked: null, ...over })
const ITEMS = [dep('theme', 'theme'), dep('hdr', 'header'), dep('g-1', 'global', { firstTime: true }), dep('ftr', 'footer', { blocked: 'review' })]
const LATER = { timeZone: 'Asia/Dhaka', current: null, onSchedule: vi.fn() }

describe('publish dialog: also publish (B24b)', () => {
  it('lists the changes ticked by default; unticked and blocked ones are not published', async () => {
    const user = userEvent.setup()
    const onPublish = vi.fn()
    render(<PublishDialog open onOpenChange={() => {}} pending={false} error={null} onPublish={onPublish} later={LATER} also={{ items: ITEMS, status: {} }} />)
    const also = screen.getByTestId('publish-also')
    expect(within(also).getByText('These go live first, then this page.')).toBeInTheDocument()
    const theme = within(also).getByRole('checkbox', { name: 'Colours & fonts (changed)' })
    const header = within(also).getByRole('checkbox', { name: 'Header (changed)' })
    const global = within(also).getByRole('checkbox', { name: 'Global section “Eid strip” (not live yet)' })
    const footer = within(also).getByRole('checkbox', { name: 'Footer (changed)' })
    expect(theme).toBeChecked()
    expect(header).toBeChecked()
    expect(global).toBeChecked()
    // B11 approval: what waits for approval cannot go live from here.
    expect(footer).not.toBeChecked()
    expect(footer).toBeDisabled()
    expect(within(also).getByText('Waiting for approval — it goes live when it is approved.')).toBeInTheDocument()

    await user.click(header)
    await user.click(screen.getByRole('button', { name: 'Publish' }))
    expect(onPublish).toHaveBeenCalledWith(null, {}, ['theme', 'g-1'])
  })

  it('publish later: nothing ticked by default, and ticked items go live now', async () => {
    const user = userEvent.setup()
    const onSchedule = vi.fn()
    render(<PublishDialog open onOpenChange={() => {}} pending={false} error={null} onPublish={() => {}} later={{ ...LATER, onSchedule }} also={{ items: ITEMS, status: {} }} />)
    await user.click(screen.getByRole('radio', { name: /Publish later/ }))
    const also = screen.getByTestId('publish-also')
    expect(within(also).getByText(/Ticked items go live now, not at the time you choose/)).toBeInTheDocument()
    expect(within(also).getByRole('checkbox', { name: 'Colours & fonts (changed)' })).not.toBeChecked()
    await user.click(within(also).getByRole('checkbox', { name: 'Header (changed)' }))
    await user.click(screen.getByRole('button', { name: 'Schedule' }))
    expect(onSchedule).toHaveBeenCalledWith(expect.stringMatching(/T09:00:00\+06:00$/), null, ['hdr'])
  })

  it('after a failed run shows what went live; those are not sent again', async () => {
    const user = userEvent.setup()
    const onPublish = vi.fn()
    render(<PublishDialog open onOpenChange={() => {}} pending={false} error="One of the ticked items could not be published" onPublish={onPublish} also={{ items: ITEMS.slice(0, 2), status: { theme: 'done', hdr: 'failed' } }} />)
    const also = screen.getByTestId('publish-also')
    expect(within(also).getByRole('checkbox', { name: /Colours & fonts/ })).toBeDisabled()
    expect(within(also).getByText('Published')).toBeInTheDocument()
    expect(within(also).getByText('Not published')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Publish' }))
    expect(onPublish).toHaveBeenCalledWith(null, {}, ['hdr'])
  })

  it('shows nothing extra without dependencies', () => {
    render(<PublishDialog open onOpenChange={() => {}} pending={false} error={null} onPublish={() => {}} also={{ items: [], status: {} }} />)
    expect(screen.queryByTestId('publish-also')).toBeNull()
  })
})

/* ---------------------------------------------------------------- editor ---------------------- */

const THEME_SETTINGS = {
  colors: bootstrapFixture().theme.colors,
  typography: { heading_font: 'baloo', body_font: 'poppins' },
  shape: { button_style: 'pill', card_radius: 12 },
  layout: { container_width: 1170, sticky_header: true, listing_columns: { desktop: 4, tablet: 3, mobile: 2 }, product: { gallery: 'left', thumbnails: 'bottom', sticky_summary: false, details: 'tabs' } },
  logo_media_id: null,
  favicon_media_id: null,
  announcement: { enabled: false, text: null, link: null, background: '#000000', foreground: '#ffffff', starts_at: null, ends_at: null },
  footer: { about: null, copyright: null, contact: { email: null, phone: null, address: null }, social: {}, payment_logo_media_ids: [] },
}
const themeDraft = (changed: boolean) => ({ settings: THEME_SETTINGS, draft_revision: 2, has_unpublished_changes: changed, published: { number: 3, published_at: null }, custom_css: null, has_custom_css: false })
const live = { version_id: 'v-1', number: 1, published_at: '2026-12-01T08:00:00Z' }
const summary = (over: Partial<DocumentSummary>): DocumentSummary => ({ id: 'x', kind: 'page', key: 'x', title: 'X', schema_version: 1, draft_revision: 1, has_unpublished_changes: true, draft_updated_at: null, published: live, ...over })
const LIST = [summary({ id: 'doc-1', key: 'home', title: 'Home' }), summary({ id: 'hdr-1', kind: 'header', key: 'header', title: 'Header' }), summary({ id: 'ftr-1', kind: 'footer', key: 'footer', title: 'Footer', has_unpublished_changes: false })]

function mockEditor(permissions: string[], extra: Parameters<typeof mockApi>[0] = {}, kind: { kind: 'page' | 'header'; key: string } = { kind: 'page', key: 'home' }) {
  const bootstrap = bootstrapFixture()
  return mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions })),
    'GET /storefront/builder/documents/doc-1': ok({ ...detail(cloneSample(), 3), ...kind }),
    'GET /storefront/builder/documents': ok(LIST),
    'GET /storefront/builder/globals': ok([]),
    'GET /storefront/builder/templates': ok([]),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({
      bootstrap: { ...bootstrap, builder: { home: false, header: samplePage({ key: 'header', source: 'draft' }), footer: samplePage({ key: 'footer', source: 'draft' }) } },
      store_url: 'https://shop.test',
      locales: ['en'],
    }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'POST /storefront/builder/documents/doc-1/check': ok({ issues: [] }),
    'GET /storefront/builder/documents/doc-1/comments': ok([]),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    'GET /storefront/theme/presets': ok([]),
    'GET /storefront/theme/draft': ok(themeDraft(true)),
    ...extra,
  })
}

/** The POSTs that publish, in the order they were sent. */
const publishes = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
    .map(([input]) => new URL(String(input), 'http://localhost').pathname.replace(/^\/api\/v1/, ''))
    .filter((path) => path.endsWith('/publish'))

const toolbar = () => screen.findByRole('banner', { name: 'Editor toolbar' })

async function openPublish() {
  const user = userEvent.setup()
  renderRoutes(routes, '/storefront/builder/doc-1')
  await user.click(within(await toolbar()).getByRole('button', { name: 'Publish' }))
  const dialog = await screen.findByRole('dialog', { name: 'Publish this page?' })
  return { user, dialog }
}

describe('editor: publish everything this page needs (B24b)', () => {
  beforeEach(() => seedFullMode())

  it('publishes the ticked colours & fonts and header first, then the page', async () => {
    const fetchMock = mockEditor(PUBLISH, {
      'POST /storefront/theme/publish': ok({ ...themeDraft(false), published: { number: 4, published_at: null } }),
      'POST /storefront/builder/documents/hdr-1/publish': ok({ ...LIST[1], has_unpublished_changes: false }),
      'POST /storefront/builder/documents/doc-1/publish': ok({ ...detail(cloneSample(), 4), published: { version_id: 'v-9', number: 9, published_at: '2026-12-06T08:00:00Z' } }),
    })
    const { user, dialog } = await openPublish()
    const also = await within(dialog).findByTestId('publish-also')
    expect(await within(also).findByRole('checkbox', { name: 'Header (changed)' })).toBeChecked()
    expect(within(also).getByRole('checkbox', { name: 'Colours & fonts (changed)' })).toBeChecked()
    // The footer has no unpublished changes.
    expect(within(also).queryByRole('checkbox', { name: /Footer/ })).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(publishes(fetchMock)).toEqual(['/storefront/theme/publish', '/storefront/builder/documents/hdr-1/publish', '/storefront/builder/documents/doc-1/publish']))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Publish this page?' })).toBeNull())
  })

  it('stops when one fails: the page is not published and the dialog says which', async () => {
    const fetchMock = mockEditor(PUBLISH, {
      'POST /storefront/theme/publish': ok({ ...themeDraft(false), published: { number: 4, published_at: null } }),
      'POST /storefront/builder/documents/hdr-1/publish': fail(423, 'DOCUMENT_LOCKED', 'Someone else is editing the header.'),
      'POST /storefront/builder/documents/doc-1/publish': ok(detail(cloneSample(), 4)),
    })
    const { user, dialog } = await openPublish()
    await within(dialog).findByRole('checkbox', { name: 'Header (changed)' })
    await user.click(within(dialog).getByRole('button', { name: 'Publish' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/One of the ticked items could not be published .*Nothing after it was published, including this page\./)
    const also = within(dialog).getByTestId('publish-also')
    expect(within(also).getByText('Published')).toBeInTheDocument()
    expect(within(also).getByText('Not published')).toBeInTheDocument()
    expect(publishes(fetchMock)).toEqual(['/storefront/theme/publish', '/storefront/builder/documents/hdr-1/publish'])
  })

  it('unticked items stay as they are', async () => {
    const fetchMock = mockEditor(PUBLISH, {
      'POST /storefront/builder/documents/doc-1/publish': ok({ ...detail(cloneSample(), 4), published: { version_id: 'v-9', number: 9, published_at: '2026-12-06T08:00:00Z' } }),
    })
    const { user, dialog } = await openPublish()
    await user.click(await within(dialog).findByRole('checkbox', { name: 'Header (changed)' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Colours & fonts (changed)' }))
    await user.click(within(dialog).getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(publishes(fetchMock)).toEqual(['/storefront/builder/documents/doc-1/publish']))
  })

  it('people who may not publish send the page for approval only — nothing else goes live', async () => {
    const user = userEvent.setup()
    const fetchMock = mockEditor(EDIT_ONLY, { 'POST /storefront/builder/documents/doc-1/reviews': ok({ id: 'rev-1', status: 'pending', note: null, comment: null, submitted_by: null, submitted_at: null }) })
    renderRoutes(routes, '/storefront/builder/doc-1')
    await user.click(within(await toolbar()).getByRole('button', { name: 'Submit for review' }))
    const dialog = await screen.findByRole('dialog', { name: 'Submit this page for review?' })
    expect(within(dialog).queryByTestId('publish-also')).toBeNull()
    expect(publishes(fetchMock)).toEqual([])
  })
})

describe('editor: header and footer around the page (B24b)', () => {
  beforeEach(() => seedFullMode())

  async function openCanvas() {
    renderRoutes(routes, '/storefront/builder/doc-1')
    const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
    const posted: ParentMessage[] = []
    vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation((data: unknown) => void posted.push(data as ParentMessage))
    const fromCanvas = (data: CanvasMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
    fromCanvas({ type: 'ready' })
    return { posted, fromCanvas }
  }

  it('sends the store header and footer drafts; "Edit header" opens the header document', async () => {
    const fetchMock = mockEditor(PUBLISH, { 'GET /storefront/builder/documents/hdr-1': ok({ ...detail(cloneSample(), 2), id: 'hdr-1', kind: 'header', key: 'header', title: 'Header' }) })
    const { posted, fromCanvas } = await openCanvas()
    await waitFor(() => expect(posted.some((m) => m.type === 'chrome')).toBe(true))
    const chrome = posted.find((m) => m.type === 'chrome') as Extract<ParentMessage, { type: 'chrome' }>
    expect(chrome.header?.document?.key).toBe('header')
    expect(chrome.footer?.document?.key).toBe('footer')

    fromCanvas({ type: 'open-part', part: 'header' })
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/storefront/builder/documents/hdr-1'))).toBe(true))
  })

  it('a header document draws no header around itself', async () => {
    mockEditor(PUBLISH, {}, { kind: 'header', key: 'header' })
    const { posted } = await openCanvas()
    await waitFor(() => expect(posted.some((m) => m.type === 'render')).toBe(true))
    expect(posted.some((m) => m.type === 'chrome')).toBe(false)
  })
})
