import { useContext, useRef, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { cn } from '@/lib/utils'
import { FieldNamesInsideContext } from '../account/form-controls'
import { useStorefront } from '../api'
import { accentStyle } from '../builder/elements/accent'
import { ornamentColorCss } from '../builder/elements/ornament-names'
import { bool, isObject, str } from '../builder/elements/shared'
import { BoxedFieldsCtx, usePage, type BoxedField } from '../builder/render-context'
import { CHECKOUT_PART_ENUMS, CHECKOUT_PART_TEXT, isCheckoutPartType, readOwnField, readPartFields, type CheckoutButtonAlign, type CheckoutButtonSize, type CheckoutPartField, type CheckoutPartType } from '../builder/templates/checkout-parts'
import { templateHasElement } from '../builder/templates/enabled'
import { sampleCheckoutPreview, type SampleNames } from '../builder/templates/sample'
import type { RenderElement } from '../builder/types'
import { B14_ENUMS, oneOf } from '../builder/validate'
import { useLocale } from '../i18n/locale'
import { CheckoutFieldsContext, CheckoutHeadingContext, CheckoutLabelsContext, CheckoutLookContext, CheckoutOwnFieldsContext, CheckoutPageContext, CheckoutPartsContext, type GeoQuery } from './checkout-context'
import { checkoutBoxClass, checkoutRootClass, STANDARD_CHECKOUT_LOOK, STANDARD_CHECKOUT_PARTS, type CheckoutLook, type CheckoutParts } from './checkout-look'
import { AddressSection, CartIssues, ContactSection, CustomFieldsSection, DeliverySection, FulfilmentSection, NotesSection, OrderSummaryPanel, OwnFieldGrid, PaymentSection, PickupSection, PlaceOrder, SignInFaster, TrustLine, fieldWidthClass } from './checkout-sections'
import { OwnFieldInput } from './own-field-input'
import { ownFieldValues } from './own-fields'
import { initialCheckoutValues, NEW_ADDRESS, type CheckoutValues } from './schema'
import type { CheckoutState } from './use-checkout-form'

/*
 * CB1: the checkout's own parts, each placed on its own by a checkout design. A part is the same
 * section the standard page draws (./checkout-sections), fed by the page's one checkout form
 * (./checkout-parts-provider): it only chooses the box, heading, inputs, order of fields and
 * colours. CB3: `checkout_field`, an input of the store's own.
 */

type PartProps = {
  element: RenderElement
  checkout: CheckoutState
  /** The settings' own fields have a part of their own in this design. */
  hasExtra: boolean
  submitRef: RefObject<HTMLDivElement | null>
  /** The editor canvas: a made-up checkout, and a part switched off in the settings says so. */
  sample: boolean
}

/** A part on the store: draws the page's checkout form (nothing outside a design made of parts). */
export function CheckoutPart({ element }: { element: RenderElement }) {
  const page = useContext(CheckoutPageContext)
  return page && <Part element={element} checkout={page.checkout} hasExtra={page.design.hasExtra} submitRef={page.submitRef} sample={false} />
}

const BUTTON_SIZES: Record<CheckoutButtonSize, string> = { sm: 'px-4 py-2', md: '', lg: 'px-8 py-4 text-base' }
// Always the whole width on phones: easy to hit with a thumb.
const BUTTON_ALIGNS: Record<CheckoutButtonAlign, string> = { full: 'w-full', left: 'w-full sm:w-auto sm:self-start', center: 'w-full sm:w-auto sm:self-center', right: 'w-full sm:w-auto sm:self-end' }

function buttonStyle(p: Record<string, unknown>): CSSProperties | undefined {
  const backgroundColor = ornamentColorCss(p.button_color)
  const color = ornamentColorCss(p.button_text_color)
  return backgroundColor || color ? { ...(backgroundColor && { backgroundColor }), ...(color && { color }) } : undefined
}

/** The part's content: null = nothing to ask here (the store switched it off, or it is a hidden input). */
function usePartContent({ element, checkout, hasExtra, submitRef, sample }: PartProps, p: Record<string, unknown>, own: ReactNode): ReactNode {
  const { form, preview, customFields } = checkout
  const currency = preview?.currency ?? checkout.cart?.currency ?? null
  switch (element.type as CheckoutPartType) {
    case 'checkout_contact':
      return (
        <>
          {!checkout.customer && <SignInFaster />}
          <ContactSection step={null} form={form} emailMode={checkout.emailMode} phoneCheck={checkout.phoneCheck} />
        </>
      )
    case 'checkout_address':
      return (
        <>
          {checkout.pickupPoints.length > 0 && <FulfilmentSection step={null} form={form} deliveryAvailable={checkout.deliveryAvailable} />}
          {!checkout.pickup && (
            <AddressSection step={null} form={form} recipient={checkout.recipient} customer={checkout.customer} addresses={checkout.addresses} divisions={checkout.divisions} districts={checkout.districts} areas={checkout.areas} fields={checkout.addressFields} />
          )}
        </>
      )
    case 'checkout_delivery':
      return checkout.pickup ? (
        <PickupSection step={null} form={form} points={checkout.pickupPoints} />
      ) : (
        <DeliverySection
          step={null}
          form={form}
          methods={checkout.methods}
          preview={preview}
          deliveryPending={checkout.deliveryPending}
          loading={checkout.updating && checkout.methods.length === 0}
          error={checkout.previewError}
          currency={currency}
          freeShipping={checkout.freeShipping}
        />
      )
    case 'checkout_payment':
      return <PaymentSection step={null} form={form} methods={checkout.paymentMethods} selectedMethod={checkout.selectedMethod} currency={currency} codBlockedForNumber={checkout.codBlockedForNumber} codAdvance={checkout.codAdvance} credit={checkout.credit} />
    case 'checkout_extra':
      return customFields.length > 0 ? <CustomFieldsSection step={null} form={form} fields={customFields} /> : null
    case 'checkout_notes':
      // Its own key per "open from the start", so the canvas follows the switch.
      return checkout.notesHidden ? null : <NotesSection key={String(p.open)} step={null} form={form} />
    case 'checkout_summary':
      return (
        <OrderSummaryPanel
          sticky={false}
          preview={preview}
          error={checkout.previewError}
          updating={checkout.updating}
          deliveryPending={checkout.deliveryPending}
          currency={currency}
          coupon={checkout.cart?.coupon ?? null}
          cart={checkout.cart}
          sample={sample}
          onRetry={checkout.refetchPreview}
        />
      )
    case 'checkout_submit':
      return (
        <>
          {!hasExtra && customFields.length > 0 && <CustomFieldsSection step={null} form={form} fields={customFields} />}
          {own}
          {checkout.needsAttention && <CartIssues />}
          <div ref={submitRef} className="flex flex-col gap-3">
            <PlaceOrder
              checkout={checkout}
              own={{
                label: str(p.label).slice(0, CHECKOUT_PART_TEXT.submit_label).trim(),
                className: cn(BUTTON_SIZES[oneOf(p.button_size, CHECKOUT_PART_ENUMS.buttonSize) ?? 'md'], BUTTON_ALIGNS[oneOf(p.button_align, CHECKOUT_PART_ENUMS.buttonAlign) ?? 'full']),
                style: buttonStyle(p),
              }}
            />
            {bool(p.show_trust, true) && <TrustLine text={str(p.trust_text).slice(0, CHECKOUT_PART_TEXT.trust_text)} />}
          </div>
        </>
      )
    case 'checkout_field': {
      const field = readOwnField(element.id, p)
      if (field?.kind === 'label') {
        return (
          <div className="flex flex-col gap-1">
            <p className="font-medium text-sf-heading">{field.label}</p>
            {field.help && <p className="text-sm">{field.help}</p>}
          </div>
        )
      }
      return field && field.kind !== 'hidden' ? <OwnFieldInput form={form} field={field} /> : null
    }
  }
}

/** The inputs in which Enter orders, as in any form (choices, buttons and longer texts have their own use for it). */
const ENTER_ORDERS = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])'

