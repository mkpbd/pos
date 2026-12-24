import { z } from 'zod'
import { BD_MOBILE, bdPhoneFrom, normalizeBdPhone } from '../account/schemas'
import type { CheckoutDesign, CheckoutOwnField } from '../builder/templates/checkout-parts'
import type { MessageKey } from '../i18n/en'
import { isPlaceableMethod } from '../payments/manual-methods'
import type { CheckoutCustomField, CheckoutDivisionMode, CheckoutEmailMode, CheckoutPostcodeMode, CheckoutPreviewInput, Customer, CustomerAddress, Fulfilment, GeoId, PaymentMethodCode, PhoneVerificationMode, PlaceOrderInput } from '../types'
import { ownFieldAnswers, ownFieldError } from './own-fields'

/** The "New address" choice of the address radio list (the other choices are address ids). */
export const NEW_ADDRESS = 'new'

/** Client-side messages are dictionary keys; the page shows them through translateMessage(). */
const m = (key: MessageKey): MessageKey => key

const mobile = (empty: MessageKey) =>
  z
    .string()
    .trim()
    .min(1, empty)
    .refine((v) => BD_MOBILE.test(normalizeBdPhone(v)), m('checkout.validation.phoneInvalid'))

const emailFor = (mode: CheckoutEmailMode) =>
  mode === 'required'
    ? z.string().trim().min(1, m('checkout.validation.emailRequired')).pipe(z.email(m('checkout.validation.emailInvalid')))
    : mode === 'optional'
      ? z
          .string()
          .trim()
          .refine((v) => v === '' || z.email().safeParse(v).success, m('checkout.validation.emailInvalid'))
      : z.string()

/**
 * The checkout form. Client checks give a quick answer; the server has the final say (its
 * 422 field errors land on these fields through SERVER_FIELDS). The inline address is only
 * checked when "New address" is chosen (always for guests). BD1a: the e-mail is required,
 * optional or not asked for, as the store chose. TH1: so are the division (required unless
 * the store says otherwise) and the postcode. CF1: the store's own fields (`customFields`).
 * CB3: and the checkout design's own inputs (`ownFields`).
 */
