import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { CanvasApp } from './builder/canvas/canvas-app'
import { envelope, type ParentMessage } from './builder/canvas/protocol'
import { createCanvasQueryClient } from './builder/canvas/query-client'
import { checkoutDesignOf, CHECKOUT_REQUIRED_PARTS, readOwnField, readPartFields } from './builder/templates/checkout-parts'
import { documentOf, elementNode, payloadOf } from './builder/test-payload'
import type { BuilderPage, Element } from './builder/types'
import { ownFieldAnswers, ownFieldError, ownFieldValues } from './checkout/own-fields'
import { storefrontRoutes } from './routes'
import { bootstrapFixture, cartFixture, cartLine, checkoutOptionsFixture, orderFixture, previewFixture, resetLocale, shippingMethodFixture } from './test-fixtures'
import type { StorefrontBootstrap } from './types'

/*
 * CB1–CB3: a checkout design made of parts — each part placed on its own around one checkout form
 * (same totals, checks and order request), the order, words and widths of its fields, and the
 * store's own inputs, sent with the order as `checkout_design`.
 */

vi.setConfig({ testTimeout: 25_000 })
configure({ asyncUtilTimeout: 4_000 })

afterEach(() => {
  resetLocale()
  localStorage.clear()
  sessionStorage.clear()
})

type Body = Record<string, unknown>
const bodyOf = (init: RequestInit) => JSON.parse(String(init.body ?? 'null')) as Body
const created = (data: unknown) => ({ status: 201, body: { success: true, data, meta: { request_id: 't' } } })
const home = shippingMethodFixture('sm-home')
const TEMPLATES = { shop: false, category: false, brand: false, search: false, blog_post: false, order: false, not_found: false, cart: false, checkout: true }
const FIELDS_SETTINGS = { email: 'optional', phone_verification: 'off', division: 'optional', postcode: 'optional', area: 'text' } as const

const part = (type: string, props: Record<string, unknown> = {}) => elementNode(type, `e_${type.slice(9)}`, props)
const field = (id: string, props: Record<string, unknown>) => elementNode('checkout_field', id, props)
/** Contact, own inputs, address, delivery, payment, button | summary. */
const design = ({ over = {}, own = [], without = [] }: { over?: Record<string, Record<string, unknown>>; own?: Element[]; without?: string[] } = {}): BuilderPage => {
  const parts = CHECKOUT_REQUIRED_PARTS.filter((type) => !without.includes(type)).map((type) => part(type, over[type]))
  return payloadOf(documentOf([...parts.slice(0, 1), ...own, ...parts.slice(1)]), { key: 'template:checkout', title: 'Checkout' })
}

function serve(page: BuilderPage, place: (body: Body) => ReturnType<typeof fail> = () => created({ order: orderFixture(), access_token: 'tok' }), bootstrap: Partial<StorefrontBootstrap> = {}) {
  const places: Body[] = []
  const previews: Body[] = []
  mockApi({
    'GET /store/bootstrap': ok({ ...bootstrapFixture({ checkout: { ...FIELDS_SETTINGS }, ...bootstrap }), builder: { home: false, templates: TEMPLATES } }),
    'GET /store/builder/templates/checkout': ok(page),
    'GET /store/account/me': ok(null),
    'GET /store/cart': ok(cartFixture([cartLine('l-1')])),
    'GET /store/wishlist': ok({ items: [] }),
    'GET /store/checkout/options': ok({ ...checkoutOptionsFixture({ email_field: 'optional' }), signed_in: false }),
    'GET /store/account/addresses': ok([]),
    'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: null }]),
    'GET /store/geo/districts': ok([{ id: 47, division_id: 3, name: 'Dhaka', name_bn: null }]),
    'POST /store/checkout/preview': (init) => {
      previews.push(bodyOf(init))
      return ok(bodyOf(init).address !== undefined ? previewFixture({ shipping_methods: [home], shipping_method_id: 'sm-home', shipping_total: '60.00', total: '960.00' }) : previewFixture())
    },
    'POST /store/checkout': (init) => {
      const body = bodyOf(init)
      places.push(body)
      return place(body)
    },
  })
  return { places, previews }
}