const NO_FIELDS: readonly BoxedField[] = []

function Part(props: PartProps) {
  const { element, checkout, sample } = props
  const { t } = useLocale()
  const type = element.type as CheckoutPartType
  const p: Record<string, unknown> = isObject(element.props) ? element.props : {}
  // CB4: the own inputs in this part's box — between the standard fields while those are shown, else below what the part asks.
  const boxed = useContext(BoxedFieldsCtx).get(type) ?? NO_FIELDS
  const addressChoice = useWatch({ control: checkout.form.control, name: 'address_choice' })
  const amongFields = type === 'checkout_contact' || (type === 'checkout_address' && !checkout.pickup && addressChoice === NEW_ADDRESS)
  const own = boxed.length > 0 && !amongFields ? <OwnFieldGrid>{boxed.map((input) => input.node)}</OwnFieldGrid> : null
  const content = usePartContent(props, p, own)
  if (!isCheckoutPartType(type) || (content === null && !sample)) return null

  const optionStyle = oneOf(p.option_style, B14_ENUMS.checkoutOptionStyle) ?? 'cards'
  const look: CheckoutLook = {
    ...STANDARD_CHECKOUT_LOOK,
    // The box is the part's own element, so the Style tab changes it; its sections draw none.
    sections: 'none',
    delivery: optionStyle,
    payment: optionStyle,
    icons: bool(p.show_icons, false),
    accent: accentStyle(p.accent_color),
    inputs: oneOf(p.input_style, B14_ENUMS.checkoutInputStyle) ?? 'outlined',
    labels: oneOf(p.label_style, B14_ENUMS.checkoutLabelStyle) ?? 'above',
  }
  const parts: CheckoutParts = { ...STANDARD_CHECKOUT_PARTS, steps: bool(p.show_number, type !== 'checkout_summary'), coupon: bool(p.show_coupon, true), editCart: bool(p.show_edit_cart, true), notesOpen: bool(p.open, false) }
  const heading = { title: str(p.title).slice(0, CHECKOUT_PART_TEXT.title).trim(), showTitle: bool(p.show_title, true) }
  const fields = type === 'checkout_contact' || type === 'checkout_address' ? readPartFields(type, p.fields) : null
  const box = type === 'checkout_field' ? 'none' : (oneOf(p.box, CHECKOUT_PART_ENUMS.box) ?? 'filled')

  const orderOnEnter = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing || checkout.blocked) return
    if (!(event.target instanceof Element) || !event.target.matches(ENTER_ORDERS)) return
    event.preventDefault()
    checkout.submit()
  }

  return (
    <div
      data-b={element.id}
      className={cn(
        'b-checkout-part w-full gap-6',
        // In a part's box it takes its share of the row (no effect by itself, outside a grid).
        type === 'checkout_field' && fieldWidthClass(oneOf(p.width, CHECKOUT_PART_ENUMS.fieldWidth) ?? 'full', oneOf(p.phone_width, CHECKOUT_PART_ENUMS.fieldPhoneWidth) ?? 'full'),
        checkoutBoxClass({ sections: box }),
        checkoutRootClass(look),
        type === 'checkout_summary' && bool(p.sticky, true) && 'lg:sticky lg:top-40',
        type === 'checkout_summary' && bool(p.phone_first, true) && 'b-checkout-first',
        // The canvas: a click on an input selects its part.
        sample && 'b-picks [&_:is(input,select,textarea)]:pointer-events-none',
      )}
      data-testid={`builder-${type.replace('_', '-')}`}
      // The summary's coupon box is a form of its own.
      onKeyDown={sample || type === 'checkout_summary' ? undefined : orderOnEnter}
    >
      <CheckoutLookContext value={look}>
        <CheckoutPartsContext value={parts}>
          <CheckoutHeadingContext value={heading}>
            <CheckoutFieldsContext value={fields}>
              <CheckoutOwnFieldsContext value={amongFields ? boxed : NO_FIELDS}>
                <FieldNamesInsideContext value={look.labels === 'inside'}>
                  {content ?? (
                    <p role="note" className="rounded-sf-card border border-dashed border-sf-border px-4 py-3 text-sm">
                      {type === 'checkout_field' ? t('content.builder.checkout.hiddenField', { label: str(p.label), value: str(p.default_value) }) : t(type === 'checkout_extra' ? 'content.builder.checkout.noExtra' : 'content.builder.checkout.notesOff')}
                    </p>
                  )}
                  {type !== 'checkout_submit' && own}
                </FieldNamesInsideContext>
              </CheckoutOwnFieldsContext>
            </CheckoutFieldsContext>
          </CheckoutHeadingContext>
        </CheckoutPartsContext>
      </CheckoutLookContext>
    </div>
  )
}