export const checkoutSchemaFor = (
  emailMode: CheckoutEmailMode,
  options: { areas?: boolean; division?: CheckoutDivisionMode; postcode?: CheckoutPostcodeMode; customFields?: readonly CheckoutCustomField[]; ownFields?: readonly CheckoutOwnField[] } = {},
) => z
  .object({
    name: z.string().trim().min(2, m('checkout.validation.name')).max(120, m('checkout.validation.max120')),
    email: emailFor(emailMode),
    phone: mobile('checkout.validation.phoneRequired'),
    /** BD3: delivered to an address, or collected at `pickup_point_id`. */
    fulfilment: z.enum(['delivery', 'pickup']),
    pickup_point_id: z.string(),
    address_choice: z.string(),
    recipient_name: z.string(),
    address_phone: z.string(),
    division_id: z.string(),
    district_id: z.string(),
    area: z.string(),
    /** BD2a: the chosen area when the district has areas (the typed `area` is then not used). */
    area_id: z.string(),
    address_line: z.string(),
    postcode: z.string(),
    save_address: z.boolean(),
    shipping_method_id: z.string(),
    payment_method: z.string().refine((v) => isPlaceableMethod(v), m('checkout.validation.paymentMethod')),
    notes: z.string().max(500, m('checkout.validation.max500')),
    /** CF1: answers to the store's own fields, by key. */
    custom_fields: z.record(z.string(), z.string()),
    /** CB3: answers to the inputs of the checkout design's own, by element id (absent without any). */
    design_fields: z.record(z.string(), z.union([z.string(), z.boolean(), z.array(z.string())])).optional(),
  })
  .superRefine((values, ctx) => {
    const issue = (path: keyof typeof values, message: MessageKey) => ctx.addIssue({ code: 'custom', path: [path], message })
    for (const field of options.customFields ?? []) {
      const message = customFieldIssue(field, values.custom_fields[field.key] ?? '')
      if (message) ctx.addIssue({ code: 'custom', path: ['custom_fields', field.key], message })
    }
    for (const field of options.ownFields ?? []) {
      const error = ownFieldError(field, values.design_fields?.[field.id])
      if (error) ctx.addIssue({ code: 'custom', path: ['design_fields', field.id], message: error.key })
    }
    // BD3: a pickup order needs a pickup point and nothing of the address or delivery method.
    if (values.fulfilment === 'pickup') {
      if (values.pickup_point_id === '') issue('pickup_point_id', 'checkout.validation.pickupPoint')
      return
    }
    if (values.address_choice === '') issue('address_choice', 'checkout.validation.addressChoice')
    if (values.shipping_method_id === '') issue('shipping_method_id', 'checkout.validation.shippingMethod')
    if (values.address_choice !== NEW_ADDRESS) return
    const recipient = values.recipient_name.trim()
    if (recipient.length < 2) issue('recipient_name', 'checkout.validation.recipientName')
    else if (recipient.length > 120) issue('recipient_name', 'checkout.validation.max120')
    const phone = values.address_phone.trim()
    if (phone === '') issue('address_phone', 'checkout.validation.addressPhoneRequired')
    else if (!BD_MOBILE.test(normalizeBdPhone(phone))) issue('address_phone', 'checkout.validation.phoneInvalid')
    if (values.division_id === '' && (options.division ?? 'required') === 'required') issue('division_id', 'checkout.validation.division')
    if (values.district_id === '') issue('district_id', 'checkout.validation.district')
    const area = values.area.trim()
    if (options.areas) {
      if (values.area_id === '') issue('area_id', 'checkout.validation.areaChoice')
    } else if (area.length < 2) issue('area', 'checkout.validation.area')
    else if (area.length > 100) issue('area', 'checkout.validation.max100')
    const line = values.address_line.trim()
    if (line.length < 3) issue('address_line', 'checkout.validation.addressLine')
    else if (line.length > 255) issue('address_line', 'checkout.validation.max255')
    if (options.postcode !== 'hidden' && values.postcode.trim() !== '' && !/^\d{4}$/.test(values.postcode.trim())) issue('postcode', 'checkout.validation.postcode')
  })

/** CF1: the longest answer of each type (as the server checks it). */
export const CUSTOM_FIELD_MAX: Record<CheckoutCustomField['type'], number> = { text: 255, textarea: 1000, number: 20, date: 10, select: 80 }

