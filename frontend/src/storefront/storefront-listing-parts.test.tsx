import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { elementPropProblems } from './builder/prop-problems'
import { elementMeta, isAllowedIn, isAllowedInTemplate } from './builder/registry'
import { templateHasH1 } from './builder/templates/enabled'
import { LISTING_PART_TYPES, listingProductsProps, type ListingPartType } from './builder/templates/listing-parts'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import type { Element } from './builder/types'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, listingBody, productCard, resetLocale } from './test-fixtures'
import type { StoreCategory, StorefrontBootstrap } from './types'

/* LP1: a listing page made of its own parts — one listing shared by them all, each drawn as the design chose. */

afterEach(() => resetLocale())

const ALL_OFF = { shop: false, category: false, brand: false, search: false, blog_post: false, order: false, not_found: false, cart: false, checkout: false }
const bootstrap = (templates: Partial<typeof ALL_OFF>): StorefrontBootstrap => ({ ...bootstrapFixture(), builder: { home: false, templates: { ...ALL_OFF, ...templates } } })
const template = (key: string, ...elements: Element[]) => payloadOf(documentOf(elements), { key: `template:${key}`, title: key })
const part = (type: ListingPartType, props: Record<string, unknown> = {}) => elementNode(type, `e_${type}`, props)
const cards = [productCard('mango-juice'), productCard('orange-juice'), productCard('apple-juice')]

const category: StoreCategory = {
  id: '01a1c9d9-0000-7000-8000-0000000000c1',
  slug: 'juices',
  name: 'Juices',
  description_html: '<p>Freshly pressed.</p>',
  image: null,
  banner: null,
  seo: { title: 'Fresh juices', description: null },
  breadcrumbs: [
    { name: 'Home', url: '/' },
    { name: 'Juices', url: null },
  ],
  children: [{ slug: 'citrus', name: 'Citrus', image: null, product_count: 4 }],
}

function requestsTo(fetchMock: ReturnType<typeof mockApi>, pathname: string): URLSearchParams[] {
  return fetchMock.mock.calls
    .map(([input]) => new URL(String(input), 'http://localhost'))
    .filter((url) => url.pathname === `/api/v1${pathname}`)
    .map((url) => url.searchParams)
}

function openCategory(elements: Element[], total = 31) {
  const fetchMock = mockApi({
    'GET /store/bootstrap': ok(bootstrap({ category: true })),
    'GET /store/categories/juices': ok(category),
    'GET /store/builder/templates/category': ok(template('category', ...elements)),
    'GET /store/products': (_init, url) => ({ body: listingBody(cards, { total, perPage: Number(url.searchParams.get('per_page')), page: Number(url.searchParams.get('page') ?? 1) }) }),
  })
  return { fetchMock, ...renderRoutes(storefrontRoutes, '/category/juices') }
}

describe('the parts’ rules', () => {
  it('registers them for the pages that list products only, with defaults that pass', () => {
    for (const type of LISTING_PART_TYPES) {
      expect(elementPropProblems(type, elementMeta(type)!.props), type).toEqual([])
      expect(elementMeta(type)!.translatable, type).toEqual([])
      expect(['shop', 'category', 'brand', 'search'].map((key) => isAllowedInTemplate(type, key as 'shop')), type).toEqual([true, true, true, true])
      expect([isAllowedInTemplate(type, 'cart'), isAllowedInTemplate(type, 'blog_post'), isAllowedIn(type, 'page')], type).toEqual([false, false, false])
    }
  })

  it('checks the props like the server', () => {
    expect(elementPropProblems('listing_header', { ...elementMeta('listing_header')!.props, show_heading: 'yes', description: 'long', subcategories: 'list' }).map((problem) => problem.path).sort()).toEqual(['description', 'show_heading', 'subcategories'])
    expect(elementPropProblems('listing_filters', { filters: { price: 1 }, layout: 'left', box: 'glass' }).map((problem) => problem.path).sort()).toEqual(['box', 'filters.price', 'layout'])
    expect(elementPropProblems('listing_toolbar', { ...elementMeta('listing_toolbar')!.props, show_sort: 0 }).map((problem) => problem.path)).toEqual(['show_sort'])
    expect(elementPropProblems('listing_products', { sort_default: 'random', per_page: 20, columns: { desktop: 6, tablet: 3, mobile: 2 }, pagination: 'scroll' }).map((problem) => problem.path).sort()).toEqual(['columns.desktop', 'pagination', 'per_page', 'sort_default'])
  })

  it('reads how the listing starts from the page’s products part, and counts the header’s name as the main heading', () => {
    const sections = template('category', part('listing_header'), part('listing_products', { per_page: 12 })).sections
    expect(listingProductsProps(sections)).toMatchObject({ per_page: 12 })
    expect(listingProductsProps(template('category', part('listing_header')).sections)).toBeNull()
    expect(templateHasH1(sections)).toBe(true)
    expect(templateHasH1(template('category', part('listing_header', { show_heading: false }), part('listing_products')).sections)).toBe(false)
  })
})

