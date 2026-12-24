import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link, useNavigate } from 'react-router'
import { useForm, useWatch, type Resolver, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDownIcon, CircleAlertIcon, Loader2Icon, LockIcon, PencilIcon, PlusIcon, ShieldCheckIcon, ShoppingBagIcon, StoreIcon, TruckIcon, type LucideIcon } from 'lucide-react'
import { ApiError } from '@/lib/api/client'
import { isZeroDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'
import { MAX_ADDRESSES, useAddressesQuery, useDistrictsQuery, useDivisionsQuery, useMeQuery, useThanasQuery } from '../account/api'
import { FieldNamesInsideContext, FormAlert, Spinner, TextField, fieldNameClass, inputClass, primaryButtonClass, secondaryButtonClass, useFieldNamesInside } from '../account/form-controls'
import { PhoneCodeCheck, VerifiedMark } from '../account/phone-code'
import { addressFieldsOf } from '../account/address-fields'
import { ThanaPicker } from '../account/thana-picker'
import { loginPathFor } from '../account/safe-next'
import { BD_MOBILE, bdPhoneFrom } from '../account/schemas'
import { useStorefront } from '../api'
import { useCartQuery } from '../cart/api'
import { cartNeedsAttention } from '../cart/cart-helpers'
import { CouponBox } from '../cart/coupon-box'
import { couponNote } from '../cart/coupon-messages'
import { formatPrice } from '../money'
import type { MessageKey } from '../i18n/en'
import { useLocale } from '../i18n/locale'
import { checkoutKeys, customerKeys, localized, setLocalizedData } from '../store-keys'
import type { Cart, CartCoupon, CheckoutCustomField, CheckoutFieldLabels, CheckoutLabelField, CheckoutDivisionMode, CheckoutEmailMode, CheckoutPostcodeMode, CodAdvance, CheckoutOptions, CheckoutPreview, Customer, CustomerAddress, DeliveryArea, GeoId, GeoThana, PickupPoint, ShippingMethod } from '../types'
import { privatePage, useDocumentMeta } from '../use-document-meta'
import { checkoutPhoneCode, useCheckoutOptionsQuery, useCheckoutPreviewQuery, useDeliveryAreasQuery, usePlaceOrderMutation } from './api'
import { checkoutBoxClass, checkoutRootClass, checkoutRootStyle, optionClass, optionGroupClass, paymentIcon, STANDARD_CHECKOUT_LOOK, STANDARD_CHECKOUT_PARTS, type CheckoutLook, type CheckoutParts } from './checkout-look'
import { CheckoutSteps } from './checkout-steps'
import { etaLabel, feeNote, goodsTotal, methodFee } from './delivery'
import { codUnavailable, withCheckoutPhones } from './cod-availability'
import { clearCheckoutDraft, readCheckoutDraft, saveCheckoutDraft, withDraft } from './draft'
import { PlacementAttempts } from './placement-attempt'
import { changedPreview, placementProblem, type PlacementProblem } from './placement-errors'
import {
  checkoutSchemaFor,
  emailModeOf,
  CUSTOM_FIELD_MAX,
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
import { SummaryLines, SummaryTotals } from './summary-totals'
import { useDebouncedValue } from './use-debounced-value'
import { withBuilderAttribution } from '../insights/builder-attribution'
import { CodAdvanceNotice, ManualMethodNote } from '../payments/checkout-notes'
import { codAdvanceOf, isManualMethod } from '../payments/manual-methods'
import { cartData } from '../tracking/payloads'
import { track } from '../tracking/track'
import { useTrackOnce } from '../tracking/use-track-once'
import { rememberDistrict } from '../builder/audience/context'
import { storeContext } from '../builder/templates/context'
import { useTemplateEnabled } from '../builder/templates/enabled'
import type { StorePageRuntime } from '../builder/templates/runtime'
import { StoreTemplateView } from '../builder/templates/template-view'
import type { CheckoutOptionStyle, SummaryPosition } from '../builder/templates/types'
import { orderAttribution } from '../landing/attribution'

/** How long the form must be still before the summary is recomputed. */
export const PREVIEW_DEBOUNCE_MS = 250

const REGISTER_PATH = `/account/register?next=${encodeURIComponent('/checkout')}`

/**
 * /checkout: one page with contact, delivery address, delivery method, payment method and
 * notes, next to a summary the server recomputes (POST /store/checkout/preview) whenever a
 * choice that affects the price changes. Guests check out without an account unless the
 * store requires one.
 */
/** A field error to show: a client-side message key translated, a server message as it is. */
function useErrorText() {
  const { translateMessage, digits } = useLocale()
  return (message: string | undefined) => (message ? digits(translateMessage(message)) : undefined)
}

/**
 * B23c: how the checkout's content is laid out. The standard page draws its own heading; the store
 * builder's checkout template draws its own heading instead, may move or unstick the summary and
 * chooses how the parts and the delivery and payment choices look.
 */
export type CheckoutLayout = { heading: boolean; summary: SummaryPosition; sticky: boolean; look: CheckoutLook; parts: CheckoutParts }

const STANDARD_CHECKOUT_LAYOUT: CheckoutLayout = { heading: true, summary: 'right', sticky: true, look: STANDARD_CHECKOUT_LOOK, parts: STANDARD_CHECKOUT_PARTS }

/** The chosen look, read by every section of the form and the summary. */
const CheckoutLookContext = createContext<CheckoutLook>(STANDARD_CHECKOUT_LOOK)
/** CX2: the chosen helpers, read by the section headings, the note and the summary. */
const CheckoutPartsContext = createContext<CheckoutParts>(STANDARD_CHECKOUT_PARTS)
/** CF2: the store's own names for the standard fields (Settings → Checkout or the page builder). */
const CheckoutLabelsContext = createContext<CheckoutFieldLabels>({})

/**
 * CF2: a field's name — the store's (Bangla when the page is in Bangla and it has one, else
 * English) or the standard one. A store-named optional field says so as the standard names do.
 */
function useFieldLabel() {
  const { locale, t } = useLocale()
  const labels = useContext(CheckoutLabelsContext)
  return (field: CheckoutLabelField, standard: string, optional = false): string => {
    const own = labels[field]
    const named = (locale === 'bn' ? own?.bn : undefined) || own?.en
    if (!named) return standard
    return optional ? t('checkout.extra.optional', { label: named }) : named
  }
}

/** B23c: drawn from the published checkout template when there is one (its main part is CheckoutBody); the meta stays private / noindex with the route. */
export function CheckoutPage() {
  const { t } = useLocale()
  useDocumentMeta(privatePage(t('checkout.page.title')))
  const template = useTemplateEnabled('checkout')
  return template ? <CheckoutTemplate /> : <CheckoutBody layout={STANDARD_CHECKOUT_LAYOUT} />
}

function CheckoutTemplate() {
  const bootstrap = useStorefront()
  const { t } = useLocale()
  const runtime = useMemo<StorePageRuntime>(() => ({ context: { template: 'checkout', store: storeContext(bootstrap) } }), [bootstrap])
  return (
    <StoreTemplateView
      template="checkout"
      runtime={runtime}
      fallback={<CheckoutBody layout={STANDARD_CHECKOUT_LAYOUT} />}
      heading={t('checkout.page.title')}
      requires="checkout_body"
    />
  )
}

/** The checkout itself (its requests, idempotency, validation and redirects), in the given layout. */
export function CheckoutBody({ layout }: { layout: CheckoutLayout }) {
  const { t } = useLocale()
  const me = useMeQuery()
  const options = useCheckoutOptionsQuery()
  const cart = useCartQuery()
  const customer = me.data ?? null
  const addresses = useAddressesQuery(customer !== null)

  if (me.isPending || options.isPending || (!cart.data && cart.isPending)) return <Spinner label={t('checkout.page.loading')} />
  if (options.error || !options.data || (cart.error && !cart.data)) {
    // The server's reference of a failed request, so the shop can find it in its log.
    const failure = options.error ?? cart.error
    const reference = failure instanceof ApiError ? failure.requestId : null
    return (
      <CheckoutMessage layout={layout} title={t('checkout.page.loadFailedTitle')}>
        <p>{t('checkout.page.loadFailedText')}</p>
        {reference && (
          <p className="mt-2 font-mono text-xs text-sf-text/80" data-testid="checkout-load-reference">
            {t('checkout.page.loadFailedReference', { id: reference })}
          </p>
        )}
        <button
          type="button"
          className={`${primaryButtonClass} mt-4`}
          disabled={options.isFetching || cart.isFetching}
          onClick={() => {
            void options.refetch()
            void cart.refetch()
          }}
        >
          {t('common.tryAgain')}
        </button>
      </CheckoutMessage>
    )
  }
  if (cart.data?.items.length === 0 || options.data.reason === 'cart_empty') {
    return (
      <CheckoutMessage layout={layout} title={t('checkout.page.emptyTitle')} icon>
        <p>{t('checkout.page.emptyText')}</p>
        <Link to="/shop" className={`${primaryButtonClass} mt-4`}>
          {t('checkout.page.startShopping')}
        </Link>
      </CheckoutMessage>
    )
  }
  if (!options.data.available) {
    return (
      <CheckoutMessage layout={layout} title={t('checkout.page.unavailableTitle')}>
        <p>{t('checkout.page.unavailableText')}</p>
        <Link to="/cart" className={`${secondaryButtonClass} mt-4`}>
          {t('checkout.page.backToCart')}
        </Link>
      </CheckoutMessage>
    )
  }
  if (!customer && !options.data.guest_checkout) {
    return (
      <CheckoutMessage layout={layout} title={t('checkout.page.signInTitle')}>
        <p>{t('checkout.page.signInText')}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <Link to={loginPathFor('/checkout')} className={primaryButtonClass}>
            {t('checkout.page.signIn')}
          </Link>
          <Link to={REGISTER_PATH} className={secondaryButtonClass}>
            {t('checkout.page.createAccount')}
          </Link>
        </div>
      </CheckoutMessage>
    )
  }
  if (customer && addresses.isPending) return <Spinner label={t('checkout.page.loadingAddresses')} />

  return (
    <CheckoutLookContext value={layout.look}>
      <CheckoutPartsContext value={layout.parts}>
        <CheckoutLabelsContext value={options.data.field_labels ?? {}}>
          <FieldNamesInsideContext value={layout.look.labels === 'inside'}>
            <CheckoutForm key={customer?.id ?? 'guest'} layout={layout} customer={customer} addresses={customer ? (addresses.data ?? []) : []} options={options.data} cart={cart.data} />
          </FieldNamesInsideContext>
        </CheckoutLabelsContext>
      </CheckoutPartsContext>
    </CheckoutLookContext>
  )
}

/** The page wrapper: the standard page's own padding and heading, or just the content inside a template. */
const pageClass = (layout: CheckoutLayout) => (layout.heading ? 'mx-auto max-w-sf px-4 py-8 lg:py-12' : 'w-full')

function CheckoutMessage({ layout, title, icon = false, children }: { layout: CheckoutLayout; title: string; icon?: boolean; children: ReactNode }) {
  const { t } = useLocale()
  return (
    <section className={pageClass(layout)} data-testid="checkout-page">
      {layout.heading && <h1 className="text-3xl font-extrabold lg:text-4xl">{t('checkout.page.title')}</h1>}
      <div className="mt-6 flex flex-col items-center rounded-sf-card border bg-sf-surface p-8 text-center sm:p-10">
        {icon && <ShoppingBagIcon aria-hidden className="mb-4 size-14 text-sf-border" />}
        <h2 className="text-xl font-bold">{title}</h2>
        <div className="mt-2 flex flex-col items-center">{children}</div>
      </div>
    </section>
  )
}

type Form = UseFormReturn<CheckoutValues>

function CheckoutForm({ layout, customer, addresses, options, cart }: { layout: CheckoutLayout; customer: Customer | null; addresses: CustomerAddress[]; options: CheckoutOptions; cart: Cart | undefined }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { locale, t } = useLocale()
  const place = usePlaceOrderMutation()
  const [attempts] = useState(() => new PlacementAttempts())
  const [problem, setProblem] = useState<PlacementProblem | null>(null)
  const [focusRequest, setFocusRequest] = useState<{ alertFirst: boolean } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const alertRef = useRef<HTMLDivElement>(null)
  // BD1a: the store's e-mail field and SMS-code check (the options are fresh; the bootstrap is the fallback).
  const bootstrap = useStorefront()
  const emailMode = emailModeOf(options.email_field, bootstrap.checkout?.email)
  const verifyMode = options.phone_verification ?? bootstrap.checkout?.phone_verification ?? 'off'
  // TH1: the address fields as the store set them.
  const { division: divisionMode, postcode: postcodeMode, area: areaMode } = addressFieldsOf(bootstrap.checkout)
  // CF1: the store's own fields for the shopper to fill in.
  const customFields = useMemo(() => options.custom_fields ?? [], [options.custom_fields])
  const notesHidden = options.notes_field === 'hidden'
  // BD2a: a new address in a district with delivery areas needs one chosen (the areas as loaded for it).
  const resolver: Resolver<CheckoutValues> = (values, context, resolverOptions) => {
    const areas = values.address_choice === NEW_ADDRESS ? queryClient.getQueryData<DeliveryArea[]>(customerKeys.areas(values.district_id)) : undefined
    return zodResolver(checkoutSchemaFor(emailMode, { areas: (areas?.length ?? 0) > 0, division: divisionMode, postcode: postcodeMode, customFields }))(values, context, resolverOptions)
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
    // CX1: a store with one way to pay has it chosen already.
    if (!values.payment_method && options.payment_methods.length === 1) values.payment_method = options.payment_methods[0]!.code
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
    const firstInvalid = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    ;(focusRequest.alertFirst ? (alertRef.current ?? firstInvalid) : (firstInvalid ?? alertRef.current))?.focus()
  }, [focusRequest])

  const onSubmit = form.handleSubmit(
    (values) => {
      if (!current) return
      setProblem(null)
      const signedIn = customer !== null
      // CF2: a store that does not ask for a note gets none (a draft may still hold one).
      const input = toPlaceInput(notesHidden ? { ...values, notes: '' } : values, current.total, { signedIn, geoId, emailMode, postcode: postcodeMode, customFields })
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

  const placeId = useId()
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
  const confirming = problem?.code === 'TOTAL_CHANGED'
  // CX1: the sections are numbered in the order they are shown.
  let steps = 0
  const step = () => ++steps
  const formId = useId()
  const submitRef = useRef<HTMLDivElement>(null)

  return (
    <section className={cn(pageClass(layout), checkoutRootClass(layout.look))} style={checkoutRootStyle(layout.look)} data-testid="checkout-page">
      {layout.heading && <CheckoutSteps current="checkout" />}
      {layout.heading && <h1 className="text-3xl font-extrabold lg:text-4xl">{t('checkout.page.title')}</h1>}
      {!customer && (
        <p className="mt-2 text-sm">
          {t('checkout.page.haveAccount')}{' '}
          <Link to={loginPathFor('/checkout')} className="font-semibold text-sf-link underline underline-offset-4 hover:no-underline">
            {t('checkout.page.signInFaster')}
          </Link>
        </p>
      )}
      {needsAttention && (
        <p role="status" className="mt-4 flex flex-wrap items-start gap-2 rounded-sf-card bg-sf-sale/10 px-4 py-3 text-sm font-medium text-sf-sale" data-testid="checkout-cart-issues">
          <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="flex-1">{t('checkout.page.cartIssues')}</span>
          <Link to="/cart" className="font-bold underline underline-offset-4 hover:no-underline">
            {t('checkout.page.reviewCart')}
          </Link>
        </p>
      )}

      <div className={cn('mt-6 grid items-start gap-6', layout.summary === 'left' ? 'lg:grid-cols-[24rem_1fr]' : 'lg:grid-cols-[1fr_24rem]')}>
        <OrderSummaryPanel
          sticky={layout.sticky}
          preview={shown}
          error={preview.error}
          updating={updating}
          deliveryPending={deliveryPending}
          currency={shown?.currency ?? cart?.currency ?? null}
          coupon={cart?.coupon ?? null}
          cart={cart}
          onRetry={() => void preview.refetch()}
        />

        <form id={formId} ref={formRef} noValidate onSubmit={onSubmit} aria-label={t('checkout.page.formLabel')} className={cn('flex min-w-0 flex-col gap-6', layout.summary === 'right' && 'lg:order-first')}>
          <ContactSection
            step={step()}
            form={form}
            emailMode={emailMode}
            phoneCheck={
              codeNeeded
                ? {
                    phone: phoneValid ? phoneNumber : null,
                    confirmed: phoneConfirmed,
                    onVerified: (phone) => {
                      setVerifiedPhones((list) => (list.includes(phone) ? list : [...list, phone]))
                      form.clearErrors('phone')
                    },
                  }
                : null
            }
          />
          {pickupPoints.length > 0 && <FulfilmentSection step={step()} form={form} deliveryAvailable={deliveryAvailable} />}
          {pickup ? (
            <PickupSection step={step()} form={form} points={pickupPoints} />
          ) : (
            <>
              <AddressSection step={step()} form={form} recipient={{ other: otherRecipient, onChange: changeRecipient }} customer={customer} addresses={addresses} divisions={divisions} districts={districts} areas={areaList} fields={addressFields} />
              <DeliverySection
                step={step()}
                form={form}
                methods={methods}
                preview={shown}
                deliveryPending={deliveryPending}
                loading={updating && methods.length === 0}
                error={preview.error}
                currency={shown?.currency ?? null}
                freeShipping={Boolean(cart?.free_shipping) || (shown?.promotions ?? []).some((p) => p.kind === 'shipping')}
              />
            </>
          )}
          <PaymentSection step={step()} form={form} options={options} selectedMethod={selectedMethod} currency={shown?.currency ?? null} codBlockedForNumber={codBlockedForNumber} codAdvance={codAdvanceOf(shown)} />
          {customFields.length > 0 && <CustomFieldsSection step={step()} form={form} fields={customFields} />}
          {!notesHidden && <NotesSection step={step()} form={form} />}

          <div ref={submitRef} className={cn('gap-3', checkoutBoxClass(layout.look))}>
            {problem && (
              <div ref={alertRef} tabIndex={-1} role="alert" className="flex flex-col gap-1 rounded-lg bg-sf-sale/10 px-4 py-3 text-sm font-medium text-sf-sale focus:outline-2 focus:outline-sf-sale" data-testid="checkout-problem" data-code={problem.code}>
                <span>{problem.message}</span>
                {problem.link && (
                  <Link to={problem.link.to} className="font-bold underline underline-offset-4 hover:no-underline">
                    {problem.link.label}
                  </Link>
                )}
              </div>
            )}
            {shown && (
              <p className="flex justify-between gap-4 text-base lg:hidden">
                <span className="font-bold text-sf-heading">{t('checkout.page.total')}</span>
                <span className="font-heading text-xl font-extrabold text-sf-heading">{formatPrice(shown.total, shown.currency)}</span>
              </p>
            )}
            <button type="submit" disabled={blocked} aria-describedby={blockedReason ? `${placeId}-reason` : undefined} className={cn(primaryButtonClass, 'w-full')}>
              {place.isPending ? <Loader2Icon aria-hidden className="size-4 animate-spin" /> : <LockIcon aria-hidden className="size-4" />}
              {place.isPending ? t('checkout.page.placing') : confirming ? t('checkout.page.confirmNewTotal') : t('checkout.page.placeOrder')}
            </button>
            {blockedReason && (
              <p id={`${placeId}-reason`} className={cn('text-center text-sm', needsAttention && 'text-sf-sale')}>
                {blockedReason}
              </p>
            )}
            {layout.parts.trust && <TrustLine text={layout.parts.trustText} />}
          </div>
        </form>
      </div>
      {layout.parts.mobileBar && (
        <MobilePlaceBar
          target={submitRef}
          formId={formId}
          total={shown ? formatPrice(shown.total, shown.currency) : null}
          disabled={blocked}
          pending={place.isPending}
          label={confirming ? t('checkout.page.confirmNewTotal') : t('checkout.page.placeOrder')}
        />
      )}
    </section>
  )
}

/** CX1: the reassurance under the order button — the store's own words (CX2) or the standard ones. */
function TrustLine({ text }: { text: string }) {
  const { t } = useLocale()
  return (
    <p className="flex items-center justify-center gap-1.5 text-center text-xs" data-testid="checkout-trust">
      <ShieldCheckIcon aria-hidden className="size-3.5 shrink-0 text-sf-accent" />
      {text.trim() || t('checkout.page.trust')}
    </p>
  )
}

/**
 * CX1: on phones, the total and the order button stay at the bottom of the screen while the
 * shopper fills the form, until the form's own button comes into view. Browsers without
 * IntersectionObserver keep just the form's button.
 */
function MobilePlaceBar({ target, formId, total, disabled, pending, label }: { target: RefObject<HTMLDivElement | null>; formId: string; total: string | null; disabled: boolean; pending: boolean; label: string }) {
  const { t } = useLocale()
  const [hidden, setHidden] = useState(true)
  useEffect(() => {
    const element = target.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setHidden(entry?.isIntersecting ?? true))
    observer.observe(element)
    return () => observer.disconnect()
  }, [target])
  if (hidden) return null
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-sf-surface/95 px-4 py-3 shadow-[0_-4px_16px_rgb(0_0_0/0.08)] backdrop-blur lg:hidden" data-testid="checkout-mobile-bar">
      <div className="mx-auto flex max-w-sf items-center gap-3">
        {total && (
          <p className="flex flex-col leading-tight">
            <span className="text-xs">{t('checkout.page.total')}</span>
            <span className="font-heading text-lg font-extrabold text-sf-heading">{total}</span>
          </p>
        )}
        <button type="submit" form={formId} disabled={disabled} className={cn(primaryButtonClass, 'flex-1')}>
          {pending ? <Loader2Icon aria-hidden className="size-4 animate-spin" /> : <LockIcon aria-hidden className="size-4" />}
          {pending ? t('checkout.page.placing') : label}
        </button>
      </div>
    </div>
  )
}

/* Sections ------------------------------------------------------------------------------- */

const useSectionClass = () => cn('gap-4', checkoutBoxClass(useContext(CheckoutLookContext)))
const headingClass = 'font-heading text-xl font-bold text-sf-heading'
const editCartClass = 'inline-flex items-center gap-1 text-sm font-semibold text-sf-link underline-offset-4 hover:underline'

/** CX1: a section heading with its number (left out of the heading's accessible name). */
function SectionTitle({ id, step, icon: Icon, children }: { id?: string; step: number; icon?: LucideIcon; children: ReactNode }) {
  const { formatNumber } = useLocale()
  const { steps } = useContext(CheckoutPartsContext)
  return (
    <h2 id={id} className={cn(headingClass, 'flex items-center gap-2.5')}>
      {steps && (
        <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-sf-accent text-sm font-bold text-sf-accent-foreground" data-testid="checkout-step-number">
          {formatNumber(step)}
        </span>
      )}
      {Icon && <Icon aria-hidden className="size-5" />}
      {children}
    </h2>
  )
}

type PhoneCheck = { phone: string | null; confirmed: boolean; onVerified: (phone: string) => void }

function ContactSection({ step, form, emailMode, phoneCheck }: { step: number; form: Form; emailMode: CheckoutEmailMode; phoneCheck: PhoneCheck | null }) {
  const sectionClass = useSectionClass()
  const { errors } = form.formState
  const { t } = useLocale()
  const label = useFieldLabel()
  const errorText = useErrorText()
  return (
    <section aria-labelledby="checkout-contact" className={sectionClass}>
      <SectionTitle id="checkout-contact" step={step}>
        {t('checkout.contact.heading')}
      </SectionTitle>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={label('name', t('checkout.contact.fullName'))} autoComplete="name" maxLength={120} error={errorText(errors.name?.message)} className="sm:col-span-2" {...form.register('name')} />
        {emailMode !== 'hidden' && (
          <TextField
            label={emailMode === 'optional' ? label('email', t('checkout.contact.emailOptional'), true) : label('email', t('checkout.contact.email'))}
            type="email"
            autoComplete="email"
            maxLength={255}
            error={errorText(errors.email?.message)}
            hint={t('checkout.contact.emailHint')}
            {...form.register('email')}
          />
        )}
        <TextField label={label('phone', t('checkout.contact.mobile'))} type="tel" autoComplete="tel" placeholder={t('checkout.phonePlaceholder')} maxLength={20} error={errorText(errors.phone?.message)} {...form.register('phone')} />
        {phoneCheck && (
          <div className="sm:col-span-2" data-testid="checkout-phone-check">
            {phoneCheck.confirmed ? (
              <VerifiedMark label={t('checkout.verify.verified')} />
            ) : (
              <PhoneCodeCheck
                // A new number starts over.
                key={phoneCheck.phone ?? ''}
                phone={phoneCheck.phone}
                send={checkoutPhoneCode.send}
                verify={checkoutPhoneCode.verify}
                onVerified={phoneCheck.onVerified}
                intro={t('checkout.verify.intro')}
              />
            )}
          </div>
        )}
      </div>
    </section>
  )
}

type GeoQuery = { data?: { id: GeoId; name: string; name_bn: string | null }[]; isPending: boolean; isError: boolean }

/** TH1: the store's division and postcode fields, and the district's upazilas and thanas (empty = the area is typed). */
type AddressFields = { division: CheckoutDivisionMode; postcode: CheckoutPostcodeMode; thanas: GeoThana[] }

/** BD3: home delivery or pick up at a store (shown only when the store has pickup points). */
function FulfilmentSection({ step, form, deliveryAvailable }: { step: number; form: Form; deliveryAvailable: boolean }) {
  const sectionClass = useSectionClass()
  const { t } = useLocale()
  return (
    <fieldset className={sectionClass} data-testid="fulfilment-section">
      <legend className="float-left w-full">
        <SectionTitle step={step}>{t('checkout.fulfilment.heading')}</SectionTitle>
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <RadioCard value="delivery" registered={form.register('fulfilment')} invalid={undefined} disabled={!deliveryAvailable} testId="fulfilment-option">
          <span className="flex items-center gap-2 font-semibold text-sf-heading">
            <TruckIcon aria-hidden className="size-4" />
            {t('checkout.fulfilment.delivery')}
          </span>
          <span className="block text-sm">{deliveryAvailable ? t('checkout.fulfilment.deliveryHint') : t('checkout.fulfilment.deliveryUnavailable')}</span>
        </RadioCard>
        <RadioCard value="pickup" registered={form.register('fulfilment')} invalid={undefined} testId="fulfilment-option">
          <span className="flex items-center gap-2 font-semibold text-sf-heading">
            <StoreIcon aria-hidden className="size-4" />
            {t('checkout.fulfilment.pickup')}
          </span>
          <span className="block text-sm">{t('checkout.fulfilment.pickupHint')}</span>
        </RadioCard>
      </div>
    </fieldset>
  )
}

/** BD3: the store to collect the order from. */
function PickupSection({ step, form, points }: { step: number; form: Form; points: PickupPoint[] }) {
  const sectionClass = useSectionClass()
  const errors = form.formState.errors
  const errorId = useId()
  const { t } = useLocale()
  const errorText = useErrorText()
  const invalid = errors.pickup_point_id ? true : undefined
  return (
    <fieldset className={sectionClass} aria-describedby={errors.pickup_point_id ? errorId : undefined} data-testid="pickup-section">
      <legend className="float-left w-full">
        <SectionTitle step={step} icon={StoreIcon}>
          {t('checkout.pickup.heading')}
        </SectionTitle>
      </legend>
      <p className="text-sm">{t('checkout.pickup.choose')}</p>
      <div className="flex flex-col gap-3">
        {points.map((point) => (
          <RadioCard key={point.id} value={point.id} registered={form.register('pickup_point_id')} invalid={invalid} testId="pickup-option">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-semibold text-sf-heading">{point.name}</span>
              <span className="font-semibold text-sf-heading">{t('checkout.pickup.free')}</span>
            </span>
            {(point.branch.address || point.branch.phone) && (
              <span className="block text-sm">{[point.branch.address, point.branch.phone].filter(Boolean).join(' · ')}</span>
            )}
            {point.instructions && <span className="block text-xs">{point.instructions}</span>}
          </RadioCard>
        ))}
      </div>
      <p className="text-xs">{t('checkout.pickup.readyNote')}</p>
      {errors.pickup_point_id && (
        <p id={errorId} className="text-sm text-sf-sale">
          {errorText(errors.pickup_point_id.message)}
        </p>
      )}
    </fieldset>
  )
}

/** UX1: whether someone other than the contact person receives the order. */
type Recipient = { other: boolean; onChange: (other: boolean) => void }

function AddressSection({ step, form, recipient, customer, addresses, divisions, districts, areas, fields }: { step: number; form: Form; recipient: Recipient; customer: Customer | null; addresses: CustomerAddress[]; divisions: GeoQuery; districts: GeoQuery; areas: DeliveryArea[]; fields: AddressFields }) {
  const sectionClass = useSectionClass()
  const choice = useWatch({ control: form.control, name: 'address_choice' })
  const errors = form.formState.errors
  const errorId = useId()
  const { t } = useLocale()
  const errorText = useErrorText()
  const showBook = customer !== null && addresses.length > 0

  if (!showBook) {
    return (
      <section aria-labelledby="checkout-address" className={sectionClass}>
        <SectionTitle id="checkout-address" step={step}>
          {t('checkout.address.heading')}
        </SectionTitle>
        <NewAddressFields form={form} recipient={recipient} divisions={divisions} districts={districts} areas={areas} fields={fields} canSave={customer !== null} bookFull={false} />
      </section>
    )
  }

  const invalid = errors.address_choice ? true : undefined
  return (
    <fieldset className={sectionClass} aria-describedby={errors.address_choice ? errorId : undefined}>
      <legend className="float-left w-full">
        <SectionTitle step={step}>{t('checkout.address.heading')}</SectionTitle>
      </legend>
      <div className="flex flex-col gap-3">
        {addresses.map((address) => (
          <RadioCard key={address.id} value={address.id} registered={form.register('address_choice')} invalid={invalid} testId="address-option">
            <span className="flex flex-wrap items-center gap-2 font-semibold text-sf-heading">
              {address.label || address.recipient_name}
              {address.is_default_shipping && <span className="rounded-full bg-sf-accent px-2 py-0.5 text-xs font-bold text-sf-accent-foreground">{t('checkout.address.default')}</span>}
            </span>
            <span className="block text-sm">
              {address.recipient_name}, {address.address_line}, {address.area}, {address.district.name}
              {address.postcode ? ` ${address.postcode}` : ''} · {address.phone}
            </span>
          </RadioCard>
        ))}
        <RadioCard value={NEW_ADDRESS} registered={form.register('address_choice')} invalid={invalid} testId="address-option">
          <span className="font-semibold text-sf-heading">{t('checkout.address.useNew')}</span>
        </RadioCard>
      </div>
      {errors.address_choice && (
        <p id={errorId} className="text-sm text-sf-sale">
          {errorText(errors.address_choice.message)}
        </p>
      )}
      {choice === NEW_ADDRESS && <NewAddressFields form={form} recipient={recipient} divisions={divisions} districts={districts} areas={areas} fields={fields} canSave bookFull={addresses.length >= MAX_ADDRESSES} />}
    </fieldset>
  )
}

const selectClass = cn(inputClass, 'appearance-auto')

function NewAddressFields({ form, recipient, divisions, districts, areas, fields, canSave, bookFull }: { form: Form; recipient: Recipient; divisions: GeoQuery; districts: GeoQuery; areas: DeliveryArea[]; fields: AddressFields; canSave: boolean; bookFull: boolean }) {
  const { errors } = form.formState
  const { t } = useLocale()
  const label = useFieldLabel()
  const inside = useFieldNamesInside()
  const errorText = useErrorText()
  const divisionId = useWatch({ control: form.control, name: 'division_id' })
  const districtId = useWatch({ control: form.control, name: 'district_id' })
  const areaId = useWatch({ control: form.control, name: 'area_id' })
  const area = useWatch({ control: form.control, name: 'area' })
  const thanaList = areas.length === 0 && fields.thanas.length > 0
  const divisionField = form.register('division_id', {
    onChange: () => {
      form.setValue('district_id', '')
      form.setValue('area_id', '')
    },
  })
  // BD2a: another district has other areas. TH1: and other upazilas and thanas.
  const districtField = form.register('district_id', {
    onChange: () => {
      form.setValue('area_id', '')
      if (fields.thanas.length > 0) form.setValue('area', '')
    },
  })
  const divisionRequired = fields.division === 'required'
  const districtOptions = divisionId || !divisionRequired ? districts.data : []
  const districtPlaceholder = !divisionId && divisionRequired ? t('checkout.address.chooseDivisionFirst') : districts.isPending ? t('checkout.address.loading') : t('checkout.address.chooseDistrict')
  const areaField = form.register('area')

  const select = (name: 'division_id' | 'district_id' | 'area_id', label: string, value: string, options: GeoQuery['data'], placeholder: string, registered: ReturnType<Form['register']>, disabled: boolean) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`checkout-${name}`} className={fieldNameClass(inside)}>
        {label}
      </label>
      <select
        id={`checkout-${name}`}
        className={selectClass}
        disabled={disabled}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `checkout-${name}-error` : undefined}
        {...registered}
        value={value}
      >
        {/* CF3: with the names inside the boxes the empty choice names the list. */}
        <option value="">{inside ? label : placeholder}</option>
        {options?.map((option) => (
          <option key={String(option.id)} value={String(option.id)}>
            {option.name}
            {/* In Bangla the API's name already is the Bangla one. */}
            {option.name_bn && option.name_bn !== option.name ? ` (${option.name_bn})` : ''}
          </option>
        ))}
      </select>
      {errors[name] && (
        <p id={`checkout-${name}-error`} className="text-sm text-sf-sale">
          {errorText(errors[name]?.message)}
        </p>
      )}
    </div>
  )

  return (
    <div className="flex flex-col gap-4" data-testid="new-address">
      {divisions.isError && <FormAlert message={t('checkout.address.divisionsFailed')} />}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-sf-accent" checked={recipient.other} onChange={(event) => recipient.onChange(event.target.checked)} />
        {t('checkout.address.otherRecipient')}
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        {recipient.other && (
          <>
            <TextField label={label('recipient_name', t('checkout.address.recipientName'))} autoComplete="shipping name" maxLength={120} error={errorText(errors.recipient_name?.message)} {...form.register('recipient_name')} />
            <TextField
              label={label('recipient_phone', t('checkout.address.recipientMobile'))}
              type="tel"
              autoComplete="shipping tel"
              placeholder={t('checkout.phonePlaceholder')}
              maxLength={20}
              error={errorText(errors.address_phone?.message)}
              {...form.register('address_phone')}
            />
          </>
        )}
        {/* TH1: the store decides whether the division is asked for; without it the server takes the district's. */}
        {fields.division !== 'hidden' &&
          select(
            'division_id',
            label('division', t(divisionRequired ? 'checkout.address.division' : 'checkout.address.divisionOptional'), !divisionRequired),
            divisionId,
            divisions.data,
            divisions.isPending ? t('checkout.address.loading') : t('checkout.address.chooseDivision'),
            divisionField,
            !divisions.data,
          )}
        {select('district_id', label('district', t('checkout.address.district')), districtId, districtOptions, districtPlaceholder, districtField, !districtOptions || (divisionRequired && !divisionId))}
        {/* BD2a: a district with delivery areas has the shopper choose one (it can change the delivery fee). */}
        {areas.length > 0 ? (
          select('area_id', label('area', t('checkout.address.area')), areaId, areas.map((a) => ({ id: a.id, name: a.name, name_bn: null })), t('checkout.address.chooseArea'), form.register('area_id'), false)
        ) : thanaList ? (
          // TH1: the district's upazilas and thanas; "Other" opens a field to type an area not listed.
          <ThanaPicker
            key={districtId}
            id="checkout-thana"
            label={label('area', t('checkout.address.thana'))}
            thanas={fields.thanas}
            value={area}
            onChange={(value) => form.setValue('area', value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
            error={errors.area ? errorText(errors.area.message) : undefined}
            selectProps={areaField}
            typed={<TextField label={label('area', t('checkout.address.typeArea'))} maxLength={100} error={errorText(errors.area?.message)} {...areaField} />}
          />
        ) : (
          <TextField label={label('area', t('checkout.address.area'))} maxLength={100} error={errorText(errors.area?.message)} {...areaField} />
        )}
        {fields.postcode !== 'hidden' && (
          <TextField
            label={label('postcode', t('checkout.address.postcode'), true)}
            inputMode="numeric"
            autoComplete="shipping postal-code"
            maxLength={4}
            error={errorText(errors.postcode?.message)}
            {...form.register('postcode')}
          />
        )}
        <TextField
          label={label('address_line', t('checkout.address.street'))}
          autoComplete="shipping street-address"
          maxLength={255}
          placeholder={t('checkout.address.streetPlaceholder')}
          error={errorText(errors.address_line?.message)}
          className="sm:col-span-2"
          {...form.register('address_line')}
        />
      </div>
      {canSave &&
        (bookFull ? (
          <p className="text-sm">{t('checkout.address.bookFull', { max: MAX_ADDRESSES })}</p>
        ) : (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-sf-accent" {...form.register('save_address')} />
            {t('checkout.address.save')}
          </label>
        ))}
    </div>
  )
}

function DeliverySection({
  step,
  form,
  methods,
  preview,
  deliveryPending,
  loading,
  error,
  currency,
  freeShipping,
}: {
  step: number
  form: Form
  methods: ShippingMethod[]
  preview: CheckoutPreview | null
  deliveryPending: boolean
  loading: boolean
  error: unknown
  currency: string | null
  /** A free-shipping promotion waives the delivery fee whichever method is chosen. */
  freeShipping: boolean
}) {
  const sectionClass = useSectionClass()
  const look = useContext(CheckoutLookContext)
  const errors = form.formState.errors
  const errorId = useId()
  const { t } = useLocale()
  const errorText = useErrorText()
  const price = (amount: string) => formatPrice(amount, currency)
  const goods = preview ? goodsTotal(preview) : '0'
  const unavailable = error instanceof ApiError && error.code === 'SHIPPING_UNAVAILABLE'
  const invalid = errors.shipping_method_id ? true : undefined

  let body: ReactNode
  if (deliveryPending) body = <p className="text-sm">{t('checkout.delivery.chooseAddress')}</p>
  else if (unavailable || (!loading && preview && methods.length === 0)) {
    body = (
      <p className="flex items-start gap-2 text-sm font-medium text-sf-sale" data-testid="shipping-unavailable">
        <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t('checkout.delivery.notDelivered')}
      </p>
    )
  } else if (methods.length === 0) body = <p className="text-sm">{t('checkout.delivery.loading')}</p>
  else {
    body = (
      <div className={optionGroupClass(look.delivery)} style={look.accent} data-look={look.delivery}>
        {methods.map((method) => {
          const fee = methodFee(method, goods, freeShipping)
          const eta = etaLabel(method.eta_min_days, method.eta_max_days, t)
          const note = feeNote(method, fee, t, price)
          return (
            <RadioCard key={method.id} value={method.id} registered={form.register('shipping_method_id')} invalid={invalid} look={look.delivery} icon={look.icons ? TruckIcon : undefined} testId="shipping-option">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold text-sf-heading">{method.name}</span>
                <span className="font-semibold text-sf-heading">{isZeroDecimal(fee) ? t('checkout.delivery.free') : price(fee)}</span>
              </span>
              {method.description && <span className="block text-sm">{method.description}</span>}
              {note && (
                <span className="block text-xs" data-testid="shipping-fee-note">
                  {note}
                </span>
              )}
              <span className="block text-xs">
                {eta && t('checkout.delivery.eta', { eta })}
                {eta && method.free_over && !isZeroDecimal(fee) ? ' · ' : ''}
                {method.free_over && !isZeroDecimal(fee) && t('checkout.delivery.freeOver', { amount: price(method.free_over) })}
              </span>
            </RadioCard>
          )
        })}
      </div>
    )
  }

  return (
    <fieldset className={sectionClass} aria-describedby={errors.shipping_method_id ? errorId : undefined} aria-busy={loading || undefined}>
      <legend className="float-left w-full">
        <SectionTitle step={step} icon={TruckIcon}>
          {t('checkout.delivery.heading')}
        </SectionTitle>
      </legend>
      {body}
      {errors.shipping_method_id && (
        <p id={errorId} className="text-sm text-sf-sale">
          {errorText(errors.shipping_method_id.message)}
        </p>
      )}
    </fieldset>
  )
}

