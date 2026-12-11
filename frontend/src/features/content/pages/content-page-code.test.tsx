import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { CmsPage } from '@/features/content/api'
import type { DocumentSummary } from '@/features/store-builder/api'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/*
 * RP CP1–CP3: a content page written as HTML code, its own CSS, and "Design with page builder"
 * from Content → Pages.
 */

const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }))
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, ...toasts }) }
})

afterEach(() => resetAdminLocale())

const user = (permissions: string[]) => makeCurrentUser({ permissions: ['cms.manage', 'media.manage', ...permissions] })
const coder = () => user(['storefront.custom_html', 'storefront.custom_css'])
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const json = (init: RequestInit) => JSON.parse(String(init.body)) as Record<string, unknown>

const page = (overrides: Partial<CmsPage> = {}): CmsPage => ({
  id: 'p-1', slug: 'about-us', title: 'About us', template: 'default', status: 'published', is_visible: true, published_at: null,
  seo_title: null, seo_description: null, updated_at: null, body_html: '<p>Hello</p>', html_mode: false, has_custom_css: false, ...overrides,
})

const design = (pageId: string, published = true): DocumentSummary =>
  ({
    id: `doc-${pageId}`, kind: 'page', key: `cms:${pageId}`, title: 'About us', schema_version: 1, draft_revision: 1, has_unpublished_changes: false, draft_updated_at: null,
    published: published ? { number: 1, published_at: '2026-12-01T00:00:00+00:00' } : null, path: '/pages/about-us',
  }) as DocumentSummary

describe('content page HTML code and CSS (CP1, CP2)', () => {
  it('switches to HTML code, keeps the page CSS and sends both', async () => {
    const u = userEvent.setup()
    let body: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(coder()),
      'GET /cms/pages/p-1': ok(page({ custom_css: null })),
      'PATCH /cms/pages/p-1': (init) => {
        body = json(init)
        return ok(page({ html_mode: true, body_html: '<section class="hero"><p>Hi</p></section>', custom_css: '.hero{padding:2rem}', has_custom_css: true }))
      },
    })
    renderRoutes(routes, '/content/pages/p-1')

    const modes = await screen.findByRole('group', { name: 'How the page text is written' })
    expect(within(modes).getByRole('button', { name: 'Visual' })).toHaveAttribute('aria-pressed', 'true')
    await u.click(within(modes).getByRole('button', { name: 'HTML code' }))
    const code = screen.getByRole('textbox', { name: 'Page text' })
    expect(code).toHaveClass('font-mono')
    expect(code).toHaveValue('<p>Hello</p>')
    expect(screen.getByText(/Scripts, styles, frames, forms and on… handlers are removed/)).toBeInTheDocument()
    await u.clear(code)
    await u.click(code)
    await u.paste('<section class="hero"><p>Hi</p></section>')

    expect(screen.getByText('Applies to this page only. Not allowed: <, @import, backslashes and pictures from outside the media library; every { needs its }.')).toBeInTheDocument()
    await u.click(screen.getByLabelText('CSS for this page'))
    await u.paste('.hero{padding:2rem}')
    await u.click(screen.getByRole('button', { name: 'Save page' }))

    await waitFor(() => expect(body).toMatchObject({ html_mode: true, body_html: '<section class="hero"><p>Hi</p></section>', custom_css: '.hero{padding:2rem}' }))
  })

  it('asks before going back to the visual editor', async () => {
    const u = userEvent.setup()
    mockApi({ 'GET /auth/me': ok(coder()), 'GET /cms/pages/p-1': ok(page({ html_mode: true, body_html: '<section><p>Hi</p></section>' })) })
    renderRoutes(routes, '/content/pages/p-1')

    await u.click(await screen.findByRole('button', { name: 'Visual' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Switch to the visual editor?' })
    expect(dialog).toHaveTextContent('The visual editor may drop layout it can’t show')
    await u.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'HTML code' })).toHaveAttribute('aria-pressed', 'true')

    await u.click(screen.getByRole('button', { name: 'Visual' }))
    await u.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Switch to visual' }))
    expect(screen.getByRole('button', { name: 'Visual' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeInTheDocument()
  })

  it('without the code permissions: no switch, no CSS box, the code is read only and never sent', async () => {
    const u = userEvent.setup()
    let body: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(user([])),
      'GET /cms/pages/p-1': ok(page({ html_mode: true, body_html: '<section class="a"><p>Hi</p></section>', has_custom_css: true })),
      'PATCH /cms/pages/p-1': (init) => {
        body = json(init)
        return ok(page({ html_mode: true, body_html: '<section class="a"><p>Hi</p></section>' }))
      },
    })
    renderRoutes(routes, '/content/pages/p-1')

    const code = await screen.findByRole('textbox', { name: 'Page text' })
    expect(code).toHaveAttribute('readonly')
    expect(screen.getByText(/Only people allowed to use custom HTML can change its code/)).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'How the page text is written' })).toBeNull()
    expect(screen.queryByText('Page CSS')).toBeNull()

    await u.click(screen.getByRole('button', { name: 'Save page' }))
    await waitFor(() => expect(body).toBeDefined())
    expect(body).not.toHaveProperty('html_mode')
    expect(body).not.toHaveProperty('custom_css')
    expect(body?.body_html).toBe('<section class="a"><p>Hi</p></section>')
  })

  it('shows the server’s CSS problem under the CSS box', async () => {
    const u = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(coder()),
      'GET /cms/pages/p-1': ok(page({ custom_css: '.a{color:red}', has_custom_css: true })),
      'PATCH /cms/pages/p-1': fail(422, 'CUSTOM_CSS_REJECTED', 'The page CSS has a } without a matching {.'),
    })
    renderRoutes(routes, '/content/pages/p-1')

    expect(await screen.findByLabelText('CSS for this page')).toHaveValue('.a{color:red}')
    await u.click(screen.getByRole('button', { name: 'Save page' }))
    expect(await screen.findByText('The page CSS has a } without a matching {.')).toBeInTheDocument()
  })

  it('speaks Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(coder()), 'GET /cms/pages/p-1': ok(page()) })
    renderRoutes(routes, '/content/pages/p-1')

    const modes = await screen.findByRole('group', { name: 'পেজের লেখা কীভাবে লিখবেন' })
    expect(within(modes).getByRole('button', { name: 'HTML কোড' })).toBeInTheDocument()
    expect(screen.getByText('পেজ CSS')).toBeInTheDocument()
    expect(screen.getByText(/শুধু এই পেজে কাজ করে/)).toBeInTheDocument()
  })
})