/* The editor canvas ---------------------------------------------------------------------- */

const noop = () => {}
const NOTHING: GeoQuery = { data: [], isPending: false, isError: false }

/**
 * A part as the store builder's canvas draws it: the same part on a made-up checkout — no
 * queries, no requests and a button that does nothing. The fields as the store set them (the
 * editor puts its checkout field settings in the canvas bootstrap).
 */
export function CheckoutPartSample({ element, names }: { element: RenderElement; names: SampleNames }) {
  const { store, checkout: settings } = useStorefront()
  const { page } = usePage()
  const submitRef = useRef<HTMLDivElement>(null)
  const preview = sampleCheckoutPreview(names, store.currency ?? null)
  const p: Record<string, unknown> = isObject(element.props) ? element.props : {}
  const own = element.type === 'checkout_field' ? readOwnField(element.id, p) : null
  const ownValues = ownFieldValues(own ? [own] : [], undefined)
  const values: CheckoutValues = { ...initialCheckoutValues(null, []), shipping_method_id: 'sample-inside', payment_method: 'cod', design_fields: ownValues }
  // `values`: the default value of an own input follows the inspector.
  const form = useForm<CheckoutValues>({ values })
  const fields = element.type === 'checkout_contact' || element.type === 'checkout_address' ? readPartFields(element.type, p.fields) : []
  const leftOut = <T extends string>(id: CheckoutPartField['id'], mode: T): T | 'hidden' => (mode !== 'required' && fields.some((field) => field.id === id && field.hidden) ? 'hidden' : mode)
  const checkout: CheckoutState = {
    form,
    customer: null,
    addresses: [],
    cart: undefined,
    emailMode: leftOut('email', settings?.email ?? 'optional'),
    phoneCheck: null,
    pickupPoints: [],
    deliveryAvailable: true,
    pickup: false,
    recipient: { other: false, onChange: noop },
    divisions: NOTHING,
    districts: NOTHING,
    areas: [],
    addressFields: { division: leftOut('division', settings?.division ?? 'optional'), postcode: leftOut('postcode', settings?.postcode ?? 'optional'), thanas: [] },
    paymentMethods: [
      { code: 'cod', display_name: names.cod },
      { code: 'bank_transfer', display_name: names.bankTransfer },
    ],
    methods: preview.shipping_methods,
    selectedMethod: preview.shipping_methods[0] ?? null,
    customFields: settings?.custom_fields ?? [],
    notesHidden: settings?.notes === 'hidden',
    preview,
    previewError: null,
    refetchPreview: noop,
    updating: false,
    deliveryPending: false,
    codBlockedForNumber: false,
    codAdvance: null,
    credit: null,
    freeShipping: false,
    needsAttention: false,
    problem: null,
    confirming: false,
    placing: false,
    blocked: false,
    blockedReason: null,
    submit: noop,
    onSubmit: async () => {},
    bindRoot: () => undefined,
    bindAlert: () => undefined,
  }
  return (
    <CheckoutLabelsContext value={settings?.field_labels ?? {}}>
      <Part element={element} checkout={checkout} hasExtra={templateHasElement(page.sections, 'checkout_extra')} submitRef={submitRef} sample />
    </CheckoutLabelsContext>
  )
}