const PAYMENT_DESCRIPTIONS: Record<string, MessageKey> = {
  cod: 'checkout.payment.cod',
  bank_transfer: 'checkout.payment.bankTransfer',
}

function PaymentSection({
  step,
  form,
  options,
  selectedMethod,
  currency,
  codBlockedForNumber = false,
  codAdvance = null,
}: {
  step: number
  form: Form
  options: CheckoutOptions
  selectedMethod: ShippingMethod | null
  currency: string | null
  /** BD1b: the store does not allow cash on delivery for the typed number. */
  codBlockedForNumber?: boolean
  /** BD1c: the advance a cash-on-delivery order needs (paid by Send Money after placing it). */
  codAdvance?: CodAdvance | null
}) {
  const sectionClass = useSectionClass()
  const look = useContext(CheckoutLookContext)
  const errors = form.formState.errors
  const errorId = useId()
  const { t } = useLocale()
  const errorText = useErrorText()
  const invalid = errors.payment_method ? true : undefined

  return (
    <fieldset className={sectionClass} aria-describedby={errors.payment_method ? errorId : undefined}>
      <legend className="float-left w-full">
        <SectionTitle step={step}>{t('checkout.payment.heading')}</SectionTitle>
      </legend>
      {options.payment_methods.length === 0 ? (
        <p className="text-sm">{t('checkout.payment.none')}</p>
      ) : (
        <div className={optionGroupClass(look.payment)} style={look.accent} data-look={look.payment}>
          {options.payment_methods.map((method) => {
            const codBlocked = method.code === 'cod' && selectedMethod !== null && !selectedMethod.cod_allowed
            const codForbidden = method.code === 'cod' && codBlockedForNumber
            const codFee = method.code === 'cod' && !codForbidden && selectedMethod && !isZeroDecimal(selectedMethod.cod_fee) ? selectedMethod.cod_fee : null
            return (
              <RadioCard key={method.code} value={method.code} registered={form.register('payment_method')} invalid={invalid} disabled={codBlocked || codForbidden} look={look.payment} icon={look.icons ? paymentIcon(method.code) : undefined} testId="payment-option">
                <span className="block font-semibold text-sf-heading">{method.display_name}</span>
                {isManualMethod(method.code) ? (
                  <ManualMethodNote method={method} />
                ) : (
                  <span className="block text-sm">{method.code in PAYMENT_DESCRIPTIONS ? t(PAYMENT_DESCRIPTIONS[method.code]!) : ''}</span>
                )}
                {codForbidden ? (
                  <span className="block text-sm font-medium text-sf-sale" data-testid="cod-unavailable">{t('checkout.payment.codUnavailable')}</span>
                ) : (
                  codBlocked && <span className="block text-sm font-medium text-sf-sale">{t('checkout.payment.notWith', { method: selectedMethod.name })}</span>
                )}
                {codFee && <span className="block text-xs">{t('checkout.payment.codFee', { amount: formatPrice(codFee, currency) })}</span>}
                {method.code === 'cod' && !codBlocked && !codForbidden && codAdvance && <CodAdvanceNotice advance={codAdvance} currency={currency} />}
              </RadioCard>
            )
          })}
        </div>
      )}
      {errors.payment_method && (
        <p id={errorId} className="text-sm text-sf-sale">
          {errorText(errors.payment_method.message)}
        </p>
      )}
    </fieldset>
  )
}

