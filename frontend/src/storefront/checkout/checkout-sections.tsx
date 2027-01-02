import { Fragment, useContext, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import { useWatch } from 'react-hook-form'
import { ChevronDownIcon, CircleAlertIcon, Loader2Icon, LockIcon, PencilIcon, PlusIcon, ShieldCheckIcon, StoreIcon, TruckIcon, type LucideIcon } from 'lucide-react'
import { ApiError } from '@/lib/api/client'
import { isZeroDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'
import { MAX_ADDRESSES } from '../account/api'
import { FormAlert, TextField, fieldNameClass, inputClass, primaryButtonClass, secondaryButtonClass, useFieldNamesInside } from '../account/form-controls'
import { PhoneCodeCheck, VerifiedMark } from '../account/phone-code'
import { loginPathFor } from '../account/safe-next'
import { ThanaPicker } from '../account/thana-picker'
import type { CheckoutFieldPhoneWidth, CheckoutFieldWidth, CheckoutPartField } from '../builder/templates/checkout-parts'
import type { CheckoutOptionStyle } from '../builder/templates/types'
import { CouponBox } from '../cart/coupon-box'
import { couponNote } from '../cart/coupon-messages'
import { useLocale } from '../i18n/locale'
import { formatPrice } from '../money'
import { CodAdvanceNotice, CreditNote, ManualMethodNote } from '../payments/checkout-notes'
import { isManualMethod } from '../payments/manual-methods'
import type { Cart, CartCoupon, CheckoutCustomField, CheckoutEmailMode, CheckoutOptions, CheckoutPreview, CodAdvance, Customer, CustomerAddress, DeliveryArea, PickupPoint, ShippingMethod } from '../types'
import { checkoutPhoneCode } from './api'
import { CheckoutFieldsContext, CheckoutOwnFieldsContext, CheckoutHeadingContext, CheckoutLookContext, CheckoutPartsContext, ownTexts, useErrorText, useFieldLabel, type AddressFields, type CheckoutFormApi, type GeoQuery, type PhoneCheck, type Recipient } from './checkout-context'
import { checkoutBoxClass, optionClass, optionGroupClass, PAYMENT_DESCRIPTIONS, paymentIcon } from './checkout-look'
import { etaLabel, feeNote, goodsTotal, methodFee } from './delivery'
import { placementProblem } from './placement-errors'
import { CUSTOM_FIELD_MAX, NEW_ADDRESS } from './schema'
import { SummaryLines, SummaryTotals } from './summary-totals'
import type { CheckoutState } from './use-checkout-form'

/*
 * The checkout's sections — contact, address, delivery, payment, the store's own fields, the note,
 * the summary and the order button's helpers. The standard page (./checkout-page) stacks them in
 * one form; a checkout design made of parts (./checkout-parts) places each on its own. They only
 * draw: what they show and do comes from the checkout form (./use-checkout-form).
 */

/** CX1: the reassurance under the order button — the store's own words (CX2) or the standard ones. */
export function TrustLine({ text }: { text: string }) {
  const { t } = useLocale()
  return (
    <p className="flex items-center justify-center gap-1.5 text-center text-xs" data-testid="checkout-trust">
      <ShieldCheckIcon aria-hidden className="size-3.5 shrink-0 text-sf-accent" />
      {text.trim() || t('checkout.page.trust')}
    </p>
  )
}

/** Guests can sign in for a faster checkout. */
export function SignInFaster({ className }: { className?: string }) {
  const { t } = useLocale()
  return (
    <p className={cn('text-sm', className)}>
      {t('checkout.page.haveAccount')}{' '}
      <Link to={loginPathFor('/checkout')} className="font-semibold text-sf-link underline underline-offset-4 hover:no-underline">
        {t('checkout.page.signInFaster')}
      </Link>
    </p>
  )
}

/** Something in the cart must be put right before the order can be placed. */
export function CartIssues({ className }: { className?: string }) {
  const { t } = useLocale()
  return (
    <p role="status" className={cn('flex flex-wrap items-start gap-2 rounded-sf-card bg-sf-sale/10 px-4 py-3 text-sm font-medium text-sf-sale', className)} data-testid="checkout-cart-issues">
      <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="flex-1">{t('checkout.page.cartIssues')}</span>
      <Link to="/cart" className="font-bold underline underline-offset-4 hover:no-underline">
        {t('checkout.page.reviewCart')}
      </Link>
    </p>
  )
}

/** What the order button says now: its own words (CB1) or the standard ones, or that the new total needs a yes. */
const useOrderButtonText = ({ placing, confirming }: Pick<CheckoutState, 'placing' | 'confirming'>, label = '') => {
  const { t } = useLocale()
  return placing ? t('checkout.page.placing') : confirming ? t('checkout.page.confirmNewTotal') : label || t('checkout.page.placeOrder')
}

/**
 * The end of the checkout: what went wrong last time, the total on phones and the order button with
 * the reason it is off. In the standard form the button submits the form; CB1: in a design made of
 * parts (`own`) there is no form around it, so it places the order itself.
 */
export function PlaceOrder({ checkout, own }: { checkout: Pick<CheckoutState, 'problem' | 'preview' | 'placing' | 'confirming' | 'blocked' | 'blockedReason' | 'needsAttention' | 'bindAlert' | 'submit'>; own?: { label: string; className: string; style: CSSProperties | undefined } }) {
  const id = useId()
  const { t } = useLocale()
  const { problem, preview, placing, blocked, blockedReason, needsAttention, bindAlert } = checkout
  const text = useOrderButtonText(checkout, own?.label)
  return (
    <>
      {problem && (
        <div ref={bindAlert} tabIndex={-1} role="alert" className="flex flex-col gap-1 rounded-lg bg-sf-sale/10 px-4 py-3 text-sm font-medium text-sf-sale focus:outline-2 focus:outline-sf-sale" data-testid="checkout-problem" data-code={problem.code}>
          <span>{problem.message}</span>
          {problem.link && (
            <Link to={problem.link.to} className="font-bold underline underline-offset-4 hover:no-underline">
              {problem.link.label}
            </Link>
          )}
        </div>
      )}
      {preview && (
        <p className="flex justify-between gap-4 text-base lg:hidden">
          <span className="font-bold text-sf-heading">{t('checkout.page.total')}</span>
          <span className="font-heading text-xl font-extrabold text-sf-heading">{formatPrice(preview.total, preview.currency)}</span>
        </p>
      )}
      <button
        type={own ? 'button' : 'submit'}
        onClick={own ? checkout.submit : undefined}
        disabled={blocked}
        aria-describedby={blockedReason ? `${id}-reason` : undefined}
        className={cn(primaryButtonClass, own ? own.className : 'w-full')}
        style={own?.style}
      >
        {placing ? <Loader2Icon aria-hidden className="size-4 animate-spin" /> : <LockIcon aria-hidden className="size-4" />}
        {own ? <span>{text}</span> : text}
      </button>
      {blockedReason && (
        <p id={`${id}-reason`} className={cn('text-center text-sm', needsAttention && 'text-sf-sale')}>
          {blockedReason}
        </p>
      )}
    </>
  )
}

/**
 * CX1: on phones, the total and the order button stay at the bottom of the screen while the
 * shopper fills the form, until the form's own button comes into view. Browsers without
 * IntersectionObserver keep just the form's button. CB1: without a form around the checkout
 * (`formId` absent) the button places the order itself.
 */
export function MobilePlaceBar({ target, formId, checkout, label }: { target: RefObject<HTMLElement | null>; formId?: string; checkout: Pick<CheckoutState, 'preview' | 'placing' | 'confirming' | 'blocked' | 'submit'>; label?: string }) {
  const { t } = useLocale()
  const text = useOrderButtonText(checkout, label)
  const total = checkout.preview ? formatPrice(checkout.preview.total, checkout.preview.currency) : null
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
        <button type={formId ? 'submit' : 'button'} form={formId} onClick={formId ? undefined : checkout.submit} disabled={checkout.blocked} className={cn(primaryButtonClass, 'flex-1')}>
          {checkout.placing ? <Loader2Icon aria-hidden className="size-4 animate-spin" /> : <LockIcon aria-hidden className="size-4" />}
          {text}
        </button>
      </div>
    </div>
  )
}

/* Sections ------------------------------------------------------------------------------- */

const useSectionClass = () => cn('gap-4', checkoutBoxClass(useContext(CheckoutLookContext)))
const headingClass = 'font-heading text-xl font-bold text-sf-heading'
const editCartClass = 'inline-flex items-center gap-1 text-sm font-semibold text-sf-link underline-offset-4 hover:underline'

/**
 * CX1: a section heading with its number (left out of the heading's accessible name). CB1: a part
 * placed on its own (`step` null) counts itself down the page, and may have its own heading
 * (`own`: the part's main heading) or none to see — it is then still read out.
 */
export function SectionTitle({ id, step, icon: Icon, own = false, children }: { id?: string; step: number | null; icon?: LucideIcon; own?: boolean; children: ReactNode }) {
  const { locale, formatNumber } = useLocale()
  const { steps } = useContext(CheckoutPartsContext)
  const { title, showTitle } = useContext(CheckoutHeadingContext)
  return (
    <h2 id={id} className={showTitle ? cn(headingClass, 'flex items-center gap-2.5') : 'sr-only'}>
      {steps && showTitle && (
        <span
          aria-hidden
          className={cn('grid size-7 shrink-0 place-items-center rounded-full bg-sf-accent text-sm font-bold text-sf-accent-foreground', step === null && (locale === 'bn' ? 'sf-step-count-bn' : 'sf-step-count'))}
          data-testid="checkout-step-number"
        >
          {step === null ? null : formatNumber(step)}
        </span>
      )}
      {Icon && showTitle && <Icon aria-hidden className="size-5" />}
      {(own && title) || children}
    </h2>
  )
}

/**
 * CB2: the standard fields of a section, in the design's order with their widths — or as the
 * standard page has them. `fields` draws each one the store asks for.
 */
function FieldGrid({ before, fields, after }: { before?: ReactNode; fields: Partial<Record<CheckoutPartField['id'], (own: { className?: string; field: CheckoutPartField | null }) => ReactNode>>; after?: ReactNode }) {
  const design = useContext(CheckoutFieldsContext)
  const own = useContext(CheckoutOwnFieldsContext)
  if (!design) {
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        {before}
        {Object.entries(fields).map(([id, draw]) => (
          <Fragment key={id}>{draw({ className: id === 'name' || id === 'address_line' ? 'sm:col-span-2' : undefined, field: null })}</Fragment>
        ))}
        {after}
      </div>
    )
  }
  // CB4: the store's own inputs between them (one after a field this part does not have: at the end).
  const at = (place: string) => own.filter((input) => input.place === place).map((input) => input.node)
  const starts = (place: string) => place.endsWith('_start')
  const fieldIds = design.map((field) => field.id as string)
  return (
    <OwnFieldGrid>
      {own.filter((input) => starts(input.place)).map((input) => input.node)}
      {before && <div className="col-span-6 grid gap-4 sm:grid-cols-2">{before}</div>}
      {design.map((field) => {
        const draw = fields[field.id]
        return (
          <Fragment key={field.id}>
            {draw && (
              // The builder's canvas: a click on the field opens its card.
              <div className={cn('flex min-w-0 flex-col gap-4', fieldWidthClass(field.width, field.phone_width))} data-builder-item={field.id}>
                {draw({ field })}
              </div>
            )}
            {at(field.id)}
          </Fragment>
        )
      })}
      {own.filter((input) => !starts(input.place) && !fieldIds.includes(input.place)).map((input) => input.node)}
      {after && <div className="col-span-6">{after}</div>}
    </OwnFieldGrid>
  )
}

