import { configure, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { storefrontRoutes } from './routes'
import { checkoutSchemaFor, initialCheckoutValues, toPlaceInput, type CheckoutValues } from './checkout/schema'
import {
  bootstrapFixture,
  cartFixture,
  cartLine,
  checkoutOptionsFixture,
  orderFixture,
  previewFixture,
  shippingMethodFixture,
} from './test-fixtures'
import type { StorefrontBootstrap } from './types'

/*
 * TH1: the store decides the checkout's address fields — division required / optional / hidden,
 * the thana chosen from the district's list (or typed), the postcode asked or hidden.
 */

vi.setConfig({ testTimeout: 25_000 })
configure({ asyncUtilTimeout: 4_000 })

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

type Body = Record<string, unknown> & { address?: Record<string, unknown> }

const bodyOf = (init: RequestInit) => JSON.parse(String(init.body ?? 'null')) as Body
const created = (data: unknown) => ({ status: 201, body: { success: true, data, meta: { request_id: 't' } } })
const home = shippingMethodFixture('sm-home')

function serve(checkout: NonNullable<StorefrontBootstrap['checkout']>) {
  const places: Body[] = []
  const thanaRequests: string[] = []
  mockApi({
    'GET /store/bootstrap': ok(bootstrapFixture({ checkout })),
    'GET /store/account/me': ok(null),
    'GET /store/cart': ok(cartFixture([cartLine('l-1')])),
    'GET /store/wishlist': ok({ items: [] }),
    'GET /store/checkout/options': ok({ ...checkoutOptionsFixture({ email_field: checkout.email }), signed_in: false }),
    'GET /store/account/addresses': ok([]),
    'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: null }]),
    'GET /store/geo/districts': ok([
      { id: 47, division_id: 3, name: 'Dhaka', name_bn: null },
      { id: 60, division_id: 7, name: 'Sylhet', name_bn: null },
    ]),
    'GET /store/geo/thanas': (_init, url) => {
      thanaRequests.push(String(url))
      return ok([
        { id: 1, name: 'Dhanmondi', name_bn: 'ধানমন্ডি' },
        { id: 2, name: 'Mirpur', name_bn: 'মিরপুর' },
      ])
    },
    'POST /store/checkout/preview': (init) => {
      const body = bodyOf(init)
      return ok(body.address?.district_id !== undefined
        ? previewFixture({ shipping_methods: [home], shipping_method_id: 'sm-home', shipping_total: '60.00', total: '960.00' })
        : previewFixture())
    },
    'POST /store/checkout': (init) => {
      places.push(bodyOf(init))
      return created({ order: orderFixture(), access_token: 'tok' })
    },
  })
  return { places, thanaRequests }
}

const placeButton = () => screen.getByRole('button', { name: /place order/i })

async function chooseDeliveryAndPlace(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(async () => expect(await screen.findByRole('radio', { name: /Home delivery/ })).toBeChecked())
  await user.click(screen.getByRole('radio', { name: /Cash on delivery/ }))
  await waitFor(() => expect(placeButton()).toBeEnabled())
  await user.click(placeButton())
}

describe('checkout address fields (TH1)', () => {
  it('lets the shopper skip the division, pick a thana of the district and leaves the hidden postcode out', async () => {
    const { places } = serve({ email: 'hidden', phone_verification: 'off', division: 'optional', postcode: 'hidden', area: 'list' })
    const { router } = renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Full name'), 'Karim Uddin')
    await user.type(screen.getByRole('textbox', { name: 'Mobile number' }), '01811-223344')
    expect(screen.getByLabelText('Division (optional)')).toBeInTheDocument()
    expect(screen.queryByLabelText('Postcode (optional)')).not.toBeInTheDocument()
    // Every district can be chosen without a division.
    await waitFor(() => expect(screen.getByLabelText('District')).toBeEnabled())
    await user.selectOptions(screen.getByLabelText('District'), '47')

    const thana = await screen.findByLabelText('Thana / upazila')
    expect(await screen.findByRole('option', { name: 'Mirpur (মিরপুর)' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Area / thana' })).not.toBeInTheDocument()
    await user.selectOptions(thana, 'Mirpur')
    await user.type(screen.getByLabelText('Street address'), 'Road 3, House 9')

    await chooseDeliveryAndPlace(user)
    await waitFor(() => expect(router.state.location.pathname).toBe('/order/WEB-000001'))
    expect(places).toHaveLength(1)
    const address = places[0]!.address!
    expect(address.district_id).toBe(47)
    expect(address.area).toBe('Mirpur')
    expect(address).not.toHaveProperty('division_id')
    expect(address).not.toHaveProperty('postcode')
  })

  it('takes a typed area through "Other" and shows no division when it is hidden', async () => {
    const { places } = serve({ email: 'hidden', phone_verification: 'off', division: 'hidden', postcode: 'optional', area: 'list' })
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Full name'), 'Karim Uddin')
    await user.type(screen.getByRole('textbox', { name: 'Mobile number' }), '01811-223344')
    expect(screen.queryByLabelText(/^Division/)).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('District')).toBeEnabled())
    await user.selectOptions(screen.getByLabelText('District'), '47')
    await user.selectOptions(await screen.findByLabelText('Thana / upazila'), 'Other (type it)')
    await user.type(screen.getByRole('textbox', { name: 'Area / thana' }), 'Uttara Sector 7')
    await user.type(screen.getByLabelText('Postcode (optional)'), '1230')
    await user.type(screen.getByLabelText('Street address'), 'Road 3, House 9')

    await chooseDeliveryAndPlace(user)
    await waitFor(() => expect(places).toHaveLength(1))
    expect(places[0]!.address).toMatchObject({ district_id: 47, area: 'Uttara Sector 7', postcode: '1230' })
    expect(places[0]!.address).not.toHaveProperty('division_id')
  })

  it('keeps the old form — division first, area typed — when the server sends no address settings', async () => {
    const { thanaRequests } = serve({ email: 'hidden', phone_verification: 'off' })
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()

    const division = await screen.findByLabelText('Division')
    await waitFor(() => expect(division).toHaveTextContent('Dhaka'))
    await user.selectOptions(division, '3')
    await waitFor(() => expect(screen.getByLabelText('District')).toBeEnabled())
    await user.selectOptions(screen.getByLabelText('District'), '47')
    expect(screen.getByRole('textbox', { name: 'Area / thana' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Thana / upazila')).not.toBeInTheDocument()
    expect(thanaRequests).toEqual([])
  })
})

describe('checkout address rules (pure)', () => {
  const values = (patch: Partial<CheckoutValues> = {}): CheckoutValues => ({
    ...initialCheckoutValues(null, undefined),
    name: 'Karim',
    phone: '01811-223344',
    recipient_name: 'Karim',
    address_phone: '01811223344',
    division_id: '',
    district_id: '47',
    area: 'Mirpur',
    postcode: '12',
    address_line: 'Road 3',
    shipping_method_id: 'sm-home',
    payment_method: 'cod',
    ...patch,
  })

  it('asks for the division only when required and checks the postcode only when shown', () => {
    expect(checkoutSchemaFor('hidden', { division: 'required' }).safeParse(values()).success).toBe(false)
    expect(checkoutSchemaFor('hidden', { division: 'optional', postcode: 'optional' }).safeParse(values()).success).toBe(false)
    expect(checkoutSchemaFor('hidden', { division: 'optional', postcode: 'hidden' }).safeParse(values()).success).toBe(true)
    expect(checkoutSchemaFor('hidden', { division: 'hidden', postcode: 'hidden' }).safeParse(values()).success).toBe(true)
  })

  it('sends no division when none was chosen and no postcode when it is hidden', () => {
    const input = toPlaceInput(values(), '960.00', { signedIn: false, emailMode: 'hidden', postcode: 'hidden' })
    expect(input.address).not.toHaveProperty('division_id')
    expect(input.address).not.toHaveProperty('postcode')
  })
})
