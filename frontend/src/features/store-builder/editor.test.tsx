import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { detail } from './test-helpers'
import { easeKey, TIP_IDS, writeEase } from './easy/ease-store'
import { preloadInspectorForms } from './inspector/lazy-forms'

// B23a: the element forms load on demand; fetch them first so they render straight away.
beforeAll(() => preloadInspectorForms())

function mockEditor(permissions = ['storefront.view', 'storefront.manage', 'storefront.publish']) {
  const puts: { revision: number }[] = []
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'PUT /storefront/builder/documents/doc-1/draft': (init) => {
      const body = JSON.parse(String(init.body)) as { revision: number; content: unknown }
      puts.push(body)
      return ok({ ...detail(cloneSample(), body.revision + 1) })
    },
  })
  return puts
}

describe('store builder editor', () => {
  it('adds an element with a click, deletes it after confirming, and undoes the delete', async () => {
    const user = userEvent.setup()
    mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')

    expect(await screen.findByTitle(/Page canvas/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Layers' }))
    const tree = screen.getByRole('tree', { name: 'Page layers' })
    await user.click(within(tree).getByRole('button', { name: /^Heading.*Made fresh/ }))
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Add Divider' }))

    await user.click(screen.getByRole('button', { name: 'Layers' }))
    const rows = within(screen.getByRole('tree')).getAllByRole('treeitem').map((row) => row.getAttribute('aria-label'))
    const at = rows.indexOf('Heading: Made fresh every morning')
    expect(rows[at + 1]).toBe('Divider')
    expect(within(screen.getByRole('tree')).getByRole('treeitem', { name: 'Divider', selected: true })).toBeInTheDocument()
    const dividers = () => within(screen.getByRole('tree')).queryAllByRole('treeitem', { name: 'Divider' }).length
    expect(dividers()).toBe(2)

    // Delete (keyboard) asks first; undo brings it back.
    await user.keyboard('{Delete}')
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete this divider?' })
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(dividers()).toBe(1))
    const undo = within(screen.getByRole('banner', { name: 'Editor toolbar' })).getByRole('button', { name: 'Undo' })
    await user.click(undo)
    await waitFor(() => expect(dividers()).toBe(2))
  })

  it('publish needs the publish permission (B11: editors submit for review instead); preview is offered with a store address', async () => {
    mockEditor(['storefront.view', 'storefront.manage'])
    renderRoutes(routes, '/storefront/builder/doc-1')
    const toolbar = await screen.findByRole('banner', { name: 'Editor toolbar' })
    expect(within(toolbar).queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
    expect(within(toolbar).getByRole('button', { name: 'Submit for review' })).toBeEnabled()
    expect(within(toolbar).getByRole('button', { name: 'Preview draft' })).toBeEnabled()
    expect(within(toolbar).getByRole('textbox', { name: 'Page title' })).toHaveValue('Home')
  })

  it('renames the page inline', async () => {
    const user = userEvent.setup()
    mockEditor()
    let patched: unknown
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>
    const original = fetchMock.getMockImplementation() as (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      if (init.method === 'PATCH') {
        patched = JSON.parse(String(init.body))
        return new Response(JSON.stringify({ success: true, data: { ...detail(), title: 'Front page' }, meta: { request_id: 't' } }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return original(input, init)
    })
    renderRoutes(routes, '/storefront/builder/doc-1')
    const title = await screen.findByRole('textbox', { name: 'Page title' })
    await user.clear(title)
    await user.type(title, 'Front page{Enter}')
    await waitFor(() => expect(patched).toEqual({ title: 'Front page' }))
    expect(title).toHaveValue('Front page')
  })
})

/* ------------------------------------------------------------------------------------------------
 * B4: per-kind editor
 * ---------------------------------------------------------------------------------------------- */

function mockKind(doc: Partial<ReturnType<typeof detail>>, permissions = ['storefront.view', 'storefront.manage', 'storefront.publish'], extra: Parameters<typeof mockApi>[0] = {}) {
  mockApi({
    ...extra,
    'GET /auth/me': ok(makeCurrentUser({ permissions })),
    'GET /storefront/builder/documents/doc-1': ok({ ...detail({ schema_version: 1, sections: [] }, 1), ...doc }),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
  })
}

const addable = () => screen.queryAllByRole('button', { name: /^Add / }).map((b) => b.getAttribute('data-testid'))

describe('store builder editor: document kinds (B4)', () => {
  it('a header shows where it sits and offers only header elements', async () => {
    mockKind({ kind: 'header', key: 'header', title: 'Header', path: null, preview_url: null })
    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('document-placement')).toHaveTextContent('Shown at the top of every page. Phones show its phone layout — see the Phone preview.')
    const types = addable()
    expect(types).toEqual(expect.arrayContaining(['add-logo', 'add-menu', 'add-cart_icon', 'add-account_link', 'add-search_box', 'add-announcement', 'add-heading']))
    expect(types).not.toContain('add-hero_slider')
    expect(types).not.toContain('add-copyright')
    expect(types).not.toContain('add-faq_list')
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toHaveTextContent('Header')
    // R11: no store address — Preview stays a focusable, named button that says why (no unnamed wrapper tab stop).
    const preview = screen.getByRole('button', { name: 'Preview draft' })
    expect(preview).toHaveAttribute('aria-disabled', 'true')
    expect(preview).not.toBeDisabled()
    expect(preview).toHaveAccessibleDescription('Preview needs a store address — add a domain under Settings & domains')
    expect(preview.parentElement?.getAttribute('tabindex')).toBeNull()
  })

  it('a footer offers copyright and payment icons; a zone explains where it shows', async () => {
    mockKind({ kind: 'footer', key: 'footer', title: 'Footer', path: null, preview_url: null })
    const first = renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('document-placement')).toHaveTextContent('Shown at the bottom of every page')
    expect(addable()).toEqual(expect.arrayContaining(['add-copyright', 'add-payment_icons', 'add-newsletter_form', 'add-menu']))
    expect(addable()).not.toContain('add-cart_icon')
    first.unmount()

    mockKind({ kind: 'zone', key: 'zone:listing.top', title: 'Listing top', path: null, preview_url: null })
    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('document-placement')).toHaveTextContent('Above the product grid on shop, category, brand and search pages.')
    expect(addable()).toEqual(expect.arrayContaining(['add-cta', 'add-video', 'add-product_grid']))
    expect(addable()).not.toContain('add-logo')
    expect(addable()).not.toContain('add-contact_form')
  })

  it('a CMS page offers the FAQ list and contact form; home pages do not', async () => {
    mockKind({ key: 'cms:0b6f2e3c-1a2b-4c3d-8e9f-0123456789ab', title: 'FAQ', path: '/pages/faq' })
    const first = renderRoutes(routes, '/storefront/builder/doc-1')
    await screen.findByTestId('store-builder-editor')
    await waitFor(() => expect(addable()).toEqual(expect.arrayContaining(['add-faq_list', 'add-contact_form', 'add-video'])))
    expect(screen.queryByTestId('document-placement')).toBeNull()
    first.unmount()

    mockKind({})
    renderRoutes(routes, '/storefront/builder/doc-1')
    await screen.findByTestId('store-builder-editor')
    await waitFor(() => expect(addable()).toContain('add-video'))
    expect(addable()).not.toContain('add-faq_list')
  })

  // B24c: Easy mode keeps custom HTML behind "Show all elements"; these look at the full catalogue.
  const fullMode = () => writeEase('u-1', { easy: false, tourSeen: true, tips: [...TIP_IDS] })
  afterEach(() => window.localStorage.removeItem(easeKey('u-1')))

  it('custom HTML is greyed out without its permission', async () => {
    const user = userEvent.setup()
    fullMode()
    mockKind({})
    renderRoutes(routes, '/storefront/builder/doc-1')
    const item = await screen.findByTestId('add-custom_html')
    expect(item).toHaveAttribute('aria-disabled', 'true')
    await user.hover(item)
    expect((await screen.findAllByText(/Only people allowed to use custom HTML can add or copy it/)).length).toBeGreaterThan(0)
    // A click adds nothing.
    await user.click(item)
    expect(within(screen.getByRole('banner', { name: 'Editor toolbar' })).getByRole('button', { name: 'Undo' })).toBeDisabled()
  })

  it('custom HTML can be added with the permission', async () => {
    fullMode()
    mockKind({}, ['storefront.view', 'storefront.manage', 'storefront.custom_html'])
    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('add-custom_html')).not.toHaveAttribute('aria-disabled')
  })
})

