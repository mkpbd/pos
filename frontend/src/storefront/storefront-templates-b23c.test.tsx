import { act, configure, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { CanvasApp } from './builder/canvas/canvas-app'
import { envelope, type ParentMessage } from './builder/canvas/protocol'
import { createCanvasQueryClient } from './builder/canvas/query-client'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import type { BuilderPage, Element } from './builder/types'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, cartFixture, cartLine, checkoutOptionsFixture, orderFixture, previewFixture, resetLocale, shippingMethodFixture } from './test-fixtures'
import type { StorefrontBootstrap } from './types'

// The checkout form flow is long; same limits as storefront-checkout.test.tsx.
vi.setConfig({ testTimeout: 20_000 })
configure({ asyncUtilTimeout: 4_000 })

afterEach(() => {
  resetLocale()
  localStorage.clear()
  sessionStorage.clear()
})

const ALL_OFF = { shop: false, category: false, brand: false, search: false, blog_post: false, order: false, not_found: false, cart: false, checkout: false }

function bootstrapWith(templates: Partial<typeof ALL_OFF>): StorefrontBootstrap {
  return { ...bootstrapFixture(), builder: { home: false, templates: { ...ALL_OFF, ...templates } } }
}

function templatePayload(key: string, ...rows: Element[][]): BuilderPage {
  return payloadOf(documentOf(...rows), { key: `template:${key}`, title: key })
}

const headerOf = (init: RequestInit, name: string) => (init.headers as Record<string, string> | undefined)?.[name]

function serveCheckout(templates: Partial<typeof ALL_OFF>, template: Record<string, unknown>, places: (string | undefined)[] = []) {
  return mockApi({
    'GET /store/bootstrap': ok(bootstrapWith(templates)),
    'GET /store/account/me': ok(null),
    'GET /store/cart': ok(cartFixture([cartLine('l-1')])),
    'GET /store/wishlist': ok({ items: [] }),
    'GET /store/checkout/options': ok({ ...checkoutOptionsFixture(), signed_in: false }),
    'GET /store/account/addresses': ok([]),
    'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: null }]),
    'GET /store/geo/districts': ok([{ id: 47, division_id: 3, name: 'Dhaka', name_bn: null }]),
    'POST /store/checkout/preview': (init) => {
      const address = (JSON.parse(String(init.body ?? 'null')) as { address?: { district_id?: unknown } } | null)?.address
      const home = shippingMethodFixture('sm-home')
      return ok(address?.district_id ? previewFixture({ shipping_methods: [home], shipping_method_id: home.id, shipping_total: home.fee, total: '960.00' }) : previewFixture())
    },
    'POST /store/checkout': (init) => {
      places.push(headerOf(init, 'Idempotency-Key'))
      return { status: 201, body: { success: true, data: { order: orderFixture(), access_token: 'guest-token-123' }, meta: { request_id: 't' } } }
    },
    ...template,
  })
}

