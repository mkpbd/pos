import { configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { storefrontRoutes } from './routes'
import { checkoutSchemaFor, initialCheckoutValues, toPlaceInput, type CheckoutValues } from './checkout/schema'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import type { BuilderPage, OrderFormData } from './builder/types'
import {
  addressFixture,
  bootstrapFixture,
  cartFixture,
  cartLine,
  checkoutOptionsFixture,
  customerFixture,
  orderFixture,
  previewFixture,
  productDetail,
  shippingMethodFixture,
} from './test-fixtures'
import type { CustomerAddress, StorefrontBootstrap } from './types'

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

const THANAS = [
  { id: 1, name: 'Dhanmondi', name_bn: 'ধানমন্ডি' },
  { id: 2, name: 'Mirpur', name_bn: 'মিরপুর' },
]

describe('account address book with the store address fields (TH1)', () => {
  it('saves an address without a division, with a listed thana, and keeps a hidden postcode as it was', async () => {
    let list: CustomerAddress[] = [addressFixture('a-1', { postcode: '1209', area: 'Shankar' })]
    const sent: { method: string; body: Body }[] = []
    mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture({ checkout: { email: 'optional', phone_verification: 'off', division: 'optional', postcode: 'hidden', area: 'list' } })),
      'GET /store/homepage': ok({ sections: [], preview: false }),
      'GET /store/account/me': ok(customerFixture()),
      'GET /store/cart': ok(cartFixture()),
      'GET /store/wishlist': ok({ items: [] }),
      'GET /store/account/addresses': () => ok(list),
      'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: null }]),
      'GET /store/geo/districts': ok([
        { id: 47, division_id: 3, name: 'Dhaka', name_bn: null },
        { id: 60, division_id: 7, name: 'Sylhet', name_bn: null },
      ]),
      'GET /store/geo/thanas': ok(THANAS),
      'POST /store/account/addresses': (init) => {
        sent.push({ method: 'POST', body: bodyOf(init) })
        list = [...list, addressFixture('a-2', { label: 'Office', is_default_shipping: false, is_default_billing: false })]
        return created(list.at(-1))
      },
      'PATCH /store/account/addresses/a-1': (init) => {
        sent.push({ method: 'PATCH', body: bodyOf(init) })
        return ok(list[0])
      },
    })
    renderRoutes(storefrontRoutes, '/account/addresses')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Add address' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add an address' })
    expect(within(dialog).getByLabelText('Division (optional)')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText(/Postcode/)).not.toBeInTheDocument()
    await waitFor(() => expect(within(dialog).getByLabelText('District')).toBeEnabled())
    await user.selectOptions(within(dialog).getByLabelText('District'), '47')
    await user.selectOptions(await within(dialog).findByLabelText('Thana / upazila'), 'Dhanmondi')
    await user.type(within(dialog).getByLabelText('Recipient name'), 'Rina Akter')
    await user.type(within(dialog).getByLabelText('Mobile number'), '01812345678')
    await user.type(within(dialog).getByLabelText('Street address'), 'Road 3, House 9')
    await user.click(within(dialog).getByRole('button', { name: 'Add address' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]!.body).toMatchObject({ district_id: 47, area: 'Dhanmondi' })
    expect(sent[0]!.body).not.toHaveProperty('division_id')
    expect(sent[0]!.body).not.toHaveProperty('postcode')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    // Editing: a saved area that is not listed shows as typed under "Other".
    await user.click(screen.getByRole('button', { name: /^Edit Home/ }))
    const edit = await screen.findByRole('dialog', { name: 'Edit address' })
    await waitFor(() => expect(within(edit).getByLabelText('Thana / upazila')).toHaveValue('__other'))
    expect(within(edit).getByRole('textbox', { name: 'Area / thana' })).toHaveValue('Shankar')
    await user.click(within(edit).getByRole('button', { name: 'Save address' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1]!.body).not.toHaveProperty('postcode')
    expect(sent[1]!.body).toMatchObject({ division_id: 3, district_id: 47, area: 'Shankar' })
  })
})