/** CF1: the store's own fields (Online store → Settings → Checkout), required or optional. */
function CustomFieldsSection({ step, form, fields }: { step: number; form: Form; fields: CheckoutCustomField[] }) {
  const sectionClass = useSectionClass()
  const id = useId()
  const { locale, t } = useLocale()
  const inside = useFieldNamesInside()
  const errorText = useErrorText()
  const errors = form.formState.errors.custom_fields as Record<string, { message?: string } | undefined> | undefined
  return (
    <section aria-labelledby={`${id}-heading`} className={sectionClass} data-testid="checkout-custom-fields">
      <SectionTitle id={`${id}-heading`} step={step}>
        {t('checkout.extra.heading')}
      </SectionTitle>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => {
          const name = `custom_fields.${field.key}` as const
          const named = locale === 'bn' && field.label_bn ? field.label_bn : field.label
          const label = field.required ? named : t('checkout.extra.optional', { label: named })
          const message = errors?.[field.key]?.message
          const max = CUSTOM_FIELD_MAX[field.type]
          const inputId = `${id}-${field.key}`
          const messageId = `${inputId}-message`
          const common = { id: inputId, 'aria-invalid': message ? true : undefined, 'aria-required': field.required || undefined, 'aria-describedby': message ? messageId : undefined }
          if (field.type === 'text' || field.type === 'number' || field.type === 'date') {
            return (
              <TextField
                key={field.key}
                label={label}
                type={field.type === 'date' ? 'date' : 'text'}
                inputMode={field.type === 'number' ? 'decimal' : undefined}
                maxLength={max}
                aria-required={field.required || undefined}
                error={message ? errorText(message) : undefined}
                {...form.register(name)}
              />
            )
          }
          return (
            <div key={field.key} className={cn('flex flex-col gap-1.5', field.type === 'textarea' && 'sm:col-span-2')}>
              <label htmlFor={inputId} className={fieldNameClass(inside)}>
                {label}
              </label>
              {field.type === 'select' ? (
                <select className={selectClass} {...common} {...form.register(name)}>
                  <option value="">{inside ? label : t('checkout.extra.choose')}</option>
                  {field.options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              ) : (
                <textarea rows={3} maxLength={max} className={inputClass} placeholder={inside ? label : undefined} {...common} {...form.register(name)} />
              )}
              {message && (
                <p id={messageId} className="text-sm text-sf-sale">
                  {errorText(message)}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function NotesSection({ step, form }: { step: number; form: Form }) {
  const sectionClass = useSectionClass()
  const id = useId()
  const { t } = useLocale()
  const label = useFieldLabel()
  const notesName = label('notes', t('checkout.notes.label'))
  const inside = useFieldNamesInside()
  const error = useErrorText()(form.formState.errors.notes?.message)
  // CX1: the note is optional, so it opens on request (open already when there is one, or when
  // the store's checkout design shows it open — CX2).
  const { notesOpen } = useContext(CheckoutPartsContext)
  const [opened, setOpen] = useState(() => notesOpen || (form.getValues('notes') ?? '') !== '')
  // A note the server refused is shown with its message.
  const open = opened || Boolean(error)
  // Opened by the shopper: the focus goes into the field as it appears (not when it starts open).
  const focusWhenShown = useRef(false)
  const notesField = form.register('notes')
  return (
    <section aria-labelledby={`${id}-heading`} className={sectionClass}>
      <SectionTitle id={`${id}-heading`} step={step}>
        {t('checkout.notes.heading')}
      </SectionTitle>
      {!open ? (
        <button
          type="button"
          className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-sf-link underline-offset-4 hover:underline"
          onClick={() => {
            focusWhenShown.current = true
            setOpen(true)
          }}
        >
          <PlusIcon aria-hidden className="size-4" />
          {t('checkout.notes.add')}
        </button>
      ) : (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id} className={fieldNameClass(inside)}>
            {notesName}
          </label>
          <textarea
            id={id}
            rows={3}
            maxLength={500}
            className={inputClass}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-message`}
            placeholder={inside ? notesName : t('checkout.notes.placeholder')}
            {...notesField}
            ref={(element) => {
              notesField.ref(element)
              if (element && focusWhenShown.current) {
                focusWhenShown.current = false
                element.focus()
              }
            }}
          />
          <p id={`${id}-message`} className={cn('text-sm', error && 'text-sf-sale')}>
            {error ?? t('checkout.notes.hint', { max: 500 })}
          </p>
        </div>
      )}
    </section>
  )
}

function RadioCard({
  value,
  registered,
  invalid,
  disabled = false,
  look = 'cards',
  icon: Icon,
  testId,
  children,
}: {
  value: string
  registered: ReturnType<Form['register']>
  invalid: true | undefined
  disabled?: boolean
  look?: CheckoutOptionStyle
  icon?: LucideIcon
  testId?: string
  children: ReactNode
}) {
  return (
    <label className={cn(optionClass(look), disabled && 'cursor-not-allowed opacity-60')} data-testid={testId}>
      <input type="radio" value={value} disabled={disabled} aria-invalid={invalid} className="mt-1 size-4 shrink-0 accent-sf-accent" {...registered} />
      {Icon && <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-sf-accent" />}
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  )
}

/* Summary -------------------------------------------------------------------------------- */

function OrderSummaryPanel({
  sticky,
  preview,
  error,
  updating,
  deliveryPending,
  currency,
  coupon,
  cart,
  sample = false,
  onRetry,
}: {
  /** B23c: the summary follows the page on wide screens (the standard page: yes). */
  sticky: boolean
  preview: CheckoutPreview | null
  error: unknown
  updating: boolean
  deliveryPending: boolean
  currency: string | null
  /** The cart's coupon: when it is not used in these totals, the summary says why. */
  coupon: CartCoupon | null
  /** CX1: the live cart (a coupon code can be added here); none on the builder's sample. */
  cart?: Cart
  /** CX2: the builder's sample shows "Edit cart" and the coupon field as they will look. */
  sample?: boolean
  onRetry: () => void
}) {
  const sectionClass = useSectionClass()
  const parts = useContext(CheckoutPartsContext)
  const [open, setOpen] = useState(false)
  const contentId = useId()
  const { t } = useLocale()
  const total = preview ? formatPrice(preview.total, currency) : null
  const problem = useMemo(() => (error && !preview ? placementProblem(error, t) : null), [error, preview, t])

  return (
    <aside
      aria-labelledby="checkout-summary-heading"
      className={cn(sectionClass, sticky && 'lg:sticky lg:top-40')}
      data-testid="order-summary"
      aria-busy={updating || undefined}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="checkout-summary-heading" className={headingClass}>
            {t('checkout.summary.heading')}
          </h2>
          {parts.editCart && cart && (
            <Link to="/cart" className={editCartClass} data-testid="summary-edit-cart">
              <PencilIcon aria-hidden className="size-3.5" />
              {t('checkout.summary.editCart')}
            </Link>
          )}
          {parts.editCart && sample && (
            <span className={editCartClass} data-testid="summary-edit-cart">
              <PencilIcon aria-hidden className="size-3.5" />
              {t('checkout.summary.editCart')}
            </span>
          )}
        </div>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-sf-accent lg:hidden"
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? t('checkout.summary.hide') : t('checkout.summary.show')}
          {total && <span className="text-sf-heading">{total}</span>}
          <ChevronDownIcon aria-hidden className={cn('size-4 transition', open && 'rotate-180')} />
        </button>
      </div>
      {/* Announces the new total after every recomputation. */}
      <p className="sr-only" aria-live="polite" data-testid="summary-announcement">
        {total ? t('checkout.summary.announcement', { total }) : ''}
      </p>
      <div id={contentId} className={cn('flex-col gap-4', open ? 'flex' : 'hidden lg:flex', updating && 'opacity-70 transition-opacity')}>
        {preview ? (
          <>
            <SummaryLines lines={preview.lines} currency={currency} />
            <SummaryTotals amounts={preview} currency={currency} deliveryPending={deliveryPending} />
            {coupon && !coupon.applied && (
              <p className="flex items-start gap-2 rounded-lg bg-sf-sale/10 px-3 py-2 text-xs font-medium text-sf-sale" data-testid="summary-coupon-note">
                <CircleAlertIcon aria-hidden className="mt-px size-3.5 shrink-0" />
                <span>
                  {t('checkout.summary.couponNotApplied', { code: coupon.code, note: couponNote(coupon, t) ?? '' })}{' '}
                  <Link to="/cart" className="font-bold underline underline-offset-4 hover:no-underline">
                    {t('checkout.summary.changeInCart')}
                  </Link>
                </span>
              </p>
            )}
            {/* CX1: a code can still be added here; one already on the cart is changed in the cart. */}
            {parts.coupon && cart && !cart.coupon && <CouponBox cart={cart} compact />}
            {parts.coupon && sample && (
              <span className="self-start text-sm font-semibold text-sf-link underline underline-offset-4" data-testid="sample-coupon">
                {t('cart.coupon.haveCode')}
              </span>
            )}
          </>
        ) : problem ? (
          <div className="text-sm">
            <p role="alert">{problem.code === 'RETRY' ? t('checkout.summary.loadFailed') : problem.message}</p>
            <button type="button" className={`${secondaryButtonClass} mt-3`} onClick={onRetry}>
              {t('common.tryAgain')}
            </button>
          </div>
        ) : (
          <div role="status" className="grid place-items-center py-8">
            <span className="size-8 animate-spin rounded-full border-4 border-sf-border border-t-sf-accent" aria-hidden />
            <span className="sr-only">{t('checkout.summary.loading')}</span>
          </div>
        )}
      </div>
    </aside>
  )
}

/* B23c: the editor canvas's checkout ------------------------------------------------------- */

const noop = () => {}

/**
 * The checkout as the store builder's canvas draws it: the same sections, radio cards and summary
 * in the template's layout, filled from a made-up preview — every control disabled, no queries, no
 * requests and a submit that does nothing. CF3: the fields as the store set them (the editor puts
 * its checkout field settings in the canvas bootstrap): the fields switched off are left out, the
 * store's names and own fields are shown, and the design's boxes, inputs and names apply.
 */
export function CheckoutSample({ layout, preview, payments }: { layout: CheckoutLayout; preview: CheckoutPreview; payments: readonly { code: string; name: string }[] }) {
  const { checkout } = useStorefront()
  return (
    <CheckoutLookContext value={layout.look}>
      <CheckoutPartsContext value={layout.parts}>
        <CheckoutLabelsContext value={checkout?.field_labels ?? {}}>
          <FieldNamesInsideContext value={layout.look.labels === 'inside'}>
            <SampleForm layout={layout} preview={preview} payments={payments} />
          </FieldNamesInsideContext>
        </CheckoutLabelsContext>
      </CheckoutPartsContext>
    </CheckoutLookContext>
  )
}

function SampleForm({ layout, preview, payments }: { layout: CheckoutLayout; preview: CheckoutPreview; payments: readonly { code: string; name: string }[] }) {
  const { locale, t } = useLocale()
  const { checkout } = useStorefront()
  const label = useFieldLabel()
  const inside = useFieldNamesInside()
  const id = useId()
  const price = (amount: string) => formatPrice(amount, preview.currency)
  const look = layout.look
  const sectionClass = cn('gap-4', checkoutBoxClass(look))
  const email = checkout?.email ?? 'optional'
  const division = checkout?.division ?? 'optional'
  const postcode = checkout?.postcode ?? 'optional'
  const customFields = checkout?.custom_fields ?? []
  const notesShown = checkout?.notes !== 'hidden'
  const notesName = label('notes', t('checkout.notes.label'))
  let steps = 0
  const step = () => ++steps
  const option = (group: 'delivery' | 'payment', value: string, checked: boolean, Icon: LucideIcon, title: ReactNode, text: ReactNode) => (
    <label key={value} className={optionClass(look[group])}>
      <input type="radio" name={`${id}-${group}`} value={value} defaultChecked={checked} className="mt-1 size-4 shrink-0 accent-sf-accent" />
      {look.icons && <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-sf-accent" />}
      <span className="min-w-0 flex-1">
        {title}
        <span className="block text-sm">{text}</span>
      </span>
    </label>
  )
  return (
    <section className={cn(pageClass(layout), checkoutRootClass(look))} style={checkoutRootStyle(look)} data-testid="checkout-sample">
      <p role="note" className="rounded-sf-card border border-dashed border-sf-border px-4 py-2 text-sm">
        {t('content.builder.template.sampleCheckout')}
      </p>
      <div className={cn('mt-6 grid items-start gap-6', layout.summary === 'left' ? 'lg:grid-cols-[24rem_1fr]' : 'lg:grid-cols-[1fr_24rem]')}>
        <OrderSummaryPanel sticky={layout.sticky} preview={preview} error={null} updating={false} deliveryPending={false} currency={preview.currency} coupon={null} sample onRetry={noop} />
        <form noValidate aria-label={t('checkout.page.formLabel')} onSubmit={(event) => event.preventDefault()} className={cn('flex min-w-0 flex-col gap-6', layout.summary === 'right' && 'lg:order-first')}>
          <fieldset disabled className="contents">
            <section className={sectionClass} data-testid="sample-contact">
              <SectionTitle step={step()}>{t('checkout.contact.heading')}</SectionTitle>
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label={label('name', t('checkout.contact.fullName'))} className="sm:col-span-2" />
                {email !== 'hidden' && (
                  <TextField label={email === 'optional' ? label('email', t('checkout.contact.emailOptional'), true) : label('email', t('checkout.contact.email'))} type="email" />
                )}
                <TextField label={label('phone', t('checkout.contact.mobile'))} type="tel" placeholder={t('checkout.phonePlaceholder')} />
              </div>
            </section>
            <section className={sectionClass} data-testid="sample-address">
              <SectionTitle step={step()}>{t('checkout.address.heading')}</SectionTitle>
              <div className="grid gap-4 sm:grid-cols-2">
                {division !== 'hidden' && <TextField label={label('division', t(division === 'required' ? 'checkout.address.division' : 'checkout.address.divisionOptional'), division !== 'required')} />}
                <TextField label={label('district', t('checkout.address.district'))} />
                <TextField label={label('area', t('checkout.address.area'))} />
                {postcode !== 'hidden' && <TextField label={label('postcode', t('checkout.address.postcode'), true)} inputMode="numeric" />}
                <TextField label={label('address_line', t('checkout.address.street'))} placeholder={t('checkout.address.streetPlaceholder')} className="sm:col-span-2" />
              </div>
            </section>
            <section className={sectionClass}>
              <SectionTitle step={step()} icon={TruckIcon}>
                {t('checkout.delivery.heading')}
              </SectionTitle>
              <div className={optionGroupClass(look.delivery)} style={look.accent} data-look={look.delivery} data-testid="sample-delivery">
                {preview.shipping_methods.map((method) =>
                  option(
                    'delivery',
                    method.id,
                    method.id === preview.shipping_method_id,
                    TruckIcon,
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold text-sf-heading">
                      <span>{method.name}</span>
                      <span>{price(method.fee)}</span>
                    </span>,
                    t('checkout.delivery.eta', { eta: etaLabel(method.eta_min_days, method.eta_max_days, t) ?? '' }),
                  ),
                )}
              </div>
            </section>
            <section className={sectionClass}>
              <SectionTitle step={step()}>{t('checkout.payment.heading')}</SectionTitle>
              <div className={optionGroupClass(look.payment)} style={look.accent} data-look={look.payment} data-testid="sample-payment">
                {payments.map(({ code, name }) =>
                  option('payment', code, code === preview.payment_method, paymentIcon(code), <span className="block font-semibold text-sf-heading">{name}</span>, code in PAYMENT_DESCRIPTIONS ? t(PAYMENT_DESCRIPTIONS[code]!) : ''),
                )}
              </div>
            </section>
            {customFields.length > 0 && (
              <section className={sectionClass} data-testid="sample-custom-fields">
                <SectionTitle step={step()}>{t('checkout.extra.heading')}</SectionTitle>
                <div className="grid gap-4 sm:grid-cols-2">
                  {customFields.map((field) => {
                    const named = locale === 'bn' && field.label_bn ? field.label_bn : field.label
                    const name = field.required ? named : t('checkout.extra.optional', { label: named })
                    return field.type === 'textarea' ? (
                      <div key={field.key} className="flex flex-col gap-1.5 sm:col-span-2">
                        <label htmlFor={`${id}-${field.key}`} className={fieldNameClass(inside)}>
                          {name}
                        </label>
                        <textarea id={`${id}-${field.key}`} rows={3} className={inputClass} placeholder={inside ? name : undefined} />
                      </div>
                    ) : (
                      <TextField key={field.key} label={name} type={field.type === 'date' ? 'date' : 'text'} />
                    )
                  })}
                </div>
              </section>
            )}
            {notesShown && (
              <section className={sectionClass}>
                <SectionTitle step={step()}>{t('checkout.notes.heading')}</SectionTitle>
                {layout.parts.notesOpen ? (
                  <div className="flex flex-col gap-1.5" data-testid="sample-notes">
                    <label htmlFor={`${id}-notes`} className={fieldNameClass(inside)}>
                      {notesName}
                    </label>
                    <textarea id={`${id}-notes`} rows={3} className={inputClass} placeholder={inside ? notesName : t('checkout.notes.placeholder')} />
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-sf-link" data-testid="sample-notes-add">
                    <PlusIcon aria-hidden className="size-4" />
                    {t('checkout.notes.add')}
                  </span>
                )}
              </section>
            )}
            <div className={cn('gap-3', checkoutBoxClass(look))}>
              <button type="submit" className={cn(primaryButtonClass, 'w-full')}>
                <LockIcon aria-hidden className="size-4" />
                {t('checkout.page.placeOrder')}
              </button>
              {layout.parts.trust && <TrustLine text={layout.parts.trustText} />}
            </div>
          </fieldset>
        </form>
      </div>
    </section>
  )
}