/** The rows of a part's box: six columns, so halves and thirds fit (an input marked in a draft takes a whole row). */
export function OwnFieldGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-6 gap-4 [&>[data-node-state]]:col-span-6">{children}</div>
}

const WIDTHS: Record<CheckoutFieldWidth, string> = { full: 'sm:col-span-6', half: 'sm:col-span-3', third: 'sm:col-span-2', two_thirds: 'sm:col-span-4' }
const PHONE_WIDTHS: Record<CheckoutFieldPhoneWidth, string> = { full: 'col-span-6', half: 'col-span-3' }
export const fieldWidthClass = (width: CheckoutFieldWidth, phone: CheckoutFieldPhoneWidth) => cn(PHONE_WIDTHS[phone], WIDTHS[width])

export function ContactSection({ step, form, emailMode, phoneCheck }: { step: number | null; form: CheckoutFormApi; emailMode: CheckoutEmailMode; phoneCheck: PhoneCheck | null }) {
  const sectionClass = useSectionClass()
  const { errors } = form.formState
  const { t } = useLocale()
  const label = useFieldLabel()
  const errorText = useErrorText()
  return (
    <section aria-labelledby="checkout-contact" className={sectionClass}>
      <SectionTitle own id="checkout-contact" step={step}>
        {t('checkout.contact.heading')}
      </SectionTitle>
      <FieldGrid
        fields={{
          name: ({ className, field }) => (
            <TextField label={label('name', t('checkout.contact.fullName'), false, field)} {...ownTexts(field)} autoComplete="name" maxLength={120} error={errorText(errors.name?.message)} className={className} {...form.register('name')} />
          ),
          ...(emailMode !== 'hidden' && {
            email: ({ field }) => (
              <TextField
                label={emailMode === 'optional' ? label('email', t('checkout.contact.emailOptional'), true, field) : label('email', t('checkout.contact.email'), false, field)}
                {...ownTexts(field, { help: t('checkout.contact.emailHint') })}
                type="email"
                autoComplete="email"
                maxLength={255}
                error={errorText(errors.email?.message)}
                {...form.register('email')}
              />
            ),
          }),
          phone: ({ field }) => (
            <TextField label={label('phone', t('checkout.contact.mobile'), false, field)} {...ownTexts(field, { placeholder: t('checkout.phonePlaceholder') })} type="tel" autoComplete="tel" maxLength={20} error={errorText(errors.phone?.message)} {...form.register('phone')} />
          ),
        }}
        after={
          phoneCheck && (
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
          )
        }
      />
    </section>
  )
}