describe('store builder editor: product zone versions (P1b)', () => {
  const SHOES = '0a000000-0000-4000-8000-000000000002'
  const sneaker = { id: 'p-1', slug: 'red-sneaker', name: 'Red sneaker', price: '1250.00', image_url: '/media/red.jpg' }

  it('a version for a category says where it shows and which product the canvas uses', async () => {
    const user = userEvent.setup()
    mockKind({
      kind: 'zone', key: `zone:product.below_price@category:${SHOES}`, title: 'Under the price · Shoes', path: null,
      preview_url: 'https://shop.test/product/red-sneaker?preview=draft', zone: 'product.below_price', target: { type: 'category', id: SHOES, name: 'Shoes' }, preview_product: sneaker,
      published: { version_id: 'v-1', number: 1, published_at: '2026-11-13T08:00:00+00:00' },
    }, undefined, {
      'GET /storefront/builder/documents/doc-1/versions': ok([{ id: 'v-1', number: 1, note: null, published_at: '2026-11-13T08:00:00+00:00', created_by: null, created_at: '2026-11-13T08:00:00+00:00' }]),
    })
    renderRoutes(routes, '/storefront/builder/doc-1')
    const placement = await screen.findByTestId('document-placement')
    expect(placement).toHaveTextContent('Under the price on product pages in “Shoes” and its subcategories. A product’s own version wins over this one.')
    expect(screen.getByTestId('preview-product-note')).toHaveTextContent('The canvas shows it on “Red sneaker”.')
    // Zone elements only, and the inspector says where it shows.
    expect(addable()).toEqual(expect.arrayContaining(['add-heading', 'add-cta']))
    expect(addable()).not.toContain('add-logo')
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toHaveTextContent('“Shoes” and its subcategories')
    // Version history's View opens the live version on the matching product.
    await user.click(within(screen.getByRole('banner', { name: 'Editor toolbar' })).getByRole('button', { name: 'More page actions' }))
    await user.click(await screen.findByRole('menuitem', { name: /Version history/ }))
    expect(await screen.findByRole('link', { name: 'View version 1 on your store (opens in a new tab)' })).toHaveAttribute('href', 'https://shop.test/product/red-sneaker')
  })

  it('without a matching live product the canvas keeps its grey sample', async () => {
    mockKind({ kind: 'zone', key: 'zone:product.bottom', title: 'Product page bottom', path: null, preview_url: null, zone: 'product.bottom', target: null, preview_product: null })
    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('document-placement')).toHaveTextContent('At the very bottom of every product page, after related products.')
    expect(screen.getByTestId('preview-product-note')).toHaveTextContent('No live product matches yet')
  })
})