describe('Design with page builder from Content → Pages (CP3)', () => {
  it('lists the designed pages with Edit design and starts a design for the others', async () => {
    const u = userEvent.setup()
    let started: Record<string, unknown> | undefined
    mockApi({
      'GET /auth/me': ok(user(['storefront.manage'])),
      'GET /cms/pages': paged([page(), page({ id: 'p-2', slug: 'delivery', title: 'Delivery' })]),
      'GET /storefront/builder/documents': ok([design('p-1')]),
      'POST /storefront/builder/documents': (init) => {
        started = json(init)
        return { status: 201, body: { success: true, data: { ...design('p-2', false), id: 'doc-new' }, meta: {} } }
      },
    })
    const { router } = renderRoutes(routes, '/content/pages')

    const table = await screen.findByRole('table')
    const [about, delivery] = within(table).getAllByRole('row').slice(1)
    expect(await within(about!).findByText('Designed with page builder')).toBeInTheDocument()
    expect(within(about!).getByRole('link', { name: /Edit design/ })).toHaveAttribute('href', '/storefront/builder/doc-p-1')
    expect(within(delivery!).queryByText('Designed with page builder')).toBeNull()

    await u.click(within(delivery!).getByRole('button', { name: 'Design Delivery with page builder' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/storefront/builder/doc-new'))
    expect(started).toEqual({ kind: 'page', key: 'cms:p-2', title: 'Delivery', from: 'cms' })
  })

  it('hides it all without storefront.manage and never asks for the designs', async () => {
    const fetchMock = mockApi({ 'GET /auth/me': ok(user([])), 'GET /cms/pages': paged([page()]) })
    renderRoutes(routes, '/content/pages')

    await screen.findByRole('table')
    expect(screen.queryByRole('columnheader', { name: 'Page builder' })).toBeNull()
    expect(screen.queryByRole('button', { name: /with page builder/ })).toBeNull()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/storefront/builder/documents'))).toBe(false)
  })

  it('the editor says what the store shows and links to the design', async () => {
    mockApi({
      'GET /auth/me': ok(user(['storefront.manage'])),
      'GET /cms/pages/p-1': ok(page()),
      'GET /storefront/builder/documents': ok([design('p-1')]),
    })
    renderRoutes(routes, '/content/pages/p-1')

    const card = await screen.findByTestId('page-design')
    expect(await within(card).findByRole('link', { name: /Edit design/ })).toHaveAttribute('href', '/storefront/builder/doc-p-1')
    expect(card).toHaveTextContent('Designed with page builder')
    expect(card).toHaveTextContent('The store shows the published page-builder design instead of the text on this screen.')
  })

  it('an unpublished design leaves the text in the store; a new page offers the button after it is created', async () => {
    mockApi({
      'GET /auth/me': ok(user(['storefront.manage'])),
      'GET /cms/pages/p-1': ok(page()),
      'GET /storefront/builder/documents': ok([design('p-1', false)]),
    })
    const { unmount } = renderRoutes(routes, '/content/pages/p-1')
    expect(await screen.findByText(/The design is not published yet, so the store still shows the text/)).toBeInTheDocument()
    unmount()

    mockApi({ 'GET /auth/me': ok(user(['storefront.manage'])), 'GET /storefront/builder/documents': ok([]) })
    renderRoutes(routes, '/content/pages/new')
    const card = await screen.findByTestId('page-design')
    expect(card).toHaveTextContent('Create the page first, then you can design it with the page builder.')
    expect(within(card).queryByRole('button')).toBeNull()
  })
})
