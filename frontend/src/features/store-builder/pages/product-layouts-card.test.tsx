import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import type { DocumentSummary } from '../api'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'

afterEach(() => resetAdminLocale())

/*
 * B22b: the product page design on the Page builder start screen — the design for all products
 * (start from the current layout, open, delete) and its versions for a category or a product
 * (the P1b pickers), and a design that exists already opening instead of failing.
 */

const publisher = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish', 'products.view'] })
const viewer = () => makeCurrentUser({ permissions: ['storefront.view'] })

const SHOES = '0a000000-0000-4000-8000-000000000002'
const TOYS = '0a000000-0000-4000-8000-000000000004'
const SNEAKER = '0b000000-0000-4000-8000-000000000001'
const BLUE = '0b000000-0000-4000-8000-000000000002'

const layoutDoc = (over: Partial<DocumentSummary>): DocumentSummary => ({
  id: 'l-x', kind: 'product_layout', key: 'product_layout', title: 'Product page', schema_version: 1, draft_revision: 2, has_unpublished_changes: false,
  draft_updated_at: '2026-11-28T08:00:00+00:00', published: null, path: null, preview_url: null, target: null, ...over,
})
const all = layoutDoc({ id: 'l-all', published: { version_id: 'v-1', number: 1, published_at: '2026-11-28T08:00:00+00:00' }, preview_url: 'https://shop.test/product/red-sneaker?preview=draft' })
const shoes = layoutDoc({ id: 'l-shoes', key: `product_layout@category:${SHOES}`, title: 'Product page · Shoes', target: { type: 'category', id: SHOES, name: 'Shoes' } })
const sneaker = layoutDoc({ id: 'l-sneaker', key: `product_layout@product:${SNEAKER}`, title: 'Product page · Red sneaker', target: { type: 'product', id: SNEAKER, name: 'Red sneaker' } })

const categories = [
  { id: SHOES, name: 'Shoes', url: '/category/shoes', parent_id: null, depth: 0 },
  { id: TOYS, name: 'Toys', url: '/category/toys', parent_id: null, depth: 0 },
]
const products = [
  { id: SNEAKER, name: 'Red sneaker', variants: [{ sku: 'RS-1' }], images: [], is_active: true },
  { id: BLUE, name: 'Blue sneaker', variants: [{ sku: 'BS-1' }], images: [], is_active: true },
]

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError }) }
})

beforeEach(() => {
  window.localStorage.clear()
  toastError.mockReset()
})

type Handler = Parameters<typeof mockApi>[0][string]

function mock(user: ReturnType<typeof makeCurrentUser>, documents: DocumentSummary[] | (() => DocumentSummary[]), extra: Record<string, Handler> = {}) {
  const starts: unknown[] = []
  mockApi({
    'GET /auth/me': ok(user),
    'GET /storefront/builder/documents': () => ok(typeof documents === 'function' ? documents() : documents),
    'GET /storefront/theme/draft': ok({ settings: { colors: {}, typography: {}, shape: {}, layout: { container_width: 1170, sticky_header: true }, footer: {}, announcement: {} }, draft_revision: 1, has_unpublished_changes: false, published: null }),
    'GET /storefront/link-targets': ok({ pages: [], categories, brands: [], blog_categories: [], blog_posts: [] }),
    'GET /products': ok(products, { pagination: { current_page: 1, per_page: 24, total: 2, last_page: 1 } }),
    'POST /storefront/builder/product-layouts/start': (init) => {
      const body = JSON.parse(String(init.body ?? '{}')) as unknown
      starts.push(body)
      return { status: 201, ...ok({ ...layoutDoc({ id: 'l-new' }), content: { schema_version: 1, sections: [] }, preview_product: null }) }
    },
    'GET /storefront/builder/documents/l-new': ok({ ...layoutDoc({ id: 'l-new' }), content: { schema_version: 1, sections: [] } }),
    'GET /storefront/builder/documents/l-shoes': ok({ ...shoes, content: { schema_version: 1, sections: [] } }),
    'GET /storefront/builder/elements': ok({ types: [], limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: {}, store_url: null, locales: ['en'] }),
    ...extra,
  })
  return { starts }
}

const card = () => screen.findByTestId('product-layouts')

