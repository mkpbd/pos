import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { envelope, type CanvasMessage } from '@/storefront/builder/canvas/protocol'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent } from '@/storefront/builder/types'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { detail, seedFullMode } from './test-helpers'

/*
 * B22b: the editor of a product page layout — what it says and offers (the Product group only
 * here), the "Preview with" product (sent to the canvas, used by View), the quick-buy bar page
 * setting, and the server's "one Buy block" refusal shown on the second one.
 */

const SHOES = '0a000000-0000-4000-8000-000000000002'
const BLUE = '0b000000-0000-4000-8000-000000000002'
const red = { id: 'p-1', slug: 'red-sneaker', name: 'Red sneaker', price: '1250.00', image_url: '/media/red.jpg' }

const el = (id: string, type: string, props: Record<string, unknown> = {}) => ({ id, type, props, style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} })
const layout = (...elements: ReturnType<typeof el>[]): BuilderContent =>
  ({
    schema_version: 1,
    sections: [{ id: 's_1', type: 'section', props: { layout: 'boxed', anchor: null }, style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {}, columns: [{ id: 'c_1', type: 'column', width: { base: 100 }, style: {}, elements }] }],
  }) as unknown as BuilderContent

const layoutDoc = { kind: 'product_layout' as const, key: 'product_layout', title: 'Product page', path: null, preview_url: 'https://shop.test/product/red-sneaker?preview=draft', target: null, preview_product: red }

type Put = { revision: number; content: BuilderContent & { quick_buy_bar?: boolean } }

function mock(doc: Record<string, unknown>, content: BuilderContent, extra: Parameters<typeof mockApi>[0] = {}) {
  const puts: Put[] = []
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish', 'products.view'] })),
    'GET /storefront/builder/documents/doc-1': ok({ ...detail(content, 1), ...doc, content }),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'PUT /storefront/builder/documents/doc-1/draft': (init) => {
      const body = JSON.parse(String(init.body)) as Put
      puts.push(body)
      return ok({ ...detail(body.content, body.revision + 1), ...doc, content: body.content })
    },
    ...extra,
  })
  return { puts }
}

const addable = () => screen.queryAllByRole('button', { name: /^Add / }).map((b) => b.getAttribute('data-testid'))

async function canvas() {
  const frame = (await screen.findByTitle(/Page canvas/)) as HTMLIFrameElement
  return (data: CanvasMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: frame.contentWindow })))
}

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError }) }
})

beforeEach(() => {
  window.localStorage.clear()
  toastError.mockReset()
  seedFullMode()
})

