import { act, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok } from '@/test/utils'
import { CanvasApp } from './builder/canvas/canvas-app'
import { envelope, type ParentMessage } from './builder/canvas/protocol'
import { createCanvasQueryClient } from './builder/canvas/query-client'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import { bootstrapFixture, productCard, productDetail, resetLocale } from './test-fixtures'

/*
 * B23a: the product page widgets in the editor canvas show the preview product's real data —
 * related, frequently bought, sample "recently viewed" products (with a note) and reviews — from
 * the builder's staff endpoint, loaded once per preview product; empty answers keep the store's
 * empty states.
 */

afterEach(() => {
  resetLocale()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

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
  documentOf(
    [elementNode('product_title', 'e_title'), elementNode('product_buy', 'e_buy')],
    [elementNode('product_details', 'e_details', { layout: 'stacked', sections: ['reviews'] })],
    [elementNode('product_related', 'e_related', { title: 'You may also like' })],
    [elementNode('product_frequently_bought', 'e_fbt')],
    [elementNode('product_recently_viewed', 'e_recent')],
  ),
  { source: 'draft', key: 'product_layout' },
)

const frame = (overrides: Partial<Extract<ParentMessage, { type: 'render' }>> = {}): ParentMessage => ({
  type: 'render', sections: draft.sections, data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [], previewProduct: 'kids-tee', ...overrides,
})

const REVIEW = { id: 'r1', rating: 5, title: 'Soft and sturdy', body: 'My son wears it every day.', author: 'Rina A.', created_at: '2026-11-20T10:00:00+06:00', verified: true }

function serve(answers: { related?: unknown; recent?: unknown; reviews?: unknown } = {}) {
  return mockApi({
    'GET /storefront/builder/preview-product': ok(productDetail({ rating: { average: '5.0', count: 1 } })),
    'GET /storefront/builder/preview-product/related': ok(answers.related ?? { related: [productCard('kids-shorts')], frequently_bought: [productCard('kids-socks')], frequently_bought_source: 'manual' }),
    'GET /storefront/builder/preview-product/recently-viewed': ok(answers.recent ?? { products: [productCard('kids-tee'), productCard('kids-cap')], sample: true }),
    'GET /storefront/builder/preview-product/reviews': ok(answers.reviews ?? { data: [REVIEW], summary: { average: '5.0', count: 1, distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 1 } } }),
  })
}

const calls = (fetchMock: ReturnType<typeof serve>, part: string) => fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://localhost').pathname.endsWith(`/preview-product/${part}`))

describe('builder canvas: product page widgets with real data (B23a)', () => {
  it('draws related, frequently bought, sample recently viewed and reviews from the builder endpoint, once per preview product', async () => {
    const fetchMock = serve()
    const send = mount()
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
    send(frame())

    expect(await screen.findByRole('heading', { name: 'You may also like' })).toBeInTheDocument()
    expect(await screen.findByText('Kids Shorts')).toBeInTheDocument()
    expect(await screen.findByText('Kids Socks')).toBeInTheDocument()
    // Recently viewed: sample products (not the previewed one), with the editor's note.
    expect(await screen.findByTestId('recently-viewed-sample')).toHaveTextContent('Sample products')
    expect(screen.getByText('Kids Cap')).toBeInTheDocument()
    // Reviews: the store's reviews part, filled with the product's approved reviews.
    expect(await screen.findByText('Soft and sturdy')).toBeInTheDocument()

    const related = calls(fetchMock, 'related')
    expect(related).toHaveLength(1)
    const url = new URL(String(related[0]![0]), 'http://localhost')
    expect([url.searchParams.get('slug'), url.searchParams.get('lang')]).toEqual(['kids-tee', 'en'])
    expect(new URL(String(calls(fetchMock, 'reviews')[0]![0]), 'http://localhost').searchParams.get('product')).toBe(productDetail().id)
    // The store's related endpoint is not asked from the canvas (its query stays off there).
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/store/products/kids-tee/related'))).toBe(false)

    // Another frame of the same product: answered from the cache.
    send(frame({ sections: [...draft.sections] }))
    expect(await screen.findByText('Kids Shorts')).toBeInTheDocument()
    expect(calls(fetchMock, 'related')).toHaveLength(1)
    expect(calls(fetchMock, 'recently-viewed')).toHaveLength(1)
    expect(calls(fetchMock, 'reviews')).toHaveLength(1)
  })

  it('only the widgets on the page load their part', async () => {
    const fetchMock = serve()
    const send = mount()
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
    const only = payloadOf(documentOf([elementNode('product_title', 'e_title'), elementNode('product_related', 'e_related')]), { source: 'draft', key: 'product_layout' })
    send(frame({ sections: only.sections }))
    expect(await screen.findByText('Kids Shorts')).toBeInTheDocument()
    expect(calls(fetchMock, 'related')).toHaveLength(1)
    expect(calls(fetchMock, 'recently-viewed')).toHaveLength(0)
    expect(calls(fetchMock, 'reviews')).toHaveLength(0)
  })

  it('empty answers keep the store’s empty states (outlined rows, "no reviews yet")', async () => {
    serve({
      related: { related: [], frequently_bought: [], frequently_bought_source: null },
      recent: { products: [], sample: true },
      reviews: { data: [], summary: { average: null, count: 0, distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 } } },
    })
    const send = mount()
    send({ type: 'init', bootstrap: bootstrapFixture(), locale: 'en' })
    send(frame())
    expect(await screen.findByTestId('reviews-empty')).toBeInTheDocument()
    for (const id of ['e_related', 'e_fbt', 'e_recent']) expect(document.querySelector(`[data-b="${id}"]`)).not.toBeNull()
    expect(screen.queryByRole('heading', { name: 'You may also like' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('recently-viewed-sample')).not.toBeInTheDocument()
  })
})