describe('page builder: the product page design (B22b)', () => {
  it('without a design: says shoppers see the standard page and starts one from the current layout', async () => {
    const user = userEvent.setup()
    const calls = mock(publisher(), [])
    const { router } = renderRoutes(routes, '/storefront/pages')
    const box = await card()
    expect(within(box).getByText('Product page design')).toBeInTheDocument()
    const row = within(box).getByTestId('page-row-product_layout')
    expect(row).toHaveTextContent('No design yet: shoppers see the standard product page.')
    await user.click(within(row).getByRole('button', { name: 'Product page for all products: start from the current layout' }))
    await waitFor(() => expect(calls.starts).toEqual([{}]))
    await waitFor(() => expect(router.state.location.pathname).toBe('/storefront/builder/l-new'))
  })

  it('lists the design for all products and its versions (categories, then products) with edit, view and delete', async () => {
    mock(publisher(), [sneaker, all, shoes])
    renderRoutes(routes, '/storefront/pages')
    const box = await card()
    const rows = within(within(box).getByRole('list', { name: 'Product page designs' })).getAllByRole('listitem')
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(['page-row-product_layout', `page-row-product_layout@category:${SHOES}`, `page-row-product_layout@product:${SNEAKER}`])
    expect(within(rows[0]!).getByText(/Published v1/)).toBeInTheDocument()
    expect(within(rows[0]!).getByRole('link', { name: 'Edit Product page' })).toHaveAttribute('href', '/storefront/builder/l-all')
    expect(within(rows[0]!).getByRole('link', { name: /View Product page/ })).toHaveAttribute('href', 'https://shop.test/product/red-sneaker')
    expect(within(rows[0]!).getByRole('button', { name: 'Delete the product page design for all products' })).toBeInTheDocument()
    expect(within(rows[1]!).getByText('Category: Shoes')).toBeInTheDocument()
    expect(within(rows[1]!).getByRole('link', { name: 'Edit Product page for Shoes' })).toHaveAttribute('href', '/storefront/builder/l-shoes')
    expect(within(rows[2]!).getByText('Product: Red sneaker')).toBeInTheDocument()
    expect(within(box).queryByRole('button', { name: /start from the current layout/ })).toBeNull()
    expect(box).toHaveTextContent('the most specific one shows')
  })

  it('adds a version for a category or a product from the pickers (taken ones can’t be picked)', async () => {
    const user = userEvent.setup()
    const calls = mock(publisher(), [all, shoes, sneaker])
    const { router } = renderRoutes(routes, '/storefront/pages')
    const box = await card()
    await user.click(within(box).getByRole('button', { name: 'Product page: add a version for a category' }))
    expect(await screen.findByRole('option', { name: /Shoes/ })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('option', { name: 'Toys' }))
    await waitFor(() => expect(calls.starts).toEqual([{ target: { type: 'category', id: TOYS } }]))
    await waitFor(() => expect(router.state.location.pathname).toBe('/storefront/builder/l-new'))
  })

  it('a product version from the product search', async () => {
    const user = userEvent.setup()
    const calls = mock(publisher(), [sneaker])
    renderRoutes(routes, '/storefront/pages')
    const box = await card()
    await user.click(within(box).getByRole('button', { name: 'Product page: add a version for a product' }))
    expect(await screen.findByRole('option', { name: /Red sneaker/ })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('option', { name: /Blue sneaker/ }))
    await waitFor(() => expect(calls.starts).toEqual([{ target: { type: 'product', id: BLUE } }]))
  })

  it('a design that exists already (409) opens its draft; other refusals are explained', async () => {
    const user = userEvent.setup()
    let listed: DocumentSummary[] = []
    mock(publisher(), () => listed, { 'POST /storefront/builder/product-layouts/start': () => fail(409, 'DOCUMENT_EXISTS', 'Exists') })
    const { router } = renderRoutes(routes, '/storefront/pages')
    const box = await card()
    listed = [shoes]
    await user.click(within(box).getByRole('button', { name: 'Product page: add a version for a category' }))
    await user.click(await screen.findByRole('option', { name: 'Shoes' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/storefront/builder/l-shoes'))
  })

  it('the server’s limit refusal says so', async () => {
    const user = userEvent.setup()
    mock(publisher(), [], { 'POST /storefront/builder/product-layouts/start': () => fail(422, 'ZONE_VERSION_LIMIT', 'Refused', { limit: 100 }) })
    renderRoutes(routes, '/storefront/pages')
    const box = await card()
    await user.click(within(box).getByRole('button', { name: 'Product page: add a version for a category' }))
    await user.click(await screen.findByRole('option', { name: 'Toys' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('You have 100 versions, the most allowed. Delete one to add another.'))
  })

  it('people who can only view see the designs without start, add or delete', async () => {
    mock(viewer(), [all, shoes])
    renderRoutes(routes, '/storefront/pages')
    const box = await card()
    expect(within(box).getByText('Category: Shoes')).toBeInTheDocument()
    expect(within(box).queryByRole('button', { name: /add a version|start from|Delete/ })).toBeNull()
    expect(within(box).queryByRole('link', { name: /^Edit/ })).toBeNull()
  })

  it('speaks Bangla with the rest of the screen', async () => {
    await setAdminLocale('bn')
    mock(publisher(), [])
    renderRoutes(routes, '/storefront/pages')
    const box = await card()
    expect(within(box).getByText('পণ্যের পেজের ডিজাইন')).toBeInTheDocument()
    expect(within(box).getByRole('button', { name: 'সব পণ্যের পেজ: বর্তমান লেআউট থেকে শুরু করুন' })).toBeInTheDocument()
  })
})