/** BD3: home delivery or pick up at a store (shown only when the store has pickup points). */
export function FulfilmentSection({ step, form, deliveryAvailable }: { step: number | null; form: CheckoutFormApi; deliveryAvailable: boolean }) {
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
export function PickupSection({ step, form, points }: { step: number | null; form: CheckoutFormApi; points: PickupPoint[] }) {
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

export function AddressSection({ step, form, recipient, customer, addresses, divisions, districts, areas, fields }: { step: number | null; form: CheckoutFormApi; recipient: Recipient; customer: Customer | null; addresses: CustomerAddress[]; divisions: GeoQuery; districts: GeoQuery; areas: DeliveryArea[]; fields: AddressFields }) {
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
        <SectionTitle own id="checkout-address" step={step}>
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
        <SectionTitle own step={step}>{t('checkout.address.heading')}</SectionTitle>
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

function NewAddressFields({ form, recipient, divisions, districts, areas, fields, canSave, bookFull }: { form: CheckoutFormApi; recipient: Recipient; divisions: GeoQuery; districts: GeoQuery; areas: DeliveryArea[]; fields: AddressFields; canSave: boolean; bookFull: boolean }) {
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

  const select = (name: 'division_id' | 'district_id' | 'area_id', label: string, value: string, options: GeoQuery['data'], placeholder: string, registered: ReturnType<CheckoutFormApi['register']>, disabled: boolean, field: CheckoutPartField | null) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`checkout-${name}`} className={fieldNameClass(inside)}>
        {label}
      </label>
      <select
        id={`checkout-${name}`}
        className={selectClass}
        disabled={disabled}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `checkout-${name}-error` : field?.help ? `checkout-${name}-help` : undefined}
        {...registered}
        value={value}
      >
        {/* CF3: with the names inside the boxes the empty choice names the list. */}
        <option value="">{inside ? label : field?.placeholder || placeholder}</option>
        {options?.map((option) => (
          <option key={String(option.id)} value={String(option.id)}>
            {option.name}
            {/* In Bangla the API's name already is the Bangla one. */}
            {option.name_bn && option.name_bn !== option.name ? ` (${option.name_bn})` : ''}
          </option>
        ))}
      </select>
      {errors[name] ? (
        <p id={`checkout-${name}-error`} className="text-sm text-sf-sale">
          {errorText(errors[name]?.message)}
        </p>
      ) : (
        field?.help && (
          <p id={`checkout-${name}-help`} className="text-sm">
            {field.help}
          </p>
        )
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
      <FieldGrid
        before={
          recipient.other && (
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
          )
        }
        fields={{
          // TH1: the store decides whether the division is asked for; without it the server takes the district's.
          ...(fields.division !== 'hidden' && {
            division: ({ field }) =>
              select(
                'division_id',
                label('division', t(divisionRequired ? 'checkout.address.division' : 'checkout.address.divisionOptional'), !divisionRequired, field),
                divisionId,
                divisions.data,
                divisions.isPending ? t('checkout.address.loading') : t('checkout.address.chooseDivision'),
                divisionField,
                !divisions.data,
                field,
              ),
          }),
          district: ({ field }) => select('district_id', label('district', t('checkout.address.district'), false, field), districtId, districtOptions, districtPlaceholder, districtField, !districtOptions || (divisionRequired && !divisionId), field),
          // BD2a: a district with delivery areas has the shopper choose one (it can change the delivery fee).
          area: ({ field }) =>
            areas.length > 0 ? (
              select('area_id', label('area', t('checkout.address.area'), false, field), areaId, areas.map((a) => ({ id: a.id, name: a.name, name_bn: null })), t('checkout.address.chooseArea'), form.register('area_id'), false, field)
            ) : thanaList ? (
              // TH1: the district's upazilas and thanas; "Other" opens a field to type an area not listed.
              <ThanaPicker
                key={districtId}
                id="checkout-thana"
                label={label('area', t('checkout.address.thana'), false, field)}
                thanas={fields.thanas}
                value={area}
                onChange={(value) => form.setValue('area', value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
                error={errors.area ? errorText(errors.area.message) : undefined}
                selectProps={areaField}
                typed={<TextField label={label('area', t('checkout.address.typeArea'), false, field)} {...ownTexts(field)} maxLength={100} error={errorText(errors.area?.message)} {...areaField} />}
              />
            ) : (
              <TextField label={label('area', t('checkout.address.area'), false, field)} {...ownTexts(field)} maxLength={100} error={errorText(errors.area?.message)} {...areaField} />
            ),
          ...(fields.postcode !== 'hidden' && {
            postcode: ({ field }) => (
              <TextField
                label={label('postcode', t('checkout.address.postcode'), true, field)}
                {...ownTexts(field)}
                inputMode="numeric"
                autoComplete="shipping postal-code"
                maxLength={4}
                error={errorText(errors.postcode?.message)}
                {...form.register('postcode')}
              />
            ),
          }),
          address_line: ({ className, field }) => (
            <TextField
              label={label('address_line', t('checkout.address.street'), false, field)}
              {...ownTexts(field, { placeholder: t('checkout.address.streetPlaceholder') })}
              autoComplete="shipping street-address"
              maxLength={255}
              error={errorText(errors.address_line?.message)}
              className={className}
              {...form.register('address_line')}
            />
          ),
        }}
      />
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

export function DeliverySection({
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
  step: number | null
  form: CheckoutFormApi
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
        <SectionTitle own step={step} icon={TruckIcon}>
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

export function PaymentSection({
  step,
  form,
  methods,
  selectedMethod,
  currency,
  codBlockedForNumber = false,
  codAdvance = null,
  credit = null,
}: {
  step: number | null
  form: CheckoutFormApi
  methods: CheckoutOptions['payment_methods']
  selectedMethod: ShippingMethod | null
  currency: string | null
  /** BD1b: the store does not allow cash on delivery for the typed number. */
  codBlockedForNumber?: boolean
  /** BD1c: the advance a cash-on-delivery order needs (paid by Send Money after placing it). */
  codAdvance?: CodAdvance | null
  /** CT3: the shopper's credit, for the "on account" choice (null while it is not known). */
  credit?: CheckoutPreview['credit']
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
        <SectionTitle own step={step}>{t('checkout.payment.heading')}</SectionTitle>
      </legend>
      {methods.length === 0 ? (
        <p className="text-sm">{t('checkout.payment.none')}</p>
      ) : (
        <div className={optionGroupClass(look.payment)} style={look.accent} data-look={look.payment}>
          {methods.map((method) => {
            const codBlocked = method.code === 'cod' && selectedMethod !== null && !selectedMethod.cod_allowed
            const codForbidden = method.code === 'cod' && codBlockedForNumber
            const creditBlocked = method.code === 'on_account' && Boolean(credit?.problem)
            const codFee = method.code === 'cod' && !codForbidden && selectedMethod && !isZeroDecimal(selectedMethod.cod_fee) ? selectedMethod.cod_fee : null
            return (
              <RadioCard key={method.code} value={method.code} registered={form.register('payment_method')} invalid={invalid} disabled={codBlocked || codForbidden || creditBlocked} look={look.payment} icon={look.icons ? paymentIcon(method.code) : undefined} testId="payment-option">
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
                {method.code === 'on_account' && credit && <CreditNote credit={credit} currency={currency} />}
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
export function CustomFieldsSection({ step, form, fields }: { step: number | null; form: CheckoutFormApi; fields: CheckoutCustomField[] }) {
  const sectionClass = useSectionClass()
  const id = useId()
  const { locale, t } = useLocale()
  const inside = useFieldNamesInside()
  const errorText = useErrorText()
  const errors = form.formState.errors.custom_fields as Record<string, { message?: string } | undefined> | undefined
  return (
    <section aria-labelledby={`${id}-heading`} className={sectionClass} data-testid="checkout-custom-fields">
      <SectionTitle own id={`${id}-heading`} step={step}>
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

export function NotesSection({ step, form }: { step: number | null; form: CheckoutFormApi }) {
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
      <SectionTitle own id={`${id}-heading`} step={step}>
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
  registered: ReturnType<CheckoutFormApi['register']>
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

export function OrderSummaryPanel({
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
  const { title, showTitle } = useContext(CheckoutHeadingContext)
  const [open, setOpen] = useState(false)
  const contentId = useId()
  const { t } = useLocale()
  const total = preview ? formatPrice(preview.total, currency) : null
  const problem = useMemo(() => (error && !preview ? placementProblem(error, t) : null), [error, preview, t])

  return (
    <aside
      aria-labelledby="checkout-summary-heading"
      className={cn(sectionClass, sticky && 'lg:sticky lg:top-40')}
      data-checkout-summary
      data-testid="order-summary"
      aria-busy={updating || undefined}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="checkout-summary-heading" className={showTitle ? headingClass : 'sr-only'}>
            {title || t('checkout.summary.heading')}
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