describe('checkout and cart with a published template', () => {
  it('draws the checkout template around the same form (same requests, Idempotency-Key, private meta)', async () => {
    const places: (string | undefined)[] = []
    const fetchMock = serveCheckout(
      { checkout: true },
      {
        'GET /store/builder/templates/checkout': ok(
          templatePayload('checkout', [elementNode('heading', 'e_h', { text: 'Order in two minutes', level: 1 })], [elementNode('checkout_body', 'e_checkout', { summary_position: 'left', sticky_summary: false, delivery_style: 'grid', payment_style: 'list', section_style: 'outlined', show_icons: true, accent_color: '#0a7d4f' })]),
        ),
      },
      places,
    )
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()

    expect(await screen.findByRole('heading', { level: 1, name: 'Order in two minutes' })).toBeInTheDocument()
    expect(screen.getByTestId('builder-checkout')).toBeInTheDocument()
    // The template's heading replaces the page's own h1; meta stays with the route.
    await waitFor(() => expect(document.title).toBe('Checkout | Berry Kids'))
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)

    await user.type(await screen.findByLabelText('Full name'), 'Karim Uddin')
    await user.type(screen.getByLabelText('E-mail'), 'karim@example.com')
    await user.type(screen.getByLabelText('Mobile number'), '01811-223344')
    await user.selectOptions(screen.getByLabelText('Division'), '3')
    await waitFor(() => expect(screen.getByLabelText('District')).toBeEnabled())
    await user.selectOptions(screen.getByLabelText('District'), '47')
    await user.type(screen.getByLabelText('Area / thana'), 'Mirpur')
    await user.type(screen.getByLabelText('Street address'), 'Road 3, House 9')
    expect(within(screen.getByTestId('order-summary')).getByTestId('summary-total')).toBeInTheDocument()
    const homeOption = await screen.findByRole('radio', { name: /Home delivery/ })
    await waitFor(() => expect(homeOption).toBeChecked())
    await user.click(screen.getByRole('radio', { name: /Cash on delivery/ }))
    // The chosen look of the delivery and payment choices; the radios and the order stay the same.
    const delivery = homeOption.closest<HTMLElement>('[data-look]')!
    expect(delivery).toHaveAttribute('data-look', 'grid')
    expect(delivery.style.getPropertyValue('--sf-accent')).toBe('#0a7d4f')
    expect(homeOption.closest('label')!.querySelector('svg')).not.toBeNull()
    expect(screen.getByRole('radio', { name: /Cash on delivery/ }).closest('[data-look]')).toHaveAttribute('data-look', 'list')
    const place = screen.getByRole('button', { name: /place order/i })
    await waitFor(() => expect(place).toBeEnabled())
    await user.click(place)

    await waitFor(() => expect(places).toHaveLength(1))
    expect(places[0]).toMatch(/.{8,}/)
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/store/checkout/preview'))).toBe(true)
  })

  it('shows only the helpers the checkout design keeps (CX2)', async () => {
    serveCheckout(
      { checkout: true },
      {
        'GET /store/builder/templates/checkout': ok(
          templatePayload('checkout', [
            elementNode('checkout_body', 'e_checkout', { summary_position: 'right', sticky_summary: true, show_steps: false, show_coupon: false, show_edit_cart: false, show_trust: true, trust_text: 'Paid safely, delivered fast.', notes_open: true, mobile_bar: false }),
          ]),
        ),
      },
    )
    renderRoutes(storefrontRoutes, '/checkout')

    expect(await screen.findByLabelText('Full name')).toBeInTheDocument()
    expect(screen.queryAllByTestId('checkout-step-number')).toHaveLength(0)
    expect(screen.getByRole('heading', { level: 2, name: 'Contact' })).toBeInTheDocument()
    // The note is open from the start: no "Add a note" link.
    expect(screen.getByLabelText('Notes for the delivery (optional)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add a note for the delivery (optional)' })).not.toBeInTheDocument()
    expect(screen.getByTestId('checkout-trust')).toHaveTextContent('Paid safely, delivered fast.')
    const summary = screen.getByTestId('order-summary')
    expect(within(summary).queryByTestId('summary-edit-cart')).not.toBeInTheDocument()
    await within(summary).findByTestId('summary-total')
    expect(within(summary).queryByRole('button', { name: 'Have a coupon code?' })).not.toBeInTheDocument()
  })

  it('falls back to the standard checkout when the template fails or lacks its main part', async () => {
    serveCheckout({ checkout: true }, { 'GET /store/builder/templates/checkout': fail(500, 'SERVER_ERROR') })
    const first = renderRoutes(storefrontRoutes, '/checkout')
    expect(await screen.findByRole('heading', { level: 1, name: 'Checkout' })).toBeInTheDocument()
    expect(screen.queryByTestId('builder-checkout')).toBeNull()
    first.unmount()

    serveCheckout({ checkout: true }, { 'GET /store/builder/templates/checkout': ok(templatePayload('checkout', [elementNode('heading', 'e_h', { text: 'No form here', level: 2 })])) })
    renderRoutes(storefrontRoutes, '/checkout')
    expect(await screen.findByRole('heading', { level: 1, name: 'Checkout' })).toBeInTheDocument()
    expect(screen.queryByText('No form here')).toBeNull()
  })

  it('draws the cart template with its layout (coupon box and continue link off)', async () => {
    serveCheckout(
      { cart: true },
      {
        'GET /store/builder/templates/cart': ok(
          templatePayload('cart', [elementNode('heading', 'e_h', { text: 'Your bag', level: 1 })], [elementNode('cart_body', 'e_cart', { summary_position: 'left', sticky_summary: false, show_coupon: false, show_continue: false })]),
        ),
      },
    )
    renderRoutes(storefrontRoutes, '/cart')
    expect(await screen.findByRole('heading', { level: 1, name: 'Your bag' })).toBeInTheDocument()
    const summary = await screen.findByRole('complementary', { name: 'Cart totals' })
    expect(summary).toHaveClass('lg:order-first')
    expect(summary).not.toHaveClass('lg:sticky')
    expect(within(summary).queryByRole('link', { name: 'Continue shopping' })).toBeNull()
    expect(within(summary).queryByPlaceholderText('Enter your code')).toBeNull()
    expect(within(summary).getByRole('link', { name: /checkout/i })).toBeInTheDocument()
    await waitFor(() => expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toContain('noindex'))
  })
})