describe('a listing page made of parts', () => {
  it('draws the header, filters, bar and products from one request, as the products part sets the listing', async () => {
    const { fetchMock, router } = openCategory([
      part('listing_header'),
      part('listing_filters', { filters: { price: true, brand: false, category: true, attributes: true, availability: true, on_sale: true } }),
      part('listing_toolbar'),
      part('listing_products', { per_page: 12, sort_default: 'latest', columns: { desktop: 4, tablet: 3, mobile: 1 } }),
    ])
    const header = await screen.findByTestId('builder-listing-header')
    expect(await within(header).findByRole('heading', { level: 1, name: 'Juices' })).toBeInTheDocument()
    expect(within(header).getByRole('link', { name: /Citrus/ })).toHaveAttribute('href', '/category/citrus')
    const products = screen.getByTestId('builder-listing-products')
    expect(await within(products).findAllByTestId('product-card')).toHaveLength(3)
    expect(within(products).getByTestId('product-results')).toHaveAttribute('data-columns', '4-3-1')
    expect(within(screen.getByTestId('builder-listing-toolbar')).getByTestId('result-count')).toHaveTextContent('31')
    expect(screen.getByTestId('store-template')).toHaveAttribute('data-template', 'category')
    // Four parts, one listing: one request, with the order and page size of the products part.
    const requests = requestsTo(fetchMock, '/store/products')
    expect(requests).toHaveLength(1)
    expect([requests[0]!.get('category'), requests[0]!.get('per_page'), requests[0]!.get('sort')]).toEqual(['juices', '12', 'latest'])
    // The filters part narrows what the products part shows; the brand filter is switched off.
    const filters = within(within(screen.getByTestId('builder-listing-filters')).getByRole('complementary', { name: 'Filters' }))
    // A panel on computers only: phones and tablets get the button.
    expect(within(screen.getByTestId('builder-listing-filters')).getByRole('complementary', { name: 'Filters' })).toHaveClass('hidden', 'lg:flex')
    expect(filters.queryByRole('checkbox', { name: /Fresh Co/ })).toBeNull()
    await userEvent.setup().click(filters.getByRole('checkbox', { name: /In stock/ }))
    await waitFor(() => expect(router.state.location.search).toBe('?in_stock=1'))
    await waitFor(() => expect(requestsTo(fetchMock, '/store/products').at(-1)!.get('in_stock')).toBe('1'))
    expect(requestsTo(fetchMock, '/store/products')).toHaveLength(2)
  })

  it('draws only the parts the design holds, each with what it was set to show', async () => {
    openCategory([part('listing_header', { show_breadcrumbs: false, subcategories: 'none', description: 'none' }), part('listing_toolbar', { show_sort: false, show_per_page: false, show_view: false }), part('listing_products')])
    const products = await screen.findByTestId('builder-listing-products')
    await within(products).findAllByTestId('product-card')
    expect(screen.queryByTestId('builder-listing-filters')).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'Filters' })).toBeNull()
    const header = screen.getByTestId('builder-listing-header')
    expect(within(header).getByRole('heading', { level: 1, name: 'Juices' })).toBeInTheDocument()
    expect(within(header).queryByRole('link', { name: /Citrus/ })).toBeNull()
    expect(within(header).queryByText('Freshly pressed.')).toBeNull()
    const toolbar = screen.getByTestId('builder-listing-toolbar')
    expect(within(toolbar).getByTestId('result-count')).toBeInTheDocument()
    expect(within(toolbar).queryByRole('combobox')).toBeNull()
    // Without a header's name the page still has its main heading, for screen readers.
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('adds more products below when the products part says “Load more”', async () => {
    const fetchMock = mockApi({
      'GET /store/bootstrap': ok(bootstrap({ search: true })),
      'GET /store/builder/templates/search': ok(template('search', part('listing_filters'), part('listing_toolbar'), part('listing_products', { pagination: 'load_more', per_page: 12 }))),
      'GET /store/products': (_init, url) => ({ body: listingBody(url.searchParams.get('page') === '2' ? [productCard('kiwi-2')] : cards, { total: 13, perPage: 12, page: Number(url.searchParams.get('page') ?? 1) }) }),
    })
    const { router } = renderRoutes(storefrontRoutes, '/search?q=kiwi')
    const products = await screen.findByTestId('builder-listing-products')
    await within(products).findAllByTestId('product-card')
    expect(requestsTo(fetchMock, '/store/products').at(-1)!.get('q')).toBe('kiwi')
    await userEvent.setup().click(within(products).getByTestId('load-more'))
    await waitFor(() => expect(within(products).getAllByTestId('product-card')).toHaveLength(4))
    expect(router.state.location.search).toBe('?q=kiwi&page=2')
    expect(within(products).queryByTestId('load-more')).toBeNull()
  })

  it('asks for the words on a search without any: no filters, no bar, no request', async () => {
    const fetchMock = mockApi({
      'GET /store/bootstrap': ok(bootstrap({ search: true })),
      'GET /store/builder/templates/search': ok(template('search', part('listing_filters'), part('listing_toolbar'), part('listing_products'))),
      'GET /store/products': { body: listingBody(cards) },
    })
    renderRoutes(storefrontRoutes, '/search')
    const products = await screen.findByTestId('builder-listing-products')
    expect(within(products).getByRole('search')).toBeInTheDocument()
    expect(screen.getByTestId('builder-listing-filters')).toBeEmptyDOMElement()
    expect(screen.getByTestId('builder-listing-toolbar')).toBeEmptyDOMElement()
    expect(requestsTo(fetchMock, '/store/products')).toHaveLength(0)
  })
})
