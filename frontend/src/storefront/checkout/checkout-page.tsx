import { useId, useMemo, useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { LockIcon, PlusIcon, ShoppingBagIcon, TruckIcon, type LucideIcon } from 'lucide-react'
import { ApiError } from '@/lib/api/client'
import { cn } from '@/lib/utils'
import { useAddressesQuery, useMeQuery } from '../account/api'
import { FieldNamesInsideContext, Spinner, TextField, fieldNameClass, inputClass, primaryButtonClass, secondaryButtonClass, useFieldNamesInside } from '../account/form-controls'
import { loginPathFor } from '../account/safe-next'
import { useStorefront } from '../api'
import { useTemplateQuery } from '../builder/api'
import { checkoutDesignOf, type CheckoutPartField } from '../builder/templates/checkout-parts'
import { storeContext } from '../builder/templates/context'
import { templateHasElement, useTemplateEnabled } from '../builder/templates/enabled'
import type { StorePageRuntime } from '../builder/templates/runtime'
import { StoreTemplateView } from '../builder/templates/template-view'
import type { RenderPageSection } from '../builder/types'
import { useCartQuery } from '../cart/api'
import { useLocale } from '../i18n/locale'
import { formatPrice } from '../money'
import type { CheckoutPreview } from '../types'
import { privatePage, useDocumentMeta } from '../use-document-meta'
import { useCheckoutOptionsQuery } from './api'
import { CheckoutLabelsContext, CheckoutLookContext, CheckoutPartsContext, useFieldLabel, type CheckoutLayout } from './checkout-context'
import { checkoutBoxClass, checkoutRootClass, checkoutRootStyle, optionClass, optionGroupClass, PAYMENT_DESCRIPTIONS, paymentIcon, STANDARD_CHECKOUT_LOOK, STANDARD_CHECKOUT_PARTS } from './checkout-look'
import { CheckoutPartsProvider } from './checkout-parts-provider'
import { AddressSection, CartIssues, ContactSection, CustomFieldsSection, DeliverySection, FulfilmentSection, MobilePlaceBar, NotesSection, OrderSummaryPanel, PaymentSection, PickupSection, PlaceOrder, SectionTitle, SignInFaster, TrustLine } from './checkout-sections'
import { CheckoutSteps } from './checkout-steps'
import { etaLabel } from './delivery'
import { useCheckoutForm, type CheckoutReady } from './use-checkout-form'

const REGISTER_PATH = `/account/register?next=${encodeURIComponent('/checkout')}`

const STANDARD_CHECKOUT_LAYOUT: CheckoutLayout = { heading: true, summary: 'right', sticky: true, look: STANDARD_CHECKOUT_LOOK, parts: STANDARD_CHECKOUT_PARTS }

/**
 * /checkout: one page with contact, delivery address, delivery method, payment method and
 * notes, next to a summary the server recomputes (POST /store/checkout/preview) whenever a
 * choice that affects the price changes. Guests check out without an account unless the
 * store requires one.
 *
 * B23c: drawn from the published checkout template when there is one — its main part is
 * CheckoutBody, or (CB1) the checkout's own parts; the meta stays private / noindex with the route.
 */
export function CheckoutPage() {
  const { t } = useLocale()
  useDocumentMeta(privatePage(t('checkout.page.title')))
  const template = useTemplateEnabled('checkout')
  return template ? <CheckoutTemplate /> : <CheckoutBody layout={STANDARD_CHECKOUT_LAYOUT} />
}

const isCheckoutDesign = (sections: readonly RenderPageSection[]) => templateHasElement(sections, 'checkout_body') || checkoutDesignOf({ sections }) !== null

function CheckoutTemplate() {
  const bootstrap = useStorefront()
  const { t } = useLocale()
  const runtime = useMemo<StorePageRuntime>(() => ({ context: { template: 'checkout', store: storeContext(bootstrap) } }), [bootstrap])
  // CB1: a design made of parts shares one checkout form around the whole page.
  const page = useTemplateQuery('checkout')
  const design = useMemo(() => (page.error ? null : checkoutDesignOf(page.data)), [page.data, page.error])
  const view = (
    <StoreTemplateView
      template="checkout"
      runtime={runtime}
      fallback={<CheckoutBody layout={STANDARD_CHECKOUT_LAYOUT} />}
      heading={t('checkout.page.title')}
      requires={isCheckoutDesign}
    />
  )
  if (!design) return view
  return (
    <CheckoutGate layout={STANDARD_CHECKOUT_LAYOUT}>
      {(ready) => (
        <CheckoutPartsProvider key={ready.customer?.id ?? 'guest'} {...ready} design={design}>
          {view}
        </CheckoutPartsProvider>
      )}
    </CheckoutGate>
  )
}

/** The checkout itself (its requests, idempotency, validation and redirects), in the given layout. */
export function CheckoutBody({ layout }: { layout: CheckoutLayout }) {
  return (
    <CheckoutGate layout={layout}>
      {(ready) => (
        <CheckoutLookContext value={layout.look}>
          <CheckoutPartsContext value={layout.parts}>
            <CheckoutLabelsContext value={ready.options.field_labels ?? {}}>
              <FieldNamesInsideContext value={layout.look.labels === 'inside'}>
                <CheckoutForm key={ready.customer?.id ?? 'guest'} layout={layout} {...ready} />
              </FieldNamesInsideContext>
            </CheckoutLabelsContext>
          </CheckoutPartsContext>
        </CheckoutLookContext>
      )}
    </CheckoutGate>
  )
}

/** Loads what the checkout form needs, and says so when there is nothing to check out, the store takes no orders or the shopper must sign in first. */
function CheckoutGate({ layout, children }: { layout: CheckoutLayout; children: (ready: CheckoutReady) => ReactNode }) {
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

  return children({ customer, addresses: customer ? (addresses.data ?? []) : [], options: options.data, cart: cart.data })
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

function CheckoutForm({ layout, ...ready }: { layout: CheckoutLayout } & CheckoutReady) {
  const { t } = useLocale()
  const checkout = useCheckoutForm(ready)
  const { form, customer, preview, needsAttention, pickup, bindRoot } = checkout
  // CX1: the sections are numbered in the order they are shown.
  let steps = 0
  const step = () => ++steps
  const formId = useId()
  const submitRef = useRef<HTMLDivElement>(null)

  return (
    <section className={cn(pageClass(layout), checkoutRootClass(layout.look))} style={checkoutRootStyle(layout.look)} data-testid="checkout-page">
      {layout.heading && <CheckoutSteps current="checkout" />}
      {layout.heading && <h1 className="text-3xl font-extrabold lg:text-4xl">{t('checkout.page.title')}</h1>}
      {!customer && <SignInFaster className="mt-2" />}
      {needsAttention && <CartIssues className="mt-4" />}

      <div className={cn('mt-6 grid items-start gap-6', layout.summary === 'left' ? 'lg:grid-cols-[24rem_1fr]' : 'lg:grid-cols-[1fr_24rem]')}>
        <OrderSummaryPanel
          sticky={layout.sticky}
          preview={preview}
          error={checkout.previewError}
          updating={checkout.updating}
          deliveryPending={checkout.deliveryPending}
          currency={preview?.currency ?? ready.cart?.currency ?? null}
          coupon={ready.cart?.coupon ?? null}
          cart={ready.cart}
          onRetry={checkout.refetchPreview}
        />

        <form
          id={formId}
          ref={bindRoot}
          noValidate
          onSubmit={checkout.onSubmit}
          aria-label={t('checkout.page.formLabel')}
          className={cn('flex min-w-0 flex-col gap-6', layout.summary === 'right' && 'lg:order-first')}
        >
          <ContactSection step={step()} form={form} emailMode={checkout.emailMode} phoneCheck={checkout.phoneCheck} />
          {checkout.pickupPoints.length > 0 && <FulfilmentSection step={step()} form={form} deliveryAvailable={checkout.deliveryAvailable} />}
          {pickup ? (
            <PickupSection step={step()} form={form} points={checkout.pickupPoints} />
          ) : (
            <>
              <AddressSection step={step()} form={form} recipient={checkout.recipient} customer={customer} addresses={ready.addresses} divisions={checkout.divisions} districts={checkout.districts} areas={checkout.areas} fields={checkout.addressFields} />
              <DeliverySection
                step={step()}
                form={form}
                methods={checkout.methods}
                preview={preview}
                deliveryPending={checkout.deliveryPending}
                loading={checkout.updating && checkout.methods.length === 0}
                error={checkout.previewError}
                currency={preview?.currency ?? null}
                freeShipping={checkout.freeShipping}
              />
            </>
          )}
          <PaymentSection step={step()} form={form} methods={checkout.paymentMethods} selectedMethod={checkout.selectedMethod} currency={preview?.currency ?? null} codBlockedForNumber={checkout.codBlockedForNumber} codAdvance={checkout.codAdvance} credit={checkout.credit} />
          {checkout.customFields.length > 0 && <CustomFieldsSection step={step()} form={form} fields={checkout.customFields} />}
          {!checkout.notesHidden && <NotesSection step={step()} form={form} />}

          <div ref={submitRef} className={cn('gap-3', checkoutBoxClass(layout.look))}>
            <PlaceOrder checkout={checkout} />
            {layout.parts.trust && <TrustLine text={layout.parts.trustText} />}
          </div>
        </form>
      </div>
      {layout.parts.mobileBar && <MobilePlaceBar target={submitRef} formId={formId} checkout={checkout} />}
    </section>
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
  // CB4: a click on a field or part here is told to the editor (`data-builder-item`), which opens it as an element of its own.
  const field = (name: CheckoutPartField['id'], input: ReactNode, wide = false) => (
    <div className={cn('min-w-0', wide && 'sm:col-span-2')} data-builder-item={name}>
      {input}
    </div>
  )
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
    <section className={cn(pageClass(layout), checkoutRootClass(look), 'b-picks [&_:is(input,select,textarea,button)]:pointer-events-none')} style={checkoutRootStyle(look)} data-testid="checkout-sample">
      <p role="note" className="rounded-sf-card border border-dashed border-sf-border px-4 py-2 text-sm">
        {t('content.builder.template.sampleCheckout')}
      </p>
      <div className={cn('mt-6 grid items-start gap-6', layout.summary === 'left' ? 'lg:grid-cols-[24rem_1fr]' : 'lg:grid-cols-[1fr_24rem]')}>
        <div className="contents" data-builder-item="checkout_summary">
          <OrderSummaryPanel sticky={layout.sticky} preview={preview} error={null} updating={false} deliveryPending={false} currency={preview.currency} coupon={null} sample onRetry={noop} />
        </div>
        <form noValidate aria-label={t('checkout.page.formLabel')} onSubmit={(event) => event.preventDefault()} className={cn('flex min-w-0 flex-col gap-6', layout.summary === 'right' && 'lg:order-first')}>
          <fieldset disabled className="contents">
            <section className={sectionClass} data-testid="sample-contact" data-builder-item="checkout_contact">
              <SectionTitle step={step()}>{t('checkout.contact.heading')}</SectionTitle>
              <div className="grid gap-4 sm:grid-cols-2">
                {field('name', <TextField label={label('name', t('checkout.contact.fullName'))} />, true)}
                {email !== 'hidden' && field('email', <TextField label={email === 'optional' ? label('email', t('checkout.contact.emailOptional'), true) : label('email', t('checkout.contact.email'))} type="email" />)}
                {field('phone', <TextField label={label('phone', t('checkout.contact.mobile'))} type="tel" placeholder={t('checkout.phonePlaceholder')} />)}
              </div>
            </section>
            <section className={sectionClass} data-testid="sample-address" data-builder-item="checkout_address">
              <SectionTitle step={step()}>{t('checkout.address.heading')}</SectionTitle>
              <div className="grid gap-4 sm:grid-cols-2">
                {division !== 'hidden' && field('division', <TextField label={label('division', t(division === 'required' ? 'checkout.address.division' : 'checkout.address.divisionOptional'), division !== 'required')} />)}
                {field('district', <TextField label={label('district', t('checkout.address.district'))} />)}
                {field('area', <TextField label={label('area', t('checkout.address.area'))} />)}
                {postcode !== 'hidden' && field('postcode', <TextField label={label('postcode', t('checkout.address.postcode'), true)} inputMode="numeric" />)}
                {field('address_line', <TextField label={label('address_line', t('checkout.address.street'))} placeholder={t('checkout.address.streetPlaceholder')} />, true)}
              </div>
            </section>
            <section className={sectionClass} data-builder-item="checkout_delivery">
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
            <section className={sectionClass} data-builder-item="checkout_payment">
              <SectionTitle step={step()}>{t('checkout.payment.heading')}</SectionTitle>
              <div className={optionGroupClass(look.payment)} style={look.accent} data-look={look.payment} data-testid="sample-payment">
                {payments.map(({ code, name }) =>
                  option('payment', code, code === preview.payment_method, paymentIcon(code), <span className="block font-semibold text-sf-heading">{name}</span>, code in PAYMENT_DESCRIPTIONS ? t(PAYMENT_DESCRIPTIONS[code]!) : ''),
                )}
              </div>
            </section>
            {customFields.length > 0 && (
              <section className={sectionClass} data-testid="sample-custom-fields" data-builder-item="checkout_extra">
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
              <section className={sectionClass} data-builder-item="checkout_notes">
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
            <div className={cn('gap-3', checkoutBoxClass(look))} data-builder-item="checkout_submit">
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
