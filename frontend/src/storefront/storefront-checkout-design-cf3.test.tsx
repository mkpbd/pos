import { act, configure, render, screen, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { CanvasApp } from './builder/canvas/canvas-app'
import { envelope, type ParentMessage } from './builder/canvas/protocol'
import { createCanvasQueryClient } from './builder/canvas/query-client'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import type { BuilderPage, Element } from './builder/types'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, cartFixture, cartLine, checkoutOptionsFixture, previewFixture, resetLocale } from './test-fixtures'
import type { StorefrontBootstrap } from './types'

/*
 * CF3: the checkout design's boxes (corners, shadow, colour), input boxes and field names inside
 * the boxes — on the live checkout and in the builder's canvas — and the canvas sample drawing the
 * fields as the store set them.
 */

vi.setConfig({ testTimeout: 20_000 })
configure({ asyncUtilTimeout: 4_000 })

afterEach(() => {
  resetLocale()
  localStorage.clear()
  sessionStorage.clear()
})

const ALL_OFF = { shop: false, category: false, brand: false, search: false, blog_post: false, order: false, not_found: false, cart: false, checkout: false }
const DESIGN = { card_radius: 'large', card_shadow: true, card_color: '#fff7ed', input_style: 'underline', label_style: 'inside' }

const bootstrapWith = (overrides: Partial<StorefrontBootstrap> = {}, checkoutTemplate = false): StorefrontBootstrap => ({
  ...bootstrapFixture(overrides),
  builder: { home: false, templates: { ...ALL_OFF, checkout: checkoutTemplate } },
})

const templatePayload = (...rows: Element[][]): BuilderPage => payloadOf(documentOf(...rows), { key: 'template:checkout', title: 'checkout' })

function mountCanvas() {
  vi.spyOn(window, 'postMessage').mockImplementation(() => {})
  render(
    <QueryClientProvider client={createCanvasQueryClient()}>
      <MemoryRouter>
        <CanvasApp parent={window} origin={window.location.origin} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: window })))
}

async function drawSample(bootstrap: StorefrontBootstrap, props: Record<string, unknown>) {
  mockApi({})
  const send = mountCanvas()
  const page = templatePayload([elementNode('checkout_body', 'e_checkout', props)])
  send({ type: 'init', bootstrap, locale: 'en' })
  send({ type: 'render', sections: page.sections, data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [] })
  const checkout = await screen.findByTestId('builder-checkout')
  await within(checkout).findByRole('button', { name: /place order/i })
  return checkout
}

describe('the canvas sample draws the store’s checkout fields (CF3)', () => {
  it('leaves out the fields switched off and shows the store’s names and own fields', async () => {
    const checkout = await drawSample(
      bootstrapWith({
        checkout: {
          email: 'hidden',
          phone_verification: 'off',
          division: 'hidden',
          postcode: 'hidden',
          area: 'text',
          notes: 'hidden',
          field_labels: { name: { en: 'Your name' }, address_line: { en: 'House and road' } },
          custom_fields: [{ key: 'cf_gift', label: 'Gift message', label_bn: null, type: 'textarea', required: false, options: [] }],
        },
      }),
      {},
    )
    expect(within(checkout).getByLabelText('Your name')).toBeDisabled()
    expect(within(checkout).getByLabelText('House and road')).toBeInTheDocument()
    expect(within(checkout).queryByLabelText(/e-mail/i)).not.toBeInTheDocument()
    expect(within(checkout).queryByLabelText(/Division/)).not.toBeInTheDocument()
    expect(within(checkout).queryByLabelText(/Postcode/)).not.toBeInTheDocument()
    expect(within(checkout).queryByTestId('sample-notes-add')).not.toBeInTheDocument()
    expect(within(within(checkout).getByTestId('sample-custom-fields')).getByLabelText('Gift message (optional)')).toBeInTheDocument()
    // Contact, address, delivery, payment, more details.
    expect(within(checkout).getAllByTestId('checkout-step-number').map((n) => n.textContent)).toEqual(['1', '2', '3', '4', '5'])
  })

  it('shows the optional fields the store asks for', async () => {
    const checkout = await drawSample(bootstrapWith({ checkout: { email: 'optional', phone_verification: 'off', division: 'required', postcode: 'optional', area: 'text', notes: 'optional' } }), {})
    expect(within(checkout).getByLabelText('E-mail (optional)')).toBeInTheDocument()
    expect(within(checkout).getByLabelText('Division')).toBeInTheDocument()
    expect(within(checkout).getByLabelText('Postcode (optional)')).toBeInTheDocument()
    expect(within(checkout).getByTestId('sample-notes-add')).toBeInTheDocument()
  })

  it('draws the design’s boxes, input boxes and names inside the boxes', async () => {
    const checkout = await drawSample(bootstrapWith(), DESIGN)
    const sample = within(checkout).getByTestId('checkout-sample')
    expect(sample.style.getPropertyValue('--checkout-card')).toBe('#fff7ed')
    expect(sample.className).toContain('[&_.sf-input]:border-b-2')
    const contact = within(checkout).getByTestId('sample-contact')
    expect(contact.className).toContain('rounded-3xl')
    expect(contact.className).toContain('shadow-md')
    expect(contact.className).toContain('bg-(--checkout-card)')
    // The name is read out, not shown above, and fills the empty box.
    const name = within(checkout).getByLabelText('Full name')
    expect(name).toHaveAttribute('placeholder', 'Full name')
    expect(within(contact).getByText('Full name', { selector: 'label' })).toHaveClass('sr-only')
  })

  it('keeps the boxes plain when the design has no boxes', async () => {
    const checkout = await drawSample(bootstrapWith(), { ...DESIGN, section_style: 'plain' })
    const contact = within(checkout).getByTestId('sample-contact')
    expect(contact.className).not.toContain('rounded-3xl')
    expect(contact.className).not.toContain('shadow-md')
    expect(contact.className).not.toContain('bg-(--checkout-card)')
  })
})

describe('the live checkout follows the design (CF3)', () => {
  it('puts the names inside the boxes, lists included, and draws the boxes', async () => {
    mockApi({
      'GET /store/bootstrap': ok(bootstrapWith({}, true)),
      'GET /store/account/me': ok(null),
      'GET /store/cart': ok(cartFixture([cartLine('l-1')])),
      'GET /store/wishlist': ok({ items: [] }),
      'GET /store/checkout/options': ok({ ...checkoutOptionsFixture(), signed_in: false }),
      'GET /store/account/addresses': ok([]),
      'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: null }]),
      'GET /store/geo/districts': ok([{ id: 47, division_id: 3, name: 'Dhaka', name_bn: null }]),
      'POST /store/checkout/preview': ok(previewFixture()),
      'GET /store/builder/templates/checkout': ok(templatePayload([elementNode('checkout_body', 'e_checkout', { summary_position: 'right', sticky_summary: true, ...DESIGN })])),
    })
    renderRoutes(storefrontRoutes, '/checkout')

    const name = await screen.findByLabelText('Full name')
    expect(name).toHaveAttribute('placeholder', 'Full name')
    expect(screen.getByText('Full name', { selector: 'label' })).toHaveClass('sr-only')
    // A list names itself in its empty choice.
    const district = screen.getByLabelText('District')
    expect(within(district).getAllByRole('option')[0]).toHaveTextContent('District')
    const page = screen.getByTestId('checkout-page')
    expect(page.style.getPropertyValue('--checkout-card')).toBe('#fff7ed')
    expect(page.className).toContain('[&_.sf-input]:border-b-2')
    expect(name.className).toContain('sf-input')
  })
})