async function fillForm(user: ReturnType<typeof userEvent.setup>, button: RegExp = /place order/i) {
  await user.type(await screen.findByLabelText('Full name'), 'Karim Uddin')
  await user.type(screen.getByRole('textbox', { name: 'Mobile number' }), '01811223344')
  await waitFor(() => expect(screen.getByLabelText('District')).toBeEnabled())
  await user.selectOptions(screen.getByLabelText('District'), '47')
  await user.type(screen.getByRole('textbox', { name: 'Area / thana' }), 'Mirpur')
  await user.type(screen.getByLabelText('Street address'), 'Road 3, House 9')
  await waitFor(async () => expect(await screen.findByRole('radio', { name: /Home delivery/ })).toBeChecked())
  await user.click(screen.getByRole('radio', { name: /Cash on delivery/ }))
  await waitFor(() => expect(screen.getByRole('button', { name: button })).toBeEnabled())
}

describe('the checkout drawn from its own parts (CB1, CB2)', () => {
  it('draws each part by the design and places the order as the standard page does', async () => {
    const { places } = serve(
      design({
        over: {
          checkout_contact: {
            title: 'Who is it for?',
            fields: [
              { id: 'phone', width: 'full', phone_width: 'full', label: '', placeholder: '', help: 'We call before we come.', hidden: false },
              { id: 'name', width: 'half', phone_width: 'full', label: '', placeholder: 'As on your ID', help: '', hidden: false },
              { id: 'email', width: 'half', phone_width: 'full', label: '', placeholder: '', help: '', hidden: true },
            ],
          },
          checkout_submit: { label: 'Buy now', button_color: '#112233', trust_text: 'Safe and simple' },
        },
      }),
    )
    const { router } = renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()
    const contact = await screen.findByTestId('builder-checkout-contact')
    expect(within(contact).getByRole('heading', { name: 'Who is it for?' })).toBeInTheDocument()
    expect(within(contact).getByText('We call before we come.')).toBeInTheDocument()
    expect(within(contact).getByLabelText('Full name')).toHaveAttribute('placeholder', 'As on your ID')
    expect(within(contact).queryByLabelText(/e-mail/i)).toBeNull()
    // The number comes first, as the design orders it.
    const boxes = within(contact).getAllByRole('textbox')
    expect(boxes[0]).toBe(within(contact).getByRole('textbox', { name: 'Mobile number' }))
    for (const type of CHECKOUT_REQUIRED_PARTS) expect(screen.getAllByTestId(`builder-${type.replace('_', '-')}`), type).toHaveLength(1)
    expect(screen.queryByTestId('builder-checkout')).toBeNull()
    expect(screen.getByText('Safe and simple')).toBeInTheDocument()

    await fillForm(user, /buy now/i)
    const submit = within(screen.getByTestId('builder-checkout-submit')).getByRole('button', { name: /buy now/i })
    expect(submit).toHaveStyle({ backgroundColor: '#112233' })
    // The summary shows the server's totals.
    expect(within(screen.getByTestId('builder-checkout-summary')).getAllByText(/960/).length).toBeGreaterThan(0)
    await user.click(submit)
    await waitFor(() => expect(router.state.location.pathname).toBe('/order/WEB-000001'))
    expect(places).toHaveLength(1)
    expect(places[0]).toMatchObject({ expected_total: '960.00', payment_method: 'cod', shipping_method_id: 'sm-home', contact: { name: 'Karim Uddin', phone: '01811223344' } })
    // No own inputs in this design: nothing of it is sent.
    expect(places[0]).not.toHaveProperty('checkout_design')
  })

  it('orders on Enter in a text field, never from the coupon box', async () => {
    const { places } = serve(design())
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()
    await fillForm(user)
    fireEvent.keyDown(screen.getByTestId('builder-checkout-summary'), { key: 'Enter' })
    expect(places).toHaveLength(0)
    await user.type(screen.getByLabelText('Full name'), '{Enter}')
    await waitFor(() => expect(places).toHaveLength(1))
  })

  it('shows the standard checkout when a part nobody can order without is missing', async () => {
    serve(design({ without: ['checkout_payment'] }))
    renderRoutes(storefrontRoutes, '/checkout')
    expect(await screen.findByLabelText('Full name')).toBeInTheDocument()
    expect(screen.queryByTestId('builder-checkout-contact')).toBeNull()
    expect(screen.getByRole('radio', { name: /Cash on delivery/ })).toBeInTheDocument()
  })

  it('draws own inputs and labels between the fields of a part’s box, wherever they stand on the page (CB4)', async () => {
    const own = [
      field('f_gift', { label: 'Gift for', place: 'name', width: 'half' }),
      field('f_note', { kind: 'label', label: 'How do we reach you?', help: 'We call once.', place: 'contact_start', required: false }),
      field('f_pay', { label: 'Payment number', place: 'payment' }),
      field('f_gate', { label: 'Gate code', place: 'submit' }),
      field('f_free', { label: 'By itself' }),
    ]
    const { places } = serve(design({ own }))
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()
    const contact = await screen.findByTestId('builder-checkout-contact')
    // In the box, in the design's places; the one without a place is not.
    const words = contact.textContent ?? ''
    expect(['How do we reach you?', 'Full name', 'Gift for', 'E-mail', 'Mobile number'].map((text) => words.indexOf(text))).toEqual([...['How do we reach you?', 'Full name', 'Gift for', 'E-mail', 'Mobile number'].map((text) => words.indexOf(text))].sort((a, b) => a - b))
    expect(words).toContain('We call once.')
    expect(words).not.toContain('By itself')
    expect(within(contact).getByLabelText(/Gift for/).closest('[data-b]')).toHaveClass('sm:col-span-3')
    expect(within(screen.getByTestId('builder-checkout-payment')).getByLabelText(/Payment number/)).toBeInTheDocument()
    const submit = screen.getByTestId('builder-checkout-submit')
    expect(within(submit).getByLabelText(/Gate code/).compareDocumentPosition(within(submit).getByRole('button', { name: /place order/i })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Each is drawn once.
    expect(screen.getAllByLabelText(/Gift for/)).toHaveLength(1)

    await fillForm(user)
    await user.type(screen.getByLabelText(/Gift for/), 'Rina')
    await user.type(screen.getByLabelText(/Gate code/), '12')
    await user.click(screen.getByRole('button', { name: /place order/i }))
    await waitFor(() => expect(places).toHaveLength(1))
    // The label sends nothing.
    expect(places[0]).toMatchObject({ checkout_design: { fields: { f_gift: 'Rina', f_gate: '12' } } })
    expect((places[0]!.checkout_design as { fields: object }).fields).not.toHaveProperty('f_note')
  })

  it('keeps an own input of the address box when the address fields are not asked for (CB4)', async () => {
    const page = design({ own: [field('f_floor', { label: 'Which floor?', place: 'district', required: true })] })
    serve(page)
    renderRoutes(storefrontRoutes, '/checkout')
    const address = await screen.findByTestId('builder-checkout-address')
    expect(within(address).getByLabelText('Which floor?')).toBeInTheDocument()
    expect(address.textContent!.indexOf('Which floor?')).toBeGreaterThan(address.textContent!.indexOf('District'))
    expect(address.textContent!.indexOf('Which floor?')).toBeLessThan(address.textContent!.indexOf('Street address'))
  })

  it('asks for a left-out field the store requires', async () => {
    const fields = [{ id: 'postcode', width: 'half', phone_width: 'full', label: '', placeholder: '', help: '', hidden: true }, { id: 'division', width: 'half', phone_width: 'full', label: '', placeholder: '', help: '', hidden: true }]
    serve(design({ over: { checkout_address: { fields } } }), undefined, { checkout: { ...FIELDS_SETTINGS, division: 'required' } })
    renderRoutes(storefrontRoutes, '/checkout')
    const address = await screen.findByTestId('builder-checkout-address')
    expect(within(address).getByLabelText('Division')).toBeInTheDocument()
    expect(within(address).queryByLabelText(/Postcode/)).toBeNull()
  })
})

const GIFT = { kind: 'text', label: 'Gift message', required: true, min_length: 5 }
const SLOT = { kind: 'select', label: 'Delivery time', searchable: true, options: [{ id: 'o_am', label: 'Morning' }, { id: 'o_pm', label: 'Evening' }] }
const SOURCE = { kind: 'hidden', label: 'Source', default_value: 'winter' }
const LOCKED = { kind: 'text', label: 'Branch', read_only: true, default_value: 'Mirpur' }

describe('the store’s own inputs on its design (CB3)', () => {
  it('checks them, and sends the answers with the version of the design', async () => {
    const { places } = serve(design({ own: [field('e_gift', GIFT), field('e_slot', SLOT), field('e_src', SOURCE), field('e_lock', LOCKED)] }))
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()
    await fillForm(user)
    expect(screen.queryByText('Source')).toBeNull()
    expect(screen.getByLabelText('Branch')).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Branch')).toHaveValue('Mirpur')

    await user.click(screen.getByRole('button', { name: /place order/i }))
    const gift = screen.getByLabelText('Gift message')
    await waitFor(() => expect(gift).toHaveAttribute('aria-invalid', 'true'))
    expect(gift).toHaveFocus()
    expect(places).toHaveLength(0)
    await user.type(gift, 'Hey')
    await user.click(screen.getByRole('button', { name: /place order/i }))
    expect(await screen.findByText(/at least 5/i)).toBeInTheDocument()
    await user.type(gift, ' you!')

    // Typing finds a choice; Enter takes it without ordering.
    const slot = screen.getByRole('combobox', { name: 'Delivery time (optional)' })
    await user.type(slot, 'eve')
    expect(screen.getAllByRole('option', { name: /Morning|Evening/ })).toHaveLength(1)
    await user.keyboard('{Enter}')
    expect(slot).toHaveValue('Evening')
    expect(places).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: /place order/i }))
    await waitFor(() => expect(places).toHaveLength(1))
    expect(places[0]!.checkout_design).toEqual({ version: 3, fields: { e_gift: 'Hey you!', e_slot: 'o_pm' } })
  })

  it('puts the server’s error on the input', async () => {
    serve(design({ own: [field('e_gift', { ...GIFT, required: false, min_length: null })] }), () => fail(422, 'VALIDATION_FAILED', 'Invalid', { 'checkout_design.fields.e_gift': ['Please fill in this field.'] }))
    renderRoutes(storefrontRoutes, '/checkout')
    const user = userEvent.setup()
    await fillForm(user)
    await user.click(screen.getByRole('button', { name: /place order/i }))
    expect(await screen.findByText('Please fill in this field.')).toBeInTheDocument()
    expect(screen.getByLabelText('Gift message (optional)')).toHaveAttribute('aria-invalid', 'true')
  })

  it('checks and sends each kind of answer as the server reads it', () => {
    const own = (id: string, props: Record<string, unknown>) => readOwnField(id, { options: [], ...props })!
    const count = own('e_n', { kind: 'number', label: 'Pieces', min: 1, max: 5 })
    const time = own('e_t', { kind: 'time', label: 'Call at' })
    const agree = own('e_c', { kind: 'checkbox', label: 'I agree', required: true })
    expect(ownFieldError(count, '9')).not.toBeNull()
    expect(ownFieldError(count, '1.234')).toEqual({ key: 'content.builder.form.errorNumber' })
    expect(ownFieldError(count, '৩')).toBeNull()
    expect(ownFieldError(time, '25:00')).toEqual({ key: 'content.builder.form.errorTime' })
    expect(ownFieldError(time, '09:30')).toBeNull()
    expect(ownFieldError(agree, false)).not.toBeNull()
    expect(readOwnField('e_x', { kind: 'password' })).toBeNull()

    const hidden = own('e_h', { kind: 'hidden', label: 'Source', default_value: 'x' })
    const fields = [count, time, agree, hidden]
    expect(ownFieldValues(fields, { e_n: '2', e_h: 'changed' })).toMatchObject({ e_n: '2', e_t: '', e_c: false })
    // Hidden values are the server's: never sent.
    expect(ownFieldAnswers(fields, { e_n: '৩', e_t: '', e_c: true, e_h: 'x' })).toEqual({ e_n: 3, e_c: true })
  })
})

