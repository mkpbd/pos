import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useForm, useWatch, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api/client'
import { addressFieldsOf } from '../account/address-fields'
import { useDistrictsQuery, useDivisionsQuery, useThanasQuery } from '../account/api'
import { BD_MOBILE, bdPhoneFrom } from '../account/schemas'
import { useStorefront } from '../api'
import { rememberDistrict } from '../builder/audience/context'
import type { CheckoutDesign, CheckoutPartField } from '../builder/templates/checkout-parts'
import { cartNeedsAttention } from '../cart/cart-helpers'
import { useLocale } from '../i18n/locale'
import { withBuilderAttribution } from '../insights/builder-attribution'
import { orderAttribution } from '../landing/attribution'
import { formatPrice } from '../money'
import { codAdvanceOf } from '../payments/manual-methods'
import { checkoutKeys, customerKeys, localized, setLocalizedData } from '../store-keys'
import { cartData } from '../tracking/payloads'
import { track } from '../tracking/track'
import { useTrackOnce } from '../tracking/use-track-once'
import type { Cart, CheckoutOptions, CheckoutPreview, Customer, CustomerAddress, DeliveryArea, GeoId } from '../types'
import { useCheckoutPreviewQuery, useDeliveryAreasQuery, usePlaceOrderMutation } from './api'
import type { AddressFields, GeoQuery, PhoneCheck, Recipient } from './checkout-context'
import { codUnavailable, withCheckoutPhones } from './cod-availability'
import { clearCheckoutDraft, readCheckoutDraft, saveCheckoutDraft, withDraft } from './draft'
import { ownFieldValues } from './own-fields'
import { PlacementAttempts } from './placement-attempt'
import { changedPreview, placementProblem, type PlacementProblem } from './placement-errors'
import {
  checkoutSchemaFor,
  emailModeOf,
  formFieldFor,
  initialCheckoutValues,
  isAccountVerifiedPhone,
  needsPhoneCode,
  NEW_ADDRESS,
  toPlaceInput,
  toPreviewInput,
  type CheckoutValues,
  type GeoIdLookup,
} from './schema'
import { useDebouncedValue } from './use-debounced-value'

/** How long the form must be still before the summary is recomputed. */
export const PREVIEW_DEBOUNCE_MS = 250

/** What a checkout needs before its form can be shown (the page waits for it). */
export type CheckoutReady = { customer: Customer | null; addresses: CustomerAddress[]; options: CheckoutOptions; cart: Cart | undefined }

/**
 * The checkout form itself: its values and checks, the server's totals (recomputed whenever a
 * choice that affects the price changes), and placing the order with its idempotency key, errors
 * and redirect. One per page, whatever draws it — the standard layout or (CB1) a design made of
 * parts, whose own inputs and left-out fields come with `design`.
 */