/** CF1: what is wrong with an answer to one of the store's own fields, or null. */
export function customFieldIssue(field: CheckoutCustomField, raw: string): MessageKey | null {
  const value = raw.trim()
  if (value === '') return field.required ? (field.type === 'select' ? 'checkout.validation.choose' : 'checkout.validation.fieldRequired') : null
  if (value.length > CUSTOM_FIELD_MAX[field.type]) return field.type === 'textarea' ? 'checkout.validation.max1000' : 'checkout.validation.max255'
  if (field.type === 'number' && !/^-?\d{1,15}(\.\d{1,4})?$/.test(value)) return 'checkout.validation.number'
  if (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'checkout.validation.date'
  if (field.type === 'select' && !field.options.includes(value)) return 'checkout.validation.choose'
  return null
}

/** The form with the e-mail required (the behaviour before BD1a). */
export const checkoutSchema = checkoutSchemaFor('required')

export type CheckoutValues = z.input<typeof checkoutSchema>
export type CheckoutField = keyof CheckoutValues
/** A form path errors can be put on: a field, (CF1) one of the store's own fields or (CB3) one of the design's own inputs. */
export type CheckoutErrorPath = CheckoutField | `custom_fields.${string}` | `design_fields.${string}`

/** The fields in the order they appear on the page (the first one with an error gets the focus). */
export const FIELD_ORDER: CheckoutField[] = [
  'name',
  'email',
  'phone',
  'fulfilment',
  'pickup_point_id',
  'address_choice',
  'recipient_name',
  'address_phone',
  'division_id',
  'district_id',
  'area',
  'area_id',
  'address_line',
  'postcode',
  'save_address',
  'shipping_method_id',
  'payment_method',
  'notes',
  'custom_fields',
  'design_fields',
]

/** Server field keys (422 details) → form fields. */
export const SERVER_FIELDS: Record<string, CheckoutField> = {
  'contact.name': 'name',
  'contact.email': 'email',
  'contact.phone': 'phone',
  pickup_point_id: 'pickup_point_id',
  shipping_address_id: 'address_choice',
  'address.recipient_name': 'recipient_name',
  'address.phone': 'address_phone',
  'address.division_id': 'division_id',
  'address.district_id': 'district_id',
  'address.area': 'area',
  'address.area_id': 'area_id',
  'address.address_line': 'address_line',
  'address.postcode': 'postcode',
  address: 'address_line',
  save_address: 'save_address',
  shipping_method_id: 'shipping_method_id',
  payment_method: 'payment_method',
  notes: 'notes',
}

/** "address.district_id.0" → district_id; CF1: "custom_fields.<key>" as it is; CB3: "checkout_design.fields.<id>" → design_fields.<id>; null for keys the form does not show. */
export function formFieldFor(serverKey: string): CheckoutErrorPath | null {
  const key = serverKey.replace(/\.\d+$/, '')
  if (/^custom_fields\.[a-z][a-z0-9_]*$/.test(key)) return key as `custom_fields.${string}`
  const own = /^checkout_design\.fields\.([a-z][a-z0-9_-]*)$/.exec(serverKey)
  if (own) return `design_fields.${own[1]!}`
  return SERVER_FIELDS[key] ?? null
}

/** The starting values: the customer's contact details and default address, else empty. */
export function initialCheckoutValues(customer: Customer | null, addresses: CustomerAddress[] | undefined): CheckoutValues {
  const preferred = addresses?.find((a) => a.is_default_shipping) ?? addresses?.[0]
  return {
    name: customer?.name ?? '',
    email: customer?.email ?? '',
    phone: customer?.phone ?? '',
    fulfilment: 'delivery',
    pickup_point_id: '',
    address_choice: preferred ? preferred.id : NEW_ADDRESS,
    recipient_name: customer?.name ?? '',
    address_phone: customer?.phone ?? '',
    division_id: '',
    district_id: '',
    area: '',
    area_id: '',
    address_line: '',
    postcode: '',
    save_address: customer !== null,
    shipping_method_id: '',
    payment_method: '',
    notes: '',
    custom_fields: {},
  }
}

/** Ids go back to the server exactly as it sent them (number or string). */
export type GeoIdLookup = (kind: 'division' | 'district', value: string) => GeoId

const asIs: GeoIdLookup = (_kind, value) => value

/** The pricing part of the form for POST /store/checkout/preview (partial input is fine). */
export function toPreviewInput(
  values: Pick<CheckoutValues, 'address_choice' | 'division_id' | 'district_id' | 'shipping_method_id' | 'payment_method'> & { area_id?: string; fulfilment?: Fulfilment; pickup_point_id?: string },
  geoId: GeoIdLookup = asIs,
): CheckoutPreviewInput {
  const input: CheckoutPreviewInput = {}
  // BD3: a pickup order is priced for its pickup point — no address, no delivery method.
  if (values.fulfilment === 'pickup') {
    if (values.pickup_point_id) input.pickup_point_id = values.pickup_point_id
    if (values.payment_method) input.payment_method = values.payment_method as PaymentMethodCode
    return input
  }
  if (values.address_choice && values.address_choice !== NEW_ADDRESS) input.shipping_address_id = values.address_choice
  else if (values.district_id) {
    input.address = { ...(values.division_id ? { division_id: geoId('division', values.division_id) } : {}), district_id: geoId('district', values.district_id) }
    // BD2a: the area changes the delivery fee.
    if (values.area_id) input.address.area_id = values.area_id
  }
  if (values.shipping_method_id) input.shipping_method_id = values.shipping_method_id
  if (values.payment_method) input.payment_method = values.payment_method as PaymentMethodCode
  return input
}

/** The checkout's e-mail mode: the options' (fresh), else the bootstrap's; required when neither says. */
export function emailModeOf(fromOptions: CheckoutEmailMode | undefined, fromBootstrap: CheckoutEmailMode | undefined): CheckoutEmailMode {
  const mode = fromOptions ?? fromBootstrap
  return mode === 'optional' || mode === 'hidden' ? mode : 'required'
}

/** BD1a: whether this order needs the mobile number confirmed with an SMS code. */
export function needsPhoneCode(mode: PhoneVerificationMode | undefined, paymentMethod: string): boolean {
  return mode === 'all' || (mode === 'cod' && paymentMethod === 'cod')
}

/** A signed-in shopper whose verified number is the contact number needs no code. */
export function isAccountVerifiedPhone(customer: Customer | null, phone: string): boolean {
  return customer?.phone_verified === true && customer.phone !== null && customer.phone === phone
}

/** The body of POST /store/checkout from validated values and the total the shopper saw. */
export function toPlaceInput(
  values: CheckoutValues,
  expectedTotal: string,
  options: { signedIn: boolean; geoId?: GeoIdLookup; emailMode?: CheckoutEmailMode; postcode?: CheckoutPostcodeMode; customFields?: readonly CheckoutCustomField[]; design?: Pick<CheckoutDesign, 'version' | 'fields'> | null },
): PlaceOrderInput {
  const geoId = options.geoId ?? asIs
  const emailMode = options.emailMode ?? 'required'
  const email = values.email.trim()
  const input: PlaceOrderInput = {
    // BD1a: no e-mail when the store does not ask for it, or the optional field was left empty.
    contact: { name: values.name.trim(), ...(emailMode !== 'hidden' && (email !== '' || emailMode === 'required') ? { email } : {}), phone: bdPhoneFrom(values.phone) },
    payment_method: values.payment_method as PaymentMethodCode,
    expected_total: expectedTotal,
  }
  // CF1: the answers to the store's own fields (empty ones left out).
  const answers: Record<string, string> = {}
  for (const field of options.customFields ?? []) {
    const value = (values.custom_fields[field.key] ?? '').trim()
    if (value !== '') answers[field.key] = value
  }
  if (Object.keys(answers).length > 0) input.custom_fields = answers
  // CB3: the design filled in and the answers to its own inputs.
  if (options.design && options.design.fields.length > 0) input.checkout_design = { version: options.design.version, fields: ownFieldAnswers(options.design.fields, values.design_fields ?? {}) }
  const notes = values.notes.trim()
  // BD3: a pickup order carries its pickup point instead of an address and delivery method.
  if (values.fulfilment === 'pickup') {
    input.pickup_point_id = values.pickup_point_id
    if (notes) input.notes = notes
    return input
  }
  input.shipping_method_id = values.shipping_method_id
  if (options.signedIn && values.address_choice !== NEW_ADDRESS) {
    input.shipping_address_id = values.address_choice
  } else {
    input.address = {
      recipient_name: values.recipient_name.trim(),
      phone: normalizeBdPhone(values.address_phone.trim()),
      // TH1: no division chosen → the server takes the district's.
      ...(values.division_id ? { division_id: geoId('division', values.division_id) } : {}),
      district_id: geoId('district', values.district_id),
      address_line: values.address_line.trim(),
    }
    if (values.area_id) input.address.area_id = values.area_id
    else if (values.area.trim()) input.address.area = values.area.trim()
    if (options.postcode !== 'hidden' && values.postcode.trim()) input.address.postcode = values.postcode.trim()
    if (options.signedIn) input.save_address = values.save_address
  }
  if (notes) input.notes = notes
  return input
}
