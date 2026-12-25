import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { elementPropProblems } from './builder/prop-problems'
import { elementMeta, isAllowedIn, isAllowedInTemplate, isTranslatableKey } from './builder/registry'
import { CART_PART_TYPES, type CartPartType } from './builder/templates/cart-parts'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import type { Element } from './builder/types'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, cartFixture, cartLine, resetLocale } from './test-fixtures'
import type { Cart, StorefrontBootstrap } from './types'

/* CP1: the cart page made of its own parts — each drawn from the shopper's own cart, in the design's words. */

afterEach(() => resetLocale())

const TEMPLATES = { shop: false, category: false, brand: false, search: false, blog_post: false, order: false, not_found: false, cart: true, checkout: false }
const bootstrap = (): StorefrontBootstrap => ({ ...bootstrapFixture(), builder: { home: false, templates: TEMPLATES } })
const template = (...elements: Element[]) => payloadOf(documentOf(elements), { key: 'template:cart', title: 'cart' })
const part = (type: CartPartType, props: Record<string, unknown> = {}) => elementNode(type, `e_${type}`, props)
const all = () => CART_PART_TYPES.map((type) => part(type))

function open(cart: Cart, elements: Element[]) {
  mockApi({ 'GET /store/bootstrap': ok(bootstrap()), 'GET /store/cart': ok(cart), 'GET /store/builder/templates/cart': ok(template(...elements)) })
  renderRoutes(storefrontRoutes, '/cart')
}

describe('the parts’ rules', () => {
  it('registers them for the cart page only, with defaults that pass', () => {
    for (const type of CART_PART_TYPES) {
      expect(elementPropProblems(type, elementMeta(type)!.props), type).toEqual([])
      expect([isAllowedInTemplate(type, 'cart'), isAllowedInTemplate(type, 'checkout'), isAllowedInTemplate(type, 'order'), isAllowedIn(type, 'page')], type).toEqual([true, false, false, false])
    }
    expect(isTranslatableKey('cart_checkout', 'label')).toBe(true)
    expect(isTranslatableKey('cart_totals', 'title')).toBe(true)
  })

  it('checks the props like the server', () => {
    expect(elementPropProblems('cart_totals', { title: 'x'.repeat(81), show_title: 'yes', box: 'glass' }).map((problem) => problem.path).sort()).toEqual(['box', 'show_title', 'title'])
    expect(elementPropProblems('cart_items', { ...elementMeta('cart_items')!.props, empty_text: 'x'.repeat(121) }).map((problem) => problem.path)).toEqual(['empty_text'])
  })
})

describe('a cart page made of parts', () => {
  it('draws the shopper’s cart: products, total and the way to the checkout, in the design’s words', async () => {
    const cart = cartFixture([cartLine('l1')])
    open(cart, [part('cart_items'), part('cart_coupon'), part('cart_totals', { title: 'Your total' }), part('cart_checkout', { label: 'Order now', continue_label: 'Keep looking' })])
    const items = await screen.findByTestId('builder-cart-items')
    expect(within(items).getAllByTestId('cart-line')).toHaveLength(1)
    const totals = screen.getByTestId('builder-cart-totals')
    expect(within(totals).getByRole('heading', { name: 'Your total' })).toBeInTheDocument()
    expect(within(totals).getByTestId('cart-totals')).toBeInTheDocument()
    const checkout = screen.getByTestId('builder-cart-checkout')
    expect(within(checkout).getByRole('link', { name: 'Order now' })).toHaveAttribute('href', '/checkout')
    expect(within(checkout).getByRole('link', { name: 'Keep looking' })).toHaveAttribute('href', '/shop')
    expect(screen.getByTestId('builder-cart-coupon')).toBeInTheDocument()
    // No free delivery offer on this cart: the progress part would draw nothing.
    expect(screen.queryByTestId('builder-cart-progress')).toBeNull()
    expect(screen.queryByTestId('cart-page')).toBeNull()
  })

  it('shows the free delivery progress when the cart has one, and leaves “Continue shopping” out when asked', async () => {
    open(cartFixture([cartLine('l1')], { free_delivery: { zones: [], free_over: '2000.00', remaining: '500.00', percent: 75 } }), [part('cart_items', { show_count: false }), part('cart_progress'), part('cart_checkout', { show_continue: false })])
    expect(within(await screen.findByTestId('builder-cart-progress')).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75')
    expect(within(screen.getByTestId('builder-cart-checkout')).getAllByRole('link')).toHaveLength(1)
  })

  it('says an empty cart is empty once, in the design’s words, and draws nothing else', async () => {
    open(cartFixture(), [part('cart_items', { empty_text: 'Nothing here yet', empty_button: 'See the shop' }), part('cart_coupon'), part('cart_totals'), part('cart_checkout')])
    expect(await screen.findByText('Nothing here yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See the shop' })).toHaveAttribute('href', '/shop')
    for (const id of ['builder-cart-coupon', 'builder-cart-totals', 'builder-cart-checkout']) expect(screen.queryByTestId(id), id).toBeNull()
  })

  it('falls back to the standard cart page when the design can’t take the shopper on to the checkout', async () => {
    open(cartFixture([cartLine('l1')]), [part('cart_items'), part('cart_totals')])
    expect(await screen.findByTestId('cart-page')).toBeInTheDocument()
    expect(screen.queryByTestId('builder-cart-items')).toBeNull()
  })

  it('draws every part of a full design', async () => {
    open(cartFixture([cartLine('l1')], { free_delivery: { zones: [], free_over: '2000.00', remaining: '0.00', percent: 100 } }), all())
    await screen.findByTestId('builder-cart-items')
    for (const id of ['builder-cart-progress', 'builder-cart-coupon', 'builder-cart-totals', 'builder-cart-checkout']) expect(screen.getByTestId(id), id).toBeInTheDocument()
  })
})