export function useCheckoutForm({ customer, addresses, options, cart, design = null }: CheckoutReady & { design?: CheckoutDesign | null }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { locale, t } = useLocale()
  const place = usePlaceOrderMutation()
  const [attempts] = useState(() => new PlacementAttempts())
  const [problem, setProblem] = useState<PlacementProblem | null>(null)
  const [focusRequest, setFocusRequest] = useState<{ alertFirst: boolean } | null>(null)
  const rootRef = useRef<HTMLElement>(null)
  const alertRef = useRef<HTMLElement>(null)
  const bindRoot = useCallback((element: HTMLElement | null) => void (rootRef.current = element), [])
  const bindAlert = useCallback((element: HTMLElement | null) => void (alertRef.current = element), [])
  // BD1a: the store's e-mail field and SMS-code check (the options are fresh; the bootstrap is the fallback).
  const bootstrap = useStorefront()
  // CB2: a design may leave out the fields an order can do without, unless the store requires them.
  const leftOut = <T extends string>(field: CheckoutPartField['id'], mode: T): T | 'hidden' => (mode !== 'required' && design?.hidden.has(field) ? 'hidden' : mode)
  const emailMode = leftOut('email', emailModeOf(options.email_field, bootstrap.checkout?.email))
  const verifyMode = options.phone_verification ?? bootstrap.checkout?.phone_verification ?? 'off'
  // TH1: the address fields as the store set them.
  const { division, postcode, area: areaMode } = addressFieldsOf(bootstrap.checkout)
  const divisionMode = leftOut('division', division)
  const postcodeMode = leftOut('postcode', postcode)
  // CF1: the store's own fields for the shopper to fill in.
  const customFields = useMemo(() => options.custom_fields ?? [], [options.custom_fields])
  const notesHidden = options.notes_field === 'hidden'
  // BD2a: a new address in a district with delivery areas needs one chosen (the areas as loaded for it).
  const resolver: Resolver<CheckoutValues> = (values, context, resolverOptions) => {
    const areas = values.address_choice === NEW_ADDRESS ? queryClient.getQueryData<DeliveryArea[]>(customerKeys.areas(values.district_id)) : undefined
    return zodResolver(checkoutSchemaFor(emailMode, { areas: (areas?.length ?? 0) > 0, division: divisionMode, postcode: postcodeMode, customFields, ownFields: design?.fields }))(values, context, resolverOptions)
  }
  const [verifiedPhones, setVerifiedPhones] = useState<string[]>([])
  // BD1c: the ad pixels' InitiateCheckout, once per visit of the checkout.
  useTrackOnce(cart ? 'checkout' : null, () => {
    if (cart) track('begin_checkout', cartData(cart))
  })

  // CX1: what was typed earlier in this tab comes back (contact, new address, note).
  const draftOwner = customer?.id ?? 'guest'
  const [draft] = useState(() => readCheckoutDraft(draftOwner))
  const [defaultValues] = useState(() => {
    const values = withDraft(initialCheckoutValues(customer, addresses), draft, addresses.map((a) => a.id), NEW_ADDRESS)
    // CX1: a store with one way to pay has it chosen already — CT3: but nobody takes credit without choosing it.
    if (!values.payment_method && options.payment_methods.length === 1 && options.payment_methods[0]!.code !== 'on_account') values.payment_method = options.payment_methods[0]!.code
    if (design && design.fields.length > 0) values.design_fields = ownFieldValues(design.fields, draft?.design_fields)
    return values
  })
  const form = useForm<CheckoutValues>({ resolver, defaultValues, shouldFocusError: false })
  const { control } = form
  // BD3: click & collect — the pickup points on offer and whether home delivery is available at all.
  const pickupPoints = useMemo(() => options.pickup_points ?? [], [options.pickup_points])
  const deliveryAvailable = options.delivery_available ?? true
  const fulfilment = useWatch({ control, name: 'fulfilment' })
  const pickupPointId = useWatch({ control, name: 'pickup_point_id' })
  const pickup = fulfilment === 'pickup' && pickupPoints.length > 0
  const addressChoice = useWatch({ control, name: 'address_choice' })
  const divisionId = useWatch({ control, name: 'division_id' })
  const districtId = useWatch({ control, name: 'district_id' })
  const areaId = useWatch({ control, name: 'area_id' })
  const shippingMethodId = useWatch({ control, name: 'shipping_method_id' })
  const paymentMethod = useWatch({ control, name: 'payment_method' })
  const [otherRecipient, setOtherRecipient] = useState(draft?.other_recipient ?? false)
  // CX1: every change is kept for this tab (the recipient choice with it).
  const otherRecipientRef = useRef(otherRecipient)
  useEffect(() => {
    otherRecipientRef.current = otherRecipient
    saveCheckoutDraft(draftOwner, form.getValues(), otherRecipient)
    return form.subscribe({ formState: { values: true }, callback: ({ values }) => saveCheckoutDraft(draftOwner, values, otherRecipientRef.current) })
  }, [form, draftOwner, otherRecipient])
  const contactName = useWatch({ control, name: 'name' })
  const contactPhone = useWatch({ control, name: 'phone' })
  const addressPhone = useWatch({ control, name: 'address_phone' })
  const phoneNumber = bdPhoneFrom(contactPhone)
  const phoneValid = BD_MOBILE.test(phoneNumber)
  // A signed-in shopper whose verified number is the contact number needs no code.
  const codeNeeded = needsPhoneCode(verifyMode, paymentMethod) && !isAccountVerifiedPhone(customer, phoneNumber)
  const phoneConfirmed = phoneValid && verifiedPhones.includes(phoneNumber)
  const phoneBlocked = codeNeeded && !phoneConfirmed

  const divisions = useDivisionsQuery()
  // TH1: without a required division, every district is offered until one is chosen.
  const districts = useDistrictsQuery(divisionMode === 'hidden' ? '' : divisionId, divisionMode !== 'required')
  const areas = useDeliveryAreasQuery(districtId, addressChoice === NEW_ADDRESS)
  const areaList = addressChoice === NEW_ADDRESS ? (areas.data ?? []) : []
  const thanas = useThanasQuery(districtId, addressChoice === NEW_ADDRESS && areaMode === 'list')
  const addressFields: AddressFields = { division: divisionMode, postcode: postcodeMode, thanas: areaMode === 'list' ? (thanas.data ?? []) : [] }
  // B13: the district last chosen here (or of the saved address picked) decides "Only shoppers in …" sections; it stays in this browser.
  const chosenDistrict = addresses.find((address) => address.id === addressChoice)?.district.id ?? districtId
  useEffect(() => {
    if (chosenDistrict !== '' && chosenDistrict !== undefined && chosenDistrict !== null) rememberDistrict(chosenDistrict)
  }, [chosenDistrict])
  const geoId: GeoIdLookup = (kind, value) => {
    const list: { id: GeoId }[] | undefined = kind === 'division' ? divisions.data : districts.data
    return list?.find((item) => String(item.id) === value)?.id ?? value
  }

  // BD3: pickup only when the store cannot deliver; the only pickup point is chosen for the shopper.
  useEffect(() => {
    if (pickupPoints.length === 0) {
      if (fulfilment !== 'delivery') form.setValue('fulfilment', 'delivery')
      return
    }
    if (!deliveryAvailable && fulfilment !== 'pickup') form.setValue('fulfilment', 'pickup')
    if (fulfilment === 'pickup' && pickupPoints.length === 1 && pickupPointId !== pickupPoints[0]!.id) form.setValue('pickup_point_id', pickupPoints[0]!.id)
  }, [pickupPoints, deliveryAvailable, fulfilment, pickupPointId, form])

  // BD1b: the numbers go along (once valid) so the preview can say whether cash on delivery is allowed for them.
  const previewInput = withCheckoutPhones(
    toPreviewInput(
      { fulfilment: pickup ? 'pickup' : 'delivery', pickup_point_id: pickupPointId, address_choice: addressChoice, division_id: divisionId, district_id: districtId, area_id: areaId, shipping_method_id: shippingMethodId, payment_method: paymentMethod },
      geoId,
    ),
    contactPhone,
    pickup ? '' : addressPhone,
  )
  const [settledInput, debouncing] = useDebouncedValue(previewInput, PREVIEW_DEBOUNCE_MS)
  const preview = useCheckoutPreviewQuery(settledInput, true)
  const current = preview.isPlaceholderData ? null : (preview.data ?? null)
  const shown = preview.data ?? null
  const updating = debouncing || preview.isFetching
  const deliveryPending = pickup ? !settledInput.pickup_point_id : !settledInput.shipping_address_id && !settledInput.address
  const needsAttention = (cart ? cartNeedsAttention(cart) : false) || (current?.issues.length ?? 0) > 0
  const methods = shown?.shipping_methods ?? []
  const selectedMethod = pickup ? null : (methods.find((m) => m.id === shippingMethodId) ?? null)

  // Take the server's delivery choice when ours is not offered for this address.
  useEffect(() => {
    if (!current || pickup) return
    const offered = current.shipping_methods
    if (offered.some((m) => m.id === shippingMethodId)) return
    const next = current.shipping_method_id && offered.some((m) => m.id === current.shipping_method_id) ? current.shipping_method_id : offered.length === 1 ? offered[0]!.id : ''
    if (next !== shippingMethodId) form.setValue('shipping_method_id', next)
  }, [current, shippingMethodId, form, pickup])

  // Cash on delivery is not offered by every delivery method, nor (BD1b) for a blocked number.
  const codBlockedForNumber = codUnavailable(shown)
  useEffect(() => {
    if (paymentMethod === 'cod' && ((selectedMethod && !selectedMethod.cod_allowed) || codUnavailable(current))) form.setValue('payment_method', '')
  }, [paymentMethod, selectedMethod, current, form])

  // CT3: nor may an order go on account that the shopper's credit does not allow (any more). A preview without `credit` says nothing about it.
  useEffect(() => {
    if (paymentMethod === 'on_account' && current && current.credit !== undefined && current.credit?.problem !== null) form.setValue('payment_method', '')
  }, [paymentMethod, current, form])

  // UX1: the recipient is the contact person (not asked twice) unless the shopper says someone else receives the order.
  useEffect(() => {
    if (otherRecipient) return
    form.setValue('recipient_name', contactName)
    // As the contact number is read (Bengali digits, +88), so the hidden field is valid whenever the visible one is.
    form.setValue('address_phone', phoneValid ? phoneNumber : contactPhone)
    form.clearErrors(['recipient_name', 'address_phone'])
  }, [otherRecipient, contactName, contactPhone, phoneValid, phoneNumber, form])
  const changeRecipient = (other: boolean) => {
    if (other) {
      form.setValue('recipient_name', '')
      form.setValue('address_phone', '')
    }
    setOtherRecipient(other)
  }

  // After a failed attempt: the first field with an error (or the message) gets the focus.
  useEffect(() => {
    if (!focusRequest) return
    // Not the summary's coupon box: it has its own form and message.
    const firstInvalid = [...(rootRef.current?.querySelectorAll<HTMLElement>('[aria-invalid="true"]') ?? [])].find((field) => !field.closest('[data-checkout-summary]'))
    ;(focusRequest.alertFirst ? (alertRef.current ?? firstInvalid) : (firstInvalid ?? alertRef.current))?.focus()
  }, [focusRequest])

  const onSubmit = form.handleSubmit(
    (values) => {
      if (!current) return
      setProblem(null)
      const signedIn = customer !== null
      // CF2: a store that does not ask for a note gets none (a draft may still hold one).
      const input = toPlaceInput(notesHidden ? { ...values, notes: '' } : values, current.total, { signedIn, geoId, emailMode, postcode: postcodeMode, customFields, design })
      // P2a: the campaign that brought the shopper (last touch of the past 30 days); B15: the builder page and section.
      const attribution = withBuilderAttribution(orderAttribution())
      if (attribution) input.attribution = attribution
      const idempotencyKey = attempts.keyFor(input)
      place.mutate(
        { input, idempotencyKey },
        {
          onSuccess: (placed) => {
            attempts.reset()
            clearCheckoutDraft(draftOwner)
            navigate(`/order/${encodeURIComponent(placed.order.number)}`, { replace: true, state: { placed: true } })
          },
          onError: (error) => {
            attempts.settle(error)
            const result = handlePlacementError(error, input.expected_total)
            setProblem(result)
            setFocusRequest({ alertFirst: !result.field && result.code !== 'VALIDATION_FAILED' })
          },
        },
      )
    },
    () => {
      setProblem(null)
      setFocusRequest({ alertFirst: false })
    },
  )

  /** Applies what a failed placement tells us (fresh totals, fresh cart, field errors) and returns the message. */
  function handlePlacementError(error: unknown, expectedTotal: string): PlacementProblem {
    const result = placementProblem(error, t)
    if (!(error instanceof ApiError)) return result
    switch (error.code) {
      case 'TOTAL_CHANGED': {
        const fresh = changedPreview(error)
        if (fresh) {
          queryClient.setQueryData<CheckoutPreview>(localized(checkoutKeys.preview(settledInput), locale), fresh)
          const currency = fresh.currency ?? cart?.currency ?? null
          return {
            ...result,
            message: t('checkout.problem.totalChangedFrom', { from: formatPrice(expectedTotal, currency), to: formatPrice(fresh.total, currency) }),
          }
        }
        void queryClient.invalidateQueries({ queryKey: checkoutKeys.previewAll })
        return result
      }
      case 'CART_HAS_ISSUES': {
        const fresh = error.details.cart
        if (fresh && typeof fresh === 'object' && 'items' in fresh) setLocalizedData(queryClient, customerKeys.cart, locale, fresh)
        else void queryClient.invalidateQueries({ queryKey: customerKeys.cart })
        void queryClient.invalidateQueries({ queryKey: checkoutKeys.previewAll })
        return result
      }
      case 'INSUFFICIENT_STOCK':
      case 'CART_EMPTY':
        void queryClient.invalidateQueries({ queryKey: customerKeys.cart })
        void queryClient.invalidateQueries({ queryKey: checkoutKeys.previewAll })
        return result
      case 'SHIPPING_UNAVAILABLE':
      case 'PAYMENT_METHOD_UNAVAILABLE':
      case 'COD_NOT_AVAILABLE':
        if (result.field) form.setError(result.field, { type: 'server', message: result.message })
        void queryClient.invalidateQueries({ queryKey: checkoutKeys.previewAll })
        return result
      case 'CREDIT_NOT_AVAILABLE':
      case 'CREDIT_OVERDUE':
      case 'CREDIT_LIMIT_EXCEEDED':
        if (result.field) form.setError(result.field, { type: 'server', message: result.message })
        void queryClient.invalidateQueries({ queryKey: checkoutKeys.previewAll })
        void queryClient.invalidateQueries({ queryKey: checkoutKeys.options })
        return result
      case 'CHECKOUT_UNAVAILABLE':
      case 'GUEST_CHECKOUT_DISABLED':
        void queryClient.invalidateQueries({ queryKey: checkoutKeys.options })
        return result
      case 'PHONE_NOT_VERIFIED': {
        // The session no longer holds the confirmation (expired): the code step comes back.
        const phone = typeof error.details.phone === 'string' ? error.details.phone : phoneNumber
        setVerifiedPhones((list) => list.filter((p) => p !== phone && p !== phoneNumber))
        form.setError('phone', { type: 'server', message: result.message })
        return result
      }
      case 'VALIDATION_FAILED': {
        let mapped = false
        for (const [key, messages] of Object.entries(error.fieldErrors)) {
          const field = formFieldFor(key)
          if (field && messages[0]) {
            form.setError(field, { type: 'server', message: messages[0] })
            if (field === 'recipient_name' || field === 'address_phone') setOtherRecipient(true)
            mapped = true
          }
        }
        return mapped ? result : { ...result, message: Object.values(error.fieldErrors)[0]?.[0] ?? result.message }
      }
    }
    return result
  }

  const blocked = place.isPending || !current || updating || needsAttention || phoneBlocked
  const blockedReason = place.isPending
    ? null
    : needsAttention
      ? t('checkout.page.blockedFix')
      : updating || !current
        ? t('checkout.page.updatingTotal')
        : phoneBlocked
          ? t('checkout.page.verifyPhoneFirst')
          : null
  const phoneCheck: PhoneCheck | null = codeNeeded
    ? {
        phone: phoneValid ? phoneNumber : null,
        confirmed: phoneConfirmed,
        onVerified: (phone) => {
          setVerifiedPhones((list) => (list.includes(phone) ? list : [...list, phone]))
          form.clearErrors('phone')
        },
      }
    : null
  const recipient: Recipient = { other: otherRecipient, onChange: changeRecipient }

  return {
    form,
    customer,
    addresses,
    cart,
    emailMode,
    phoneCheck,
    pickupPoints,
    deliveryAvailable,
    pickup,
    recipient,
    divisions: divisions as GeoQuery,
    districts: districts as GeoQuery,
    areas: areaList,
    addressFields,
    paymentMethods: options.payment_methods,
    methods,
    selectedMethod,
    customFields,
    notesHidden,
    /** The totals to show (kept while a change is recomputed). */
    preview: shown,
    previewError: preview.error as unknown,
    refetchPreview: (): void => void preview.refetch(),
    updating,
    deliveryPending,
    codBlockedForNumber,
    codAdvance: codAdvanceOf(shown),
    /** CT3: the shopper's credit; null = they cannot buy on account. */
    credit: shown?.credit ?? null,
    /** A free-shipping promotion waives the delivery fee whichever method is chosen. */
    freeShipping: Boolean(cart?.free_shipping) || (shown?.promotions ?? []).some((p) => p.kind === 'shipping'),
    needsAttention,
    problem,
    /** The totals changed since the shopper last saw them: the button asks to confirm. */
    confirming: problem?.code === 'TOTAL_CHANGED',
    placing: place.isPending,
    blocked,
    blockedReason,
    submit: (): void => void onSubmit(),
    onSubmit,
    /** Around every field: a failed attempt puts the focus on the first one with an error. */
    bindRoot,
    /** The message of a failed attempt (it gets the focus when no field has an error). */
    bindAlert,
  }
}

export type CheckoutState = ReturnType<typeof useCheckoutForm>
