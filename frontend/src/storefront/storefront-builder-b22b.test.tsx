import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { CanvasApp } from './builder/canvas/canvas-app'
import { envelope, readPreviewProduct, type ParentMessage } from './builder/canvas/protocol'
import { createCanvasQueryClient } from './builder/canvas/query-client'
import { documentContext, elementMeta, isAllowedIn } from './builder/registry'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import type { BuilderDocument, BuilderPage } from './builder/types'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, cartFixture, productDetail, productCard, resetLocale } from './test-fixtures'
import type { ProductDetail } from './types'

/*
 * B22b: the product page drawn from a builder product layout — the product blocks, their shared
 * page state, the quick-buy bar and h1 rules, no zones — and the canvas's preview product.
 */

afterEach(() => {
  resetLocale()
  localStorage.clear()
  vi.unstubAllGlobals()
})

const FOLLOWING = Node.DOCUMENT_POSITION_FOLLOWING

const zone = (key: string, text: string): BuilderPage => payloadOf(documentOf([elementNode('heading', `e_${key.replace('.', '_')}`, { text, level: 2 })]), { key: `zone:${key}`, title: key })

const zones = {
  'product.below_price': zone('product.below_price', 'Below the price zone'),
  'product.after': zone('product.after', 'After the details zone'),
  'product.bottom': zone('product.bottom', 'Bottom zone'),
}

/** A published product layout's payload; `quickBuyBar` as the server echoes the document's switch. */
function layoutOf(document: BuilderDocument, quickBuyBar = true): BuilderPage {
  const page = payloadOf(document, { key: 'product_layout', title: 'Product page' })
  return { ...page, document: { ...page.document, quick_buy_bar: quickBuyBar } }
}

/** Today's page as a layout: breadcrumbs; gallery | title, rating, price, a heading of the owner's, buy; details; rows. */
function fullLayout(details: Record<string, unknown> = {}): BuilderDocument {
  return documentOf(
    [elementNode('product_breadcrumbs', 'e_crumbs')],
    [
      elementNode('product_gallery', 'e_gallery'),
      elementNode('product_title', 'e_title'),
      elementNode('product_rating', 'e_rating'),
      elementNode('product_price', 'e_price'),
      elementNode('heading', 'e_promise', { text: 'Free returns for 7 days', level: 3 }),
      elementNode('product_buy', 'e_buy'),
      elementNode('product_meta', 'e_meta', { fields: ['sku', 'brand', 'category'] }),
    ],
    [elementNode('product_details', 'e_details', details)],
    [elementNode('product_related', 'e_related', { title: 'You may also like' })],
  )
}

function layoutProduct(layout: BuilderPage | null, overrides: Partial<ProductDetail> = {}): ProductDetail {
  return productDetail({ zones, rating: { average: '4.5', count: 2 }, layout, ...overrides })
}

function serve(product: ProductDetail) {
  return mockApi({
    'GET /store/bootstrap': ok(bootstrapFixture()),
    'GET /store/account/me': ok(null),
    'GET /store/cart': ok(cartFixture()),
    'GET /store/products/kids-tee': ok(product),
    'GET /store/products/kids-tee/related': ok({ related: [productCard('kids-shorts')], frequently_bought: [], frequently_bought_source: null }),
    'GET /store/products/kids-tee/reviews': ok([], { summary: { average: '4.5', count: 2, distribution: {} } }),
    'GET /store/products/kids-tee/questions': ok([], { pagination: { current_page: 1, per_page: 10, total: 0, last_page: 1 } }),
  })
}