describe('reading a design made of parts', () => {
  it('needs every part an order needs, shown', () => {
    const page = design({ own: [field('e_gift', GIFT)] })
    expect(checkoutDesignOf(page)).toMatchObject({ version: 3, hasExtra: false, submit: { label: '', mobileBar: true } })
    expect(checkoutDesignOf(page)!.fields.map((f) => f.id)).toEqual(['e_gift'])
    expect(checkoutDesignOf({ ...page, document: { ...page.document!, source: 'draft', version: null } })!.version).toBeNull()
    expect(checkoutDesignOf(design({ without: ['checkout_submit'] }))).toBeNull()
    expect(checkoutDesignOf(null)).toBeNull()
  })

  it('keeps every standard field once, whatever the payload holds', () => {
    const fields = readPartFields('checkout_contact', [{ id: 'phone', width: 'huge', hidden: true }, { id: 'phone' }, { id: 'fax' }, null])
    expect(fields.map((f) => [f.id, f.width, f.hidden])).toEqual([['phone', 'half', false], ['name', 'full', false], ['email', 'half', false]])
  })
})

describe('the builder’s canvas (CB1)', () => {
  it('draws the parts on a made-up checkout, without requests, following the draft', async () => {
    const fetchMock = mockApi({})
    vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    render(
      <QueryClientProvider client={createCanvasQueryClient()}>
        <MemoryRouter>
          <CanvasApp parent={window} origin={window.location.origin} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const send = (data: ParentMessage) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: envelope(data), origin: window.location.origin, source: window })))
    send({ type: 'init', bootstrap: bootstrapFixture({ checkout: { ...FIELDS_SETTINGS, notes: 'hidden' } }), locale: 'en' })
    const draw = (page: BuilderPage) => send({ type: 'render', sections: page.sections, data: {}, media: {}, selection: null, hover: null, errors: [], device: 'desktop', pending: [] })
    const own = [field('e_gift', GIFT), field('e_src', SOURCE), part('checkout_notes'), part('checkout_extra')]
    draw(design({ own, over: { checkout_submit: { label: 'Buy now' } } }))

    expect(within(await screen.findByTestId('builder-checkout-submit')).getByRole('button', { name: /buy now/i })).toBeInTheDocument()
    expect(screen.getByLabelText('Gift message')).toBeInTheDocument()
    expect(within(screen.getByTestId('builder-checkout-address')).getByLabelText('District')).toBeInTheDocument()
    // What shoppers don't see is said, so it can be selected.
    expect(within(screen.getAllByTestId('builder-checkout-field')[1]!).getByRole('note')).toHaveTextContent('Source')
    expect(within(screen.getByTestId('builder-checkout-notes')).getByRole('note')).toBeInTheDocument()
    expect(within(screen.getByTestId('builder-checkout-extra')).getByRole('note')).toBeInTheDocument()

    draw(design({ over: { checkout_contact: { title: 'About you', show_number: false } } }))
    expect(await screen.findByRole('heading', { name: 'About you' })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