describe('store builder editor: product page layouts (B22b)', () => {
  it('says where it shows and offers the Product group with every zone element; a zone has no Product group', async () => {
    mock({ ...layoutDoc, key: `product_layout@category:${SHOES}`, target: { type: 'category', id: SHOES, name: 'Shoes' } }, layout())
    const first = renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('document-placement')).toHaveTextContent('Your design for product pages in “Shoes” and its subcategories.')
    expect(screen.getByRole('heading', { name: 'Product', level: 3 })).toBeInTheDocument()
    expect(addable()).toEqual(expect.arrayContaining(['add-product_gallery', 'add-product_title', 'add-product_price', 'add-product_buy', 'add-product_details', 'add-product_related', 'add-heading', 'add-cta']))
    expect(addable()).not.toContain('add-logo')
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toHaveTextContent('Product page')
    first.unmount()

    mock({ kind: 'zone', key: 'zone:product.after', title: 'Product page', path: null, preview_url: null, zone: 'product.after', target: null, preview_product: null }, layout())
    renderRoutes(routes, '/storefront/builder/doc-1')
    await screen.findByTestId('document-placement')
    await waitFor(() => expect(addable()).toContain('add-heading'))
    expect(addable()).not.toContain('add-product_buy')
    expect(screen.queryByRole('heading', { name: 'Product', level: 3 })).toBeNull()
  })

  it('a Buy block already on the page greys out another', async () => {
    mock(layoutDoc, layout(el('e_buy', 'product_buy')))
    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('add-product_buy')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('add-product_title')).not.toHaveAttribute('aria-disabled')
  })

  it('previews with the server’s product; another one chosen under “Preview with” is used by View', async () => {
    const user = userEvent.setup()
    mock({ ...layoutDoc, published: { version_id: 'v-1', number: 1, published_at: '2026-11-28T08:00:00+00:00' } }, layout(el('e_t', 'product_title'), el('e_buy', 'product_buy')), {
      'GET /products': ok([{ id: BLUE, name: 'Blue sneaker', variants: [{ sku: 'BS-1' }], images: [], is_active: true }], { pagination: { current_page: 1, per_page: 24, total: 1, last_page: 1 } }),
      [`GET /online-catalog/products/${BLUE}`]: ok({ product: {}, listing: { exists: true, slug: 'blue-sneaker', is_published: true }, variants: [], related: { related: [], frequently_bought: [] }, url: '/product/blue-sneaker' }),
      'GET /storefront/builder/documents/doc-1/versions': ok([{ id: 'v-1', number: 1, note: null, published_at: '2026-11-28T08:00:00+00:00', created_by: null, created_at: '2026-11-28T08:00:00+00:00' }]),
    })
    renderRoutes(routes, '/storefront/builder/doc-1')
    const picker = await screen.findByTestId('preview-product-picker')
    expect(picker).toHaveTextContent('Preview with: Red sneaker')
    await user.click(picker)
    await user.click(await screen.findByRole('option', { name: /Blue sneaker/ }))
    await waitFor(() => expect(screen.getByTestId('preview-product-picker')).toHaveTextContent('Preview with: Blue sneaker'))

    await user.click(within(screen.getByRole('banner', { name: 'Editor toolbar' })).getByRole('button', { name: 'More page actions' }))
    await user.click(await screen.findByRole('menuitem', { name: /Version history/ }))
    expect(await screen.findByRole('link', { name: 'View version 1 on your store (opens in a new tab)' })).toHaveAttribute('href', 'https://shop.test/product/blue-sneaker')
  })

  it('a product that isn’t on the online store can’t be the preview product', async () => {
    const user = userEvent.setup()
    mock(layoutDoc, layout(), {
      'GET /products': ok([{ id: BLUE, name: 'Blue sneaker', variants: [], images: [], is_active: true }], { pagination: { current_page: 1, per_page: 24, total: 1, last_page: 1 } }),
      [`GET /online-catalog/products/${BLUE}`]: ok({ product: {}, listing: { exists: false, slug: 'blue-sneaker', is_published: false }, variants: [], related: { related: [], frequently_bought: [] }, url: '/product/blue-sneaker' }),
    })
    renderRoutes(routes, '/storefront/builder/doc-1')
    await user.click(await screen.findByTestId('preview-product-picker'))
    await user.click(await screen.findByRole('option', { name: /Blue sneaker/ }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('“Blue sneaker” isn’t on your online store, so it can’t be shown. Choose another product.'))
    expect(screen.getByTestId('preview-product-picker')).toHaveTextContent('Preview with: Red sneaker')
  })

  it('without a live product, the note says the blocks show as outlines', async () => {
    mock({ ...layoutDoc, preview_product: null }, layout())
    renderRoutes(routes, '/storefront/builder/doc-1')
    expect(await screen.findByTestId('preview-product-note')).toHaveTextContent('No product on your online store yet')
    expect(screen.getByTestId('preview-product-picker')).toHaveTextContent('Preview with a product')
  })

  it('the quick-buy bar switch is a page setting saved as `quick_buy_bar`', async () => {
    const user = userEvent.setup()
    const { puts } = mock(layoutDoc, layout(el('e_buy', 'product_buy')))
    renderRoutes(routes, '/storefront/builder/doc-1')
    const setting = await screen.findByTestId('quick-buy-bar-setting')
    const toggle = within(setting).getByRole('switch', { name: 'Show the quick-buy bar' })
    expect(toggle).toBeChecked()
    await user.click(toggle)
    await waitFor(() => expect(puts.at(-1)?.content.quick_buy_bar).toBe(false), { timeout: 5000 })
    expect(within(screen.getByTestId('quick-buy-bar-setting')).getByRole('switch', { name: 'Show the quick-buy bar' })).not.toBeChecked()
  })

  it('a second Buy block: the server’s refusal shows on it like other schema problems', async () => {
    const user = userEvent.setup()
    mock(layoutDoc, layout(el('e_buy', 'product_buy'), el('e_buy2', 'product_buy')), {
      'PUT /storefront/builder/documents/doc-1/draft': () =>
        fail(422, 'DOCUMENT_INVALID', 'The page has problems.', { errors: [{ node_id: 'e_buy2', path: '', code: 'PRODUCT_BUY_DUPLICATE', message: 'A product page holds one Buy block.' }] }),
    })
    renderRoutes(routes, '/storefront/builder/doc-1')
    const fromCanvas = await canvas()
    await user.click(within(await screen.findByTestId('quick-buy-bar-setting')).getByRole('switch', { name: 'Show the quick-buy bar' }))
    fromCanvas({ type: 'click', id: 'e_buy2' })
    expect(await screen.findByText('A product page holds one Buy block.', undefined, { timeout: 5000 })).toBeInTheDocument()
  })
})
