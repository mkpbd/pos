import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { storefrontRoutes } from './routes'
import { bilingualBootstrap, bootstrapFixture, listingBody, productCard, resetLocale } from './test-fixtures'
import type { ShopGroup } from './types'

/* SGP1: product groups ("Popular products", "New arrivals", …) above the full list of /shop. */

const cards = [productCard('mango-juice'), productCard('orange-juice'), productCard('apple-juice')]
const groups: ShopGroup[] = [
  { id: 'g-1', title: 'Popular products', subtitle: 'What others buy', view_all_url: '/shop?sort=popularity', products: [cards[1]!, cards[0]!] },
  { id: 'g-2', title: 'Our picks', subtitle: null, view_all_url: null, products: [cards[2]!] },
]

function open(address: string, { count = 2, answer = ok({ groups }) }: { count?: number; answer?: Parameters<typeof mockApi>[0][string] } = {}) {
  const fetchMock = mockApi({
    'GET /store/bootstrap': ok({ ...bootstrapFixture(), shop_groups: count }),
    'GET /store/shop-groups': answer,
    'GET /store/products': { body: listingBody(cards, { total: 57 }) },
    'GET /store/categories/juices': fail(404, 'NOT_FOUND', 'Not found.'),
  })
  const asked = () => fetchMock.mock.calls.filter(([input]) => String(input).includes('/store/shop-groups')).length
  return { asked, ...renderRoutes(storefrontRoutes, address) }
}

