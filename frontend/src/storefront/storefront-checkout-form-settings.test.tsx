import { configure, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { storefrontRoutes } from './routes'
import { saveCheckoutDraft } from './checkout/draft'
import { bootstrapFixture, cartFixture, cartLine, checkoutOptionsFixture, orderFixture, previewFixture, shippingMethodFixture } from './test-fixtures'
import type { CheckoutFieldLabels, CheckoutOptions } from './types'

/*
 * CF2: the store names the standard checkout fields its own way (Settings → Checkout or the page
 * builder) and can leave the delivery note out.
 */

vi.setConfig({ testTimeout: 25_000 })
configure({ asyncUtilTimeout: 4_000 })

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

type Body = Record<string, unknown>
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body ?? 'null')) as Body
const created = (data: unknown) => ({ status: 201, body: { success: true, data, meta: { request_id: 't' } } })
const home = shippingMethodFixture('sm-home')

function serve(options: { field_labels?: CheckoutFieldLabels; notes_field?: CheckoutOptions['notes_field'] }) {
  const places: Body[] = []
  mockApi({
    'GET /store/bootstrap': ok(bootstrapFixture({ checkout: { email: 'optional', phone_verification: 'off', division: 'hidden', postcode: 'optional', area: 'text' } })),
    'GET /store/account/me': ok(null),
    'GET /store/cart': ok(cartFixture([cartLine('l-1')])),
    'GET /store/wishlist': ok({ items: [] }),
    'GET /store/checkout/options': ok({ ...checkoutOptionsFixture({ email_field: 'optional' }), signed_in: false, ...options }),
    'GET /store/account/addresses': ok([]),
    'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: null }]),
    'GET /store/geo/districts': ok([{ id: 47, division_id: 3, name: 'Dhaka', name_bn: null }]),
    'POST /store/checkout/preview': (init) =>
      ok(bodyOf(init).address !== undefined ? previewFixture({ shipping_methods: [home], shipping_method_id: 'sm-home', shipping_total: '60.00', total: '960.00' }) : previewFixture()),
    'POST /store/checkout': (init) => {
      places.push(bodyOf(init))
      return created({ order: orderFixture(), access_token: 'tok' })
    },
  })
  return { places }
}

describe('checkout field names and the delivery note (CF2)', () => {
  it('uses the store’s names, marking its optional fields, and keeps the standard ones elsewhere', async () => {
    serve({ field_labels: { name: { en: 'Your name' }, email: { en: 'Mail' }, postcode: { en: 'ZIP' }, address_line: { en: 'House and road', bn: 'বাড়ি ও রাস্তা' } } })
    renderRoutes(storefrontRoutes, '/checkout')

    expect(await screen.findByLabelText('Your name')).toBeInTheDocument()
    expect(screen.getByLabelText('Mail (optional)')).toBeInTheDocument()
    expect(screen.getByLabelText('ZIP (optional)')).toBeInTheDocument()
    expect(screen.getByLabelText('House and road')).toBeInTheDocument()
    // Not renamed: the standard names.
    expect(screen.getByRole('textbox', { name: 'Mobile number' })).toBeInTheDocument()
    expect(screen.getByLabelText('District')).toBeInTheDocument()
    expect(screen.queryByLabelText('Full name')).not.toBeInTheDocument()
  })

  it('leaves the note out when the store hides it, even one kept in a draft', async () => {
    saveCheckoutDraft('guest', { notes: 'Ring twice' }, false)
    const { places } = serve({ notes_field: 'hidden' })
    const { router } = renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Full name'), 'Karim Uddin')
    expect(screen.queryByRole('heading', { name: /Order notes/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add a note/ })).not.toBeInTheDocument()

    await user.type(screen.getByRole('textbox', { name: 'Mobile number' }), '01811223344')
    await waitFor(() => expect(screen.getByLabelText('District')).toBeEnabled())
    await user.selectOptions(screen.getByLabelText('District'), '47')
    await user.type(screen.getByRole('textbox', { name: 'Area / thana' }), 'Mirpur')
    await user.type(screen.getByLabelText('Street address'), 'Road 3, House 9')
    await waitFor(async () => expect(await screen.findByRole('radio', { name: /Home delivery/ })).toBeChecked())
    await user.click(screen.getByRole('radio', { name: /Cash on delivery/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /place order/i })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: /place order/i }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/order/WEB-000001'))
    expect(places).toHaveLength(1)
    expect(places[0]).not.toHaveProperty('notes')
  })

  it('asks for the note as before when the store keeps it', async () => {
    serve({ notes_field: 'optional', field_labels: { notes: { en: 'Instructions for the rider' } } })
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Add a note/ }))
    expect(screen.getByLabelText('Instructions for the rider')).toBeInTheDocument()
  })

  it('shows the server’s reference when the checkout cannot be loaded', async () => {
    mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture()),
      'GET /store/account/me': ok(null),
      'GET /store/cart': ok(cartFixture([cartLine('l-1')])),
      'GET /store/wishlist': ok({ items: [] }),
      'GET /store/checkout/options': fail(500, 'SERVER_ERROR', 'Something went wrong'),
    })
    renderRoutes(storefrontRoutes, '/checkout')
    expect(await screen.findByRole('heading', { name: 'The checkout could not be loaded' })).toBeInTheDocument()
    expect(screen.getByTestId('checkout-load-reference')).toHaveTextContent('Reference: test')
  })
})
