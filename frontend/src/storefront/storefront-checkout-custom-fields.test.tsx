import { configure, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { storefrontRoutes } from './routes'
import { customFieldIssue, formFieldFor, initialCheckoutValues, toPlaceInput } from './checkout/schema'
import { readCheckoutDraft, saveCheckoutDraft, withDraft } from './checkout/draft'
import { bootstrapFixture, cartFixture, cartLine, checkoutOptionsFixture, orderFixture, previewFixture, shippingMethodFixture } from './test-fixtures'
import type { CheckoutCustomField } from './types'

/*
 * CF1: the store's own checkout fields — shown in "More details", required or optional, checked
 * before the order is sent and sent as `custom_fields`.
 */

vi.setConfig({ testTimeout: 25_000 })
configure({ asyncUtilTimeout: 4_000 })

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

const SLOT: CheckoutCustomField = { key: 'cf_slot', label: 'Delivery time', label_bn: 'ডেলিভারির সময়', type: 'select', required: true, options: ['Morning', 'Evening'] }
const GIFT: CheckoutCustomField = { key: 'cf_gift', label: 'Gift message', label_bn: null, type: 'textarea', required: false, options: [] }
const FLOOR: CheckoutCustomField = { key: 'cf_floor', label: 'Floor', label_bn: null, type: 'number', required: false, options: [] }
const FIELDS = [SLOT, GIFT, FLOOR]

type Body = Record<string, unknown>
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body ?? 'null')) as Body
const created = (data: unknown) => ({ status: 201, body: { success: true, data, meta: { request_id: 't' } } })
const home = shippingMethodFixture('sm-home')

function serve(fields: CheckoutCustomField[], place: (body: Body) => ReturnType<typeof fail> = () => created({ order: orderFixture(), access_token: 'tok' })) {
  const places: Body[] = []
  mockApi({
    'GET /store/bootstrap': ok(bootstrapFixture({ checkout: { email: 'hidden', phone_verification: 'off', division: 'hidden', postcode: 'hidden', area: 'text' } })),
    'GET /store/account/me': ok(null),
    'GET /store/cart': ok(cartFixture([cartLine('l-1')])),
    'GET /store/wishlist': ok({ items: [] }),
    'GET /store/checkout/options': ok({ ...checkoutOptionsFixture({ email_field: 'hidden' }), signed_in: false, custom_fields: fields }),
    'GET /store/account/addresses': ok([]),
    'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: null }]),
    'GET /store/geo/districts': ok([{ id: 47, division_id: 3, name: 'Dhaka', name_bn: null }]),
    'POST /store/checkout/preview': (init) =>
      ok(bodyOf(init).address !== undefined ? previewFixture({ shipping_methods: [home], shipping_method_id: 'sm-home', shipping_total: '60.00', total: '960.00' }) : previewFixture()),
    'POST /store/checkout': (init) => {
      const body = bodyOf(init)
      places.push(body)
      return place(body)
    },
  })
  return { places }
}

const placeButton = () => screen.getByRole('button', { name: /place order/i })

async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Full name'), 'Karim Uddin')
  await user.type(screen.getByRole('textbox', { name: 'Mobile number' }), '01811223344')
  await waitFor(() => expect(screen.getByLabelText('District')).toBeEnabled())
  await user.selectOptions(screen.getByLabelText('District'), '47')
  await user.type(screen.getByRole('textbox', { name: 'Area / thana' }), 'Mirpur')
  await user.type(screen.getByLabelText('Street address'), 'Road 3, House 9')
  await waitFor(async () => expect(await screen.findByRole('radio', { name: /Home delivery/ })).toBeChecked())
  await user.click(screen.getByRole('radio', { name: /Cash on delivery/ }))
  await waitFor(() => expect(placeButton()).toBeEnabled())
}