describe('store builder editor: popups (B8b)', () => {
  const popupDoc = { kind: 'popup' as const, key: 'popup:0b6f2e3c-1a2b-4c3d-8e9f-0123456789ab', title: 'Newsletter', path: null, preview_url: 'https://shop.test/?preview=draft&popup=doc-1', active: false }

  it('offers popup elements only, shows the Popup settings and previews on the store', async () => {
    const user = userEvent.setup()
    mockKind(popupDoc)
    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('document-placement')).toHaveTextContent('once it is published and switched on')
    const types = addable()
    expect(types).toEqual(expect.arrayContaining(['add-heading', 'add-button', 'add-form', 'add-newsletter_form', 'add-discount', 'add-countdown']))
    expect(types).not.toContain('add-product_grid')
    expect(types).not.toContain('add-hero_slider')
    expect(types).not.toContain('add-chart')
    expect(types).not.toContain('add-logo')
    expect(screen.getByTestId('popup-settings')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Preview on store' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Popup settings' }))
    expect(screen.getByRole('heading', { name: 'Popup settings' })).toBeInTheDocument()
  })

  it('changing the trigger is one undoable edit that autosaves `popup`', async () => {
    const user = userEvent.setup()
    const puts: { content: { popup?: { trigger: { kind: string } } } }[] = []
    mockKind(popupDoc, undefined, {
      'PUT /storefront/builder/documents/doc-1/draft': (init) => {
        const body = JSON.parse(String(init.body)) as { revision: number; content: { popup?: { trigger: { kind: string } } } }
        puts.push(body)
        return ok({ ...detail({ schema_version: 1, sections: [] }, body.revision + 1), ...popupDoc, content: body.content })
      },
    })
    renderRoutes(routes, '/storefront/builder/doc-1')
    await user.click(await screen.findByRole('combobox', { name: 'Show it when' }))
    await user.click(await screen.findByRole('option', { name: 'When the shopper is about to leave' }))
    await waitFor(() => expect(puts.at(-1)?.content.popup?.trigger.kind).toBe('on_exit'), { timeout: 5000 })
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('combobox', { name: 'Show it when' })).toHaveTextContent('When a page opens')
  })
})