afterEach(() => {
  resetLocale()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('product groups on the shop page', () => {
  it('shows a row of products per group above the full list', async () => {
    open('/shop')
    const popular = await screen.findByRole('region', { name: 'Popular products' })
    expect(within(popular).getByRole('heading', { level: 2, name: 'Popular products' })).toBeInTheDocument()
    expect(within(popular).getByText('What others buy')).toBeInTheDocument()
    expect(within(popular).getAllByTestId('product-card').map((card) => within(card).getAllByRole('link')[0]!.getAttribute('href'))).toEqual(['/product/orange-juice', '/product/mango-juice'])
    expect(within(popular).getByRole('link', { name: 'View all: Popular products' })).toHaveAttribute('href', '/shop?sort=popularity')
    // Hand-picked products have no page of their own.
    expect(within(screen.getByRole('region', { name: 'Our picks' })).queryByRole('link', { name: /View all/ })).toBeNull()

    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent).slice(0, 3)).toEqual(['Popular products', 'Our picks', 'All products'])
    const list = within(await screen.findByTestId('product-results'))
    expect(list.getAllByTestId('product-card')).toHaveLength(3)
    const order = screen.getByTestId('shop-groups').compareDocumentPosition(screen.getByTestId('product-results'))
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('steps aside while the shopper filters, sorts or turns pages, and comes back', async () => {
    const { router, asked } = open('/shop')
    const user = userEvent.setup()
    await screen.findByTestId('shop-groups')
    await user.click(within(await screen.findByRole('complementary', { name: 'Filters' })).getByRole('checkbox', { name: /Fresh Co/ }))
    await waitFor(() => expect(router.state.location.search).toBe('?brand=fresh-co'))
    expect(screen.queryByTestId('shop-groups')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'All products' })).toBeNull()
    // The filter keeps the focus: only a link that went with its group hands it over.
    expect(screen.getByRole('checkbox', { name: /Fresh Co/ })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(await screen.findByTestId('shop-groups')).toBeInTheDocument()
    expect(asked()).toBe(1)
  })

  it.each(['/shop?page=2', '/shop?sort=latest', '/shop?on_sale=1', '/search?q=juice', '/category/juices'])('does not ask for them on %s', async (address) => {
    const { asked } = open(address)
    await screen.findByRole('main')
    await waitFor(() => expect(screen.queryByTestId('product-results') ?? screen.queryByRole('heading', { level: 1 })).toBeInTheDocument())
    expect(asked()).toBe(0)
  })

  it('keeps them with another view or page size: the list is still the whole one', async () => {
    open('/shop?view=list&per_page=12')
    expect(await screen.findByTestId('shop-groups')).toBeInTheDocument()
  })

  it('moves to the list when “View all” opens it sorted', async () => {
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    const { router } = open('/shop')
    await userEvent.setup().click(await screen.findByRole('link', { name: 'View all: Popular products' }))
    await waitFor(() => expect(router.state.location.search).toBe('?sort=popularity'))
    expect(screen.queryByTestId('shop-groups')).toBeNull()
    expect(scrolled).toHaveBeenCalledWith({ block: 'start' })
    expect(document.activeElement).toContainElement(screen.getByTestId('listing-bar'))
  })

  it.each([
    ['empty', ok({ groups: [] })],
    ['not loaded', fail(422, 'NOPE', 'No.')],
  ])('leaves the page where it is when the groups are %s: nothing above the list goes', async (_case, answer) => {
    // A browser that does not keep the page in place by itself (Safari).
    vi.stubGlobal('CSS', { supports: () => false })
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    const { router, asked } = open('/shop', { answer })
    const user = userEvent.setup()
    await screen.findByTestId('product-results')
    await waitFor(() => expect(asked()).toBe(1))
    await waitFor(() => expect(screen.queryByTestId('product-rows-skeleton')).toBeNull())
    await user.click(within(await screen.findByRole('complementary', { name: 'Filters' })).getByRole('checkbox', { name: /Fresh Co/ }))
    await waitFor(() => expect(router.state.location.search).toBe('?brand=fresh-co'))
    expect(screen.getByRole('checkbox', { name: /Fresh Co/ })).toHaveFocus()
    expect(scrolled).not.toHaveBeenCalled()
  })

  it('is the plain list for a store without groups, or when they are empty or fail', async () => {
    const without = open('/shop', { count: 0 })
    await screen.findByTestId('product-results')
    expect(without.asked()).toBe(0)
    expect(screen.queryByRole('heading', { name: 'All products' })).toBeNull()
    without.unmount()

    const empty = open('/shop', { answer: ok({ groups: [] }) })
    await screen.findByTestId('product-results')
    await waitFor(() => expect(screen.queryByTestId('product-rows-skeleton')).toBeNull())
    expect(screen.queryByTestId('shop-groups')).toBeNull()
    empty.unmount()

    open('/shop', { answer: fail(422, 'NOPE', 'No.') })
    await screen.findByTestId('product-results')
    await waitFor(() => expect(screen.queryByTestId('product-rows-skeleton')).toBeNull())
    expect(screen.queryByTestId('shop-groups')).toBeNull()
    expect(screen.queryByText('No.')).toBeNull()
  })

  it('keeps room for the rows while they load', async () => {
    open('/shop', { count: 5, answer: () => new Promise(() => undefined) as never })
    const skeleton = await screen.findByTestId('product-rows-skeleton')
    expect(skeleton).toHaveAttribute('role', 'status')
    expect(skeleton.querySelectorAll('.max-w-sf')).toHaveLength(2)
  })

  it('speaks Bangla', async () => {
    mockApi({
      'GET /store/bootstrap': ok(bilingualBootstrap({}, { locale: 'bn', shop_groups: 1 })),
      'GET /store/shop-groups': (_init, url) => ok({ groups: [{ ...groups[0]!, title: url.searchParams.get('lang') === 'bn' ? 'জনপ্রিয় পণ্য' : 'Popular products' }] }),
      'GET /store/products': { body: listingBody(cards) },
    })
    renderRoutes(storefrontRoutes, '/shop?lang=bn')
    const row = await screen.findByRole('region', { name: 'জনপ্রিয় পণ্য' })
    expect(within(row).getByRole('link', { name: 'সব দেখুন: জনপ্রিয় পণ্য' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'সব পণ্য' })).toBeInTheDocument()
  })
})