const PRODUCT_ID = '0199a5c1-0000-7000-8000-00000000a001'

function landingPage(): BuilderPage {
  const data: OrderFormData = {
    product: productDetail({ id: PRODUCT_ID }),
    upsell: null,
    payment_methods: [{ code: 'cod', display_name: 'Cash on delivery' }],
    cod_enabled: true,
    guest_checkout: true,
    checkout_available: true,
    shipping: { methods: [home], districts: { '47': ['sm-home'] } },
  }
  const doc = documentOf([elementNode('order_form', 'e_order', { product_id: PRODUCT_ID })])
  return payloadOf(doc, { key: 'landing:eid-sale', title: 'Eid sale', source: 'published', data: { e_order: data } })
}

describe('landing-page order form with the store address fields (TH1)', () => {
  it('places an order without a division, with a thana from the list', async () => {
    const places: Body[] = []
    mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture({ checkout: { email: 'optional', phone_verification: 'off', division: 'optional', postcode: 'optional', area: 'list' } })),
      'GET /store/account/me': ok(null),
      'GET /store/cart': ok(cartFixture()),
      'GET /store/wishlist': ok({ items: [] }),
      'GET /store/builder/popups': ok({ popups: [], never_on: [] }),
      'GET /store/builder/pages/eid-sale': ok(landingPage()),
      'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: null }]),
      'GET /store/geo/districts': ok([{ id: 47, division_id: 3, name: 'Dhaka', name_bn: null }]),
      'GET /store/geo/thanas': ok(THANAS),
      'POST /store/checkout/direct/preview': (init) => {
        const served = bodyOf(init).address !== undefined
        return ok(previewFixture({ lines: [cartLine('l-0', { variant_id: 'v-red-m', quantity: '1', unit_price: '450.00', line_total: '450.00' })], subtotal: '450.00', shipping_methods: served ? [home] : [], shipping_method_id: served ? 'sm-home' : null, shipping_total: served ? '60.00' : '0.00', total: served ? '510.00' : '450.00', payment_method: 'cod' }))
      },
      'POST /store/visits': ok({ recorded: true }),
      'POST /store/checkout/direct': (init) => {
        places.push(bodyOf(init))
        return created({ order: orderFixture({ number: 'WEB-000777', total: '510.00' }), access_token: 'tok', order_url: '/order/WEB-000777?token=tok' })
      },
    })
    renderRoutes(storefrontRoutes, '/p/eid-sale')
    const user = userEvent.setup()

    const form = await screen.findByRole('form', { name: 'Order now' })
    await user.type(within(form).getByRole('textbox', { name: /^Your name/ }), 'Karim Uddin')
    await user.type(within(form).getByRole('textbox', { name: /^Mobile number/ }), '01811223344')
    expect(within(form).getByRole('combobox', { name: 'Division (optional)' })).toBeInTheDocument()
    await waitFor(() => expect(within(form).getByRole('combobox', { name: /^District/ })).toBeEnabled())
    await user.selectOptions(within(form).getByRole('combobox', { name: /^District/ }), '47')
    await user.selectOptions(await within(form).findByRole('combobox', { name: 'Thana / upazila' }), 'Mirpur')
    await user.type(within(form).getByRole('textbox', { name: /^Full address/ }), 'Road 3, House 9')
    await waitFor(() => expect(within(form).getByRole('radio', { name: /Home delivery/ })).toBeChecked())
    await waitFor(() => expect(within(form).getByTestId('summary-total')).toHaveTextContent('৳510.00'))
    await user.click(within(form).getByRole('button', { name: 'Confirm order' }))
    expect(await screen.findByTestId('order-form-thanks')).toHaveTextContent('WEB-000777')
    expect(places[0]!.address).toMatchObject({ district_id: 47, area: 'Mirpur' })
    expect(places[0]!.address).not.toHaveProperty('division_id')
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