describe('the store’s own checkout fields (CF1)', () => {
  it('shows them, checks required and typed answers, and sends the filled ones', async () => {
    const { places } = serve(FIELDS)
    const { router } = renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()
    await fillForm(user)

    expect(screen.getByRole('heading', { name: /More details/ })).toBeInTheDocument()
    const slot = screen.getByLabelText('Delivery time')
    expect(slot).toHaveAttribute('aria-required', 'true')
    expect(screen.getByLabelText('Gift message (optional)')).toBeInTheDocument()
    const floor = screen.getByLabelText('Floor (optional)')

    await user.type(floor, 'third')
    await user.click(placeButton())
    expect(await screen.findByText('Please choose one.')).toBeInTheDocument()
    expect(screen.getByText('Please enter a number.')).toBeInTheDocument()
    expect(slot).toHaveAttribute('aria-invalid', 'true')
    expect(places).toHaveLength(0)

    await user.selectOptions(slot, 'Evening')
    await user.clear(floor)
    await user.type(floor, '3')
    await user.click(placeButton())
    await waitFor(() => expect(router.state.location.pathname).toBe('/order/WEB-000001'))
    expect(places).toHaveLength(1)
    // The empty optional field is left out.
    expect(places[0]!.custom_fields).toEqual({ cf_slot: 'Evening', cf_floor: '3' })
  })

  it('puts the server’s error for one of the fields on that field', async () => {
    serve([GIFT], () => fail(422, 'VALIDATION_FAILED', 'Invalid', { 'custom_fields.cf_gift': ['Use at most 1000 characters.'] }))
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()
    await fillForm(user)
    await user.type(screen.getByLabelText('Gift message (optional)'), 'Happy birthday')
    await user.click(placeButton())
    expect(await screen.findByText('Use at most 1000 characters.')).toBeInTheDocument()
    expect(screen.getByLabelText('Gift message (optional)')).toHaveAttribute('aria-invalid', 'true')
  })

  it('shows no extra section and sends nothing extra when the store has no fields', async () => {
    const { places } = serve([])
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()
    await fillForm(user)
    expect(screen.queryByTestId('checkout-custom-fields')).not.toBeInTheDocument()
    await user.click(placeButton())
    await waitFor(() => expect(places).toHaveLength(1))
    expect(places[0]).not.toHaveProperty('custom_fields')
  })
})

describe('custom field helpers (CF1)', () => {
  it('checks an answer against its field', () => {
    expect(customFieldIssue(SLOT, '')).toBe('checkout.validation.choose')
    expect(customFieldIssue(SLOT, 'Night')).toBe('checkout.validation.choose')
    expect(customFieldIssue(SLOT, 'Morning')).toBeNull()
    expect(customFieldIssue({ ...GIFT, required: true }, '  ')).toBe('checkout.validation.fieldRequired')
    expect(customFieldIssue(GIFT, 'x'.repeat(1001))).toBe('checkout.validation.max1000')
    expect(customFieldIssue(FLOOR, '-2.5')).toBeNull()
    expect(customFieldIssue(FLOOR, '2,5')).toBe('checkout.validation.number')
    expect(customFieldIssue({ ...FLOOR, type: 'date' }, '2026-12-23')).toBeNull()
    expect(customFieldIssue({ ...FLOOR, type: 'date' }, '23/12/2026')).toBe('checkout.validation.date')
  })

  it('maps server keys and sends only the store’s fields', () => {
    expect(formFieldFor('custom_fields.cf_gift')).toBe('custom_fields.cf_gift')
    expect(formFieldFor('custom_fields.Bad-Key')).toBeNull()
    const values = { ...initialCheckoutValues(null, []), custom_fields: { cf_slot: ' Evening ', cf_gift: '', stale: 'x' } }
    expect(toPlaceInput(values, '1.00', { signedIn: false, customFields: FIELDS }).custom_fields).toEqual({ cf_slot: 'Evening' })
    expect(toPlaceInput(values, '1.00', { signedIn: false })).not.toHaveProperty('custom_fields')
  })

  it('keeps the answers in the tab’s draft', () => {
    const values = { ...initialCheckoutValues(null, []), name: 'Rina', custom_fields: { cf_slot: 'Evening', cf_gift: '' } }
    saveCheckoutDraft('guest', values, false)
    const draft = readCheckoutDraft('guest')
    expect(draft?.custom_fields).toEqual({ cf_slot: 'Evening' })
    expect(withDraft(initialCheckoutValues(null, []), draft, [], 'new').custom_fields).toEqual({ cf_slot: 'Evening' })
  })
})