/* The quick-buy bar watches the buy area with an IntersectionObserver (absent in jsdom: stubbed). */
function stubObserver() {
  const observers: { callback: IntersectionObserverCallback; targets: Element[] }[] = []
  class FakeIntersectionObserver {
    callback: IntersectionObserverCallback
    targets: Element[] = []
    constructor(callback: IntersectionObserverCallback) {
      this.callback = callback
      observers.push(this)
    }
    observe(target: Element) {
      this.targets.push(target)
    }
    unobserve() {}
    disconnect() {
      this.targets = []
    }
    takeRecords() {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  return (past: boolean) =>
    act(() => {
      for (const observer of observers) {
        const target = observer.targets.find((el) => el.getAttribute('data-testid') === 'buy-area')
        if (!target) continue
        const entry = { target, isIntersecting: !past, boundingClientRect: { bottom: past ? -40 : 320 }, rootBounds: { top: 0 } }
        observer.callback([entry as unknown as IntersectionObserverEntry], observer as unknown as IntersectionObserver)
      }
    })
}

describe('product layout: registry and keys (B22b)', () => {
  it('keeps the product blocks to product layouts, where everything a zone takes is allowed too', () => {
    expect(documentContext('product_layout')).toBe('product')
    expect(documentContext('product_layout@category:0190a1b2-0000-7000-8000-000000000001')).toBe('product')
    expect(isAllowedIn('product_buy', 'product')).toBe(true)
    expect(isAllowedIn('product_buy', 'page')).toBe(false)
    expect(isAllowedIn('product_buy', 'zone')).toBe(false)
    expect(isAllowedIn('heading', 'product')).toBe(true)
    expect(isAllowedIn('countdown', 'product')).toBe(true)
    expect(isAllowedIn('logo', 'product')).toBe(false)
    expect(elementMeta('product_details')?.props).toEqual({ layout: 'tabs', sections: ['description', 'specifications', 'reviews', 'questions'] })
    expect(elementMeta('product_gallery')?.group).toBe('product')
  })
})

describe('product page from a builder layout (B22b)', () => {
  it('draws the blocks in the layout’s order with the product’s content, and no zones', async () => {
    serve(layoutProduct(layoutOf(fullLayout())))
    renderRoutes(storefrontRoutes, '/product/kids-tee')

    const title = await screen.findByRole('heading', { level: 1, name: 'Kids Tee' })
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    const page = screen.getByTestId('product-page')
    expect(page).toHaveAttribute('data-layout', 'builder')
    expect(within(page).getByTestId('product-layout')).toBeInTheDocument()

    const crumbs = screen.getByRole('navigation', { name: /breadcrumb/i })
    const gallery = screen.getByTestId('product-gallery')
    const price = screen.getAllByTestId('price')[0]!
    const promise = screen.getByRole('heading', { name: 'Free returns for 7 days' })
    const form = screen.getByRole('form', { name: 'Add to cart' })
    const details = screen.getByRole('tablist', { name: 'Product information' })
    const order = [crumbs, gallery, title, screen.getByTestId('rating-summary'), price, promise, form, screen.getByTestId('product-meta'), details]
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & FOLLOWING).toBeTruthy()

    // Content: the chosen variant's SKU, brand and category; the details tabs; the related row's own title.
    const meta = screen.getByTestId('product-meta')
    expect(within(meta).getByTestId('meta-sku')).toHaveTextContent('TEE-RM')
    expect(within(meta).getByRole('link', { name: 'Fresh Co' })).toHaveAttribute('href', '/brand/fresh-co')
    expect(within(meta).getByRole('link', { name: 'Clothing' })).toHaveAttribute('href', '/category/clothing')
    expect(within(details).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['Description', 'Specifications', 'Reviews (2)'])
    expect(await screen.findByRole('heading', { name: 'You may also like' })).toBeInTheDocument()

    // The zones are the classic page's: a layout replaces them.
    expect(screen.queryByText('Below the price zone')).not.toBeInTheDocument()
    expect(screen.queryByText('After the details zone')).not.toBeInTheDocument()
    expect(screen.queryByText('Bottom zone')).not.toBeInTheDocument()
  })

  it('without a layout keeps the classic page and its zones', async () => {
    serve(layoutProduct(null))
    renderRoutes(storefrontRoutes, '/product/kids-tee')

    expect(await screen.findByRole('heading', { level: 1, name: 'Kids Tee' })).toBeInTheDocument()
    expect(screen.getByTestId('product-page')).not.toHaveAttribute('data-layout')
    expect(screen.getByText('Below the price zone')).toBeInTheDocument()
    expect(screen.getByText('After the details zone')).toBeInTheDocument()
    expect(screen.queryByTestId('product-layout')).not.toBeInTheDocument()
  })

  it('a variant chosen in the Buy block changes the gallery and the price blocks', async () => {
    serve(layoutProduct(layoutOf(fullLayout())))
    renderRoutes(storefrontRoutes, '/product/kids-tee')
    const user = userEvent.setup()

    const buy = await screen.findByTestId('buy-area')
    expect(screen.getAllByTestId('price')[0]).toHaveTextContent('৳450.00')
    await user.click(within(buy).getByRole('radio', { name: 'Colour: Blue' }))
    await user.click(within(buy).getByRole('radio', { name: 'L' }))

    await waitFor(() => expect(screen.getAllByTestId('price')[0]).toHaveTextContent('৳480.00'))
    expect(within(screen.getByRole('button', { name: 'Open Kids Tee, image 2 of 2 full screen' })).getByRole('img')).toHaveAttribute('src', '/storage/products/tee-blue.png')
    expect(within(screen.getByTestId('product-meta')).getByTestId('meta-sku')).toHaveTextContent('TEE-BL')
  })

  it.each([
    ['accordion', 'accordion'],
    ['stacked', 'stacked'],
    ['tabs', 'tabs'],
  ] as const)('draws the details block as %s, with only the parts it lists', async (layout, mode) => {
    serve(layoutProduct(layoutOf(fullLayout({ layout, sections: ['specifications', 'description'] }))))
    renderRoutes(storefrontRoutes, '/product/kids-tee')

    const details = await screen.findByTestId('product-details')
    expect(details).toHaveAttribute('data-mode', mode)
    const names = mode === 'tabs' ? within(details).getAllByRole('tab').map((tab) => tab.textContent) : within(details).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(names).toEqual(['Specifications', 'Description'])
    expect(within(details).queryByText(/Reviews/)).not.toBeInTheDocument()
  })

  it('shows the quick-buy bar after the Buy block scrolls away, unless the layout turns it off', async () => {
    const scroll = stubObserver()
    serve(layoutProduct(layoutOf(fullLayout())))
    const first = renderRoutes(storefrontRoutes, '/product/kids-tee')
    await screen.findByRole('form', { name: 'Add to cart' })
    scroll(true)
    expect(screen.getByRole('region', { name: 'Quick buy' })).toBeInTheDocument()
    first.unmount()

    const scrollOff = stubObserver()
    serve(layoutProduct(layoutOf(fullLayout(), false)))
    renderRoutes(storefrontRoutes, '/product/kids-tee')
    await screen.findByRole('form', { name: 'Add to cart' })
    scrollOff(true)
    expect(screen.queryByTestId('quick-buy')).not.toBeInTheDocument()
  })

  it('has no quick-buy bar without a Buy block', async () => {
    const scroll = stubObserver()
    serve(layoutProduct(layoutOf(documentOf([elementNode('product_title', 'e_title'), elementNode('product_price', 'e_price')]))))
    renderRoutes(storefrontRoutes, '/product/kids-tee')
    await screen.findByRole('heading', { level: 1, name: 'Kids Tee' })
    scroll(true)
    expect(screen.queryByTestId('quick-buy')).not.toBeInTheDocument()
  })

  it('draws a visually hidden h1 when the layout has no title block asking for one, and only one h1 otherwise', async () => {
    serve(layoutProduct(layoutOf(documentOf([elementNode('product_title', 'e_title', { tag: 'h2' }), elementNode('product_price', 'e_price')]))))
    const first = renderRoutes(storefrontRoutes, '/product/kids-tee')
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Kids Tee' })
    expect(h1).toHaveClass('sr-only')
    expect(screen.getByRole('heading', { level: 2, name: 'Kids Tee' })).toBeInTheDocument()
    first.unmount()

    serve(layoutProduct(layoutOf(documentOf([elementNode('product_title', 'e_one'), elementNode('product_title', 'e_two')]))))
    renderRoutes(storefrontRoutes, '/product/kids-tee')
    const titles = await screen.findAllByRole('heading', { name: 'Kids Tee' })
    expect(titles.map((el) => el.tagName)).toEqual(['H1', 'H2'])
    expect(titles[0]).not.toHaveClass('sr-only')
  })
})

describe('builder canvas: product layout preview (B22b)', () => {
  const message = (data: unknown) => new MessageEvent('message', { data, origin: window.location.origin, source: window })

  function mount() {
    vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    render(
      <QueryClientProvider client={createCanvasQueryClient()}>
        <MemoryRouter>
          <CanvasApp parent={window} origin={window.location.origin} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    return (data: ParentMessage) => act(() => void window.dispatchEvent(message(envelope(data))))
  }

  const draft = payloadOf(
    documentOf([elementNode('product_title', 'e_title'), elementNode('product_price', 'e_price'), elementNode('heading', 'e_note', { text: 'Made in Bangladesh', level: 3 })]),
    { source: 'draft', key: 'product_layout' },
  )
  const render$ = (overrides: Partial<Extract<ParentMessage, { type: 'render' }>> = {}): ParentMessage => ({
    type: 'render', sections: draft.sections, data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [], ...overrides,
  })

  it('reads only a usable slug', () => {
    expect(readPreviewProduct(' kids-tee ')).toBe('kids-tee')
    expect(readPreviewProduct('')).toBeNull()
    expect(readPreviewProduct(42)).toBeNull()
    expect(readPreviewProduct('x'.repeat(256))).toBeNull()
  })

  it('loads the preview product from the builder endpoint and draws the blocks with it', async () => {
    const fetchMock = mockApi({ 'GET /storefront/builder/preview-product': (_init, url) => ok(layoutProduct(null, { name: url.searchParams.get('slug') === 'kids-tee' ? 'Kids Tee' : 'Other' })) })
    const send = mount()
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })

    // Without a preview product the product blocks keep an outlined place.
    send(render$())
    expect(await screen.findByRole('heading', { name: 'Made in Bangladesh' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Kids Tee' })).not.toBeInTheDocument()
    expect(document.querySelector('[data-b="e_title"]')).not.toBeNull()

    send(render$({ previewProduct: 'kids-tee' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Kids Tee' })).toBeInTheDocument()
    expect(screen.getByTestId('canvas-product-page')).toHaveAttribute('data-product', 'kids-tee')
    expect(screen.getAllByTestId('price')[0]).toHaveTextContent('৳450.00')
    const url = new URL(String(fetchMock.mock.calls.find(([input]) => String(input).includes('preview-product'))![0]), 'http://localhost')
    expect(url.searchParams.get('slug')).toBe('kids-tee')
    expect(url.searchParams.get('lang')).toBe('en')
  })
})