describe('canvas samples of the cart and the checkout', () => {
  function mount() {
    vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    render(
      <QueryClientProvider client={createCanvasQueryClient()}>
        <MemoryRouter>
          <CanvasApp parent={window} origin={window.location.origin} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    return (data: ParentMessage) =>
      act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: window })))
  }

  it('draws a made-up cart and a disabled checkout without fetching anything', async () => {
    const fetchMock = mockApi({})
    const send = mount()
    const page = templatePayload('cart', [elementNode('cart_body', 'e_cart', { show_coupon: true })], [elementNode('checkout_body', 'e_checkout', {})])
    send({ type: 'init', bootstrap: bootstrapWith({}), locale: 'en' })
    send({ type: 'render', sections: page.sections, data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [] })

    const cart = await screen.findByTestId('builder-cart')
    expect(await within(cart).findAllByTestId('cart-line')).toHaveLength(3)
    const checkout = await screen.findByTestId('builder-checkout')
    const place = await within(checkout).findByRole('button', { name: /place order/i })
    expect(place).toBeDisabled()
    expect(within(checkout).getByLabelText('Full name')).toBeDisabled()
    // CX2: the helpers as the shopper will see them (the standard ones by default).
    expect(within(checkout).getAllByTestId('checkout-step-number').map((n) => n.textContent)).toEqual(['1', '2', '3', '4', '5'])
    expect(within(checkout).getByTestId('summary-edit-cart')).toBeInTheDocument()
    expect(within(checkout).getByTestId('sample-coupon')).toHaveTextContent('Have a coupon code?')
    expect(within(checkout).getByTestId('sample-notes-add')).toBeInTheDocument()
    expect(within(checkout).getByTestId('checkout-trust')).toHaveTextContent('Secure checkout.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('follows the checkout design’s helpers in the sample (CX2)', async () => {
    mockApi({})
    const send = mount()
    const page = templatePayload('checkout', [elementNode('checkout_body', 'e_checkout', { show_steps: false, show_coupon: false, show_edit_cart: false, show_trust: false, notes_open: true })])
    send({ type: 'init', bootstrap: bootstrapWith({}), locale: 'en' })
    send({ type: 'render', sections: page.sections, data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [] })

    const checkout = await screen.findByTestId('builder-checkout')
    await within(checkout).findByRole('button', { name: /place order/i })
    expect(within(checkout).queryAllByTestId('checkout-step-number')).toHaveLength(0)
    expect(within(checkout).queryByTestId('summary-edit-cart')).not.toBeInTheDocument()
    expect(within(checkout).queryByTestId('sample-coupon')).not.toBeInTheDocument()
    expect(within(checkout).queryByTestId('checkout-trust')).not.toBeInTheDocument()
    expect(within(checkout).getByTestId('sample-notes')).toBeInTheDocument()
  })
})
