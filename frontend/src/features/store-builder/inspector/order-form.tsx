/*
 * P2a: the Content tab of the one-product order form (`order_form`). The product it sells, whether
 * shoppers choose its option (size, colour …), the starting and largest quantity, the e-mail and
 * note fields, how they pay, the texts (title, text, button, thank-you message), an optional add-on
 * product with its tick-box text, and the layout. Name, phone and address are always asked. Every
 * text has its Bangla field. The setup dialog (insert) asks only for the product and the payment.
 */

import { useState } from 'react'
import { ImageIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ProductSearchAdder } from '@/features/online-catalog/components/ordered-picker'
import { useProductNames } from '@/features/products/api'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import type { Element, OrderFormElement, OrderFormProps } from '@/storefront/builder/types'
import { ORDER_FORM_LIMITS, ORDER_FORM_TEXT_LIMITS } from '@/storefront/builder/validate'
import { FieldError } from './fields'
import { Bangla, Note, NumberField } from './form-kit'
import { patch, type ElementFormProps } from './form-model'
import { ChoiceField, ManageLink, SingleProductPicker, TextField, ToggleField } from './pickers'
import { FormGroup, FormGroups } from './inspector-group'

const T = ORDER_FORM_TEXT_LIMITS
const Q = ORDER_FORM_LIMITS

/** The add-on's tick-box text when one is turned on. */
export const UPSELL_LABEL = 'Yes, add this to my order'

const PAYMENT_OPTIONS = [
  { value: 'cod_only', label: 'builderInspector.order.codOnly' },
  { value: 'store_methods', label: 'builderInspector.order.storeMethods' },
] as const satisfies readonly { value: OrderFormProps['payment']; label: AdminMessageKey }[]

const EMAIL_OPTIONS = [
  { value: 'hidden', label: 'builderInspector.order.dontAsk' },
  { value: 'optional', label: 'builderInspector.order.optional' },
  { value: 'required', label: 'builderInspector.order.required' },
] as const satisfies readonly { value: OrderFormProps['fields']['email']; label: AdminMessageKey }[]

const NOTE_OPTIONS = [
  { value: 'hidden', label: 'builderInspector.order.dontAsk' },
  { value: 'optional', label: 'builderInspector.order.optional' },
] as const satisfies readonly { value: OrderFormProps['fields']['note']; label: AdminMessageKey }[]

function PaymentField({ node, onChange, errors }: ElementFormProps<OrderFormElement>) {
  const t = useT()
  return (
    <ChoiceField
      label={t('builderInspector.order.pay')}
      value={node.props.payment}
      error={errors.payment}
      hint={t(node.props.payment === 'cod_only' ? 'builderInspector.order.codHint' : 'builderInspector.order.methodsHint')}
      options={PAYMENT_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
      onChange={(payment) => patch(node, onChange, { payment })}
    />
  )
}

/**
 * The optional add-on: a switch, then the product (stored only once one is chosen, so a half-done
 * add-on never stops the draft from saving) and the tick-box text.
 */
function UpsellField(props: ElementFormProps<OrderFormElement>) {
  const { node, onChange, errors } = props
  const t = useT()
  const upsell = node.props.upsell
  const [asking, setAsking] = useState(false)
  const names = useProductNames(upsell ? [upsell.product_id] : [])
  const found = upsell ? names.get(upsell.product_id) : undefined
  const on = upsell !== null || asking
  const exclude = [node.props.product_id, upsell?.product_id].filter((id): id is string => !!id)
  // Without an add-on its Bangla tick-box text goes too.
  const removeUpsell = () => {
    const translations = Object.fromEntries(Object.entries(node.translations).map(([locale, texts]) => [locale, Object.fromEntries(Object.entries(texts).filter(([key]) => key !== 'upsell.label'))]))
    onChange({ ...node, props: { ...node.props, upsell: null }, translations })
  }
  return (
    <div className="flex flex-col gap-3 rounded-md border p-3" data-testid="order-form-upsell">
      <ToggleField
        label={t('builderInspector.order.upsell')}
        hint={t('builderInspector.order.upsellHint')}
        checked={on}
        onChange={(next) => {
          setAsking(next)
          if (!next && upsell !== null) removeUpsell()
        }}
      />
      {on && (
        <>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t('builderInspector.order.upsellProduct')}</span>
            {upsell && (
              <div className="flex items-center gap-3 rounded-md border p-2" data-testid="chosen-upsell">
                <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
                  {found?.image_url ? <img src={found.image_url} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">{found?.name ?? t('builderInspector.loading')}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setAsking(false)
                    removeUpsell()
                  }}
                >
                  <XIcon data-icon="inline-start" /> {t('builderInspector.image.remove')}
                </Button>
              </div>
            )}
            <ProductSearchAdder
              label={t(upsell ? 'builderInspector.order.changeUpsell' : 'builderInspector.order.chooseUpsell')}
              exclude={exclude}
              onPick={(item) => patch(node, onChange, { upsell: { product_id: item.id, label: upsell?.label ?? UPSELL_LABEL } })}
            />
            <FieldError message={errors['upsell.product_id'] ?? errors.upsell} />
            {!upsell && <p className="text-sm text-muted-foreground">{t('builderInspector.order.upsellSaved')}</p>}
          </div>
          {upsell && (
            <TextField
              label={t('builderInspector.order.tickText')}
              hint={t('builderInspector.order.tickHint')}
              value={upsell.label}
              max={T['upsell.label']}
              error={errors['upsell.label']}
              onChange={(label) => patch(node, onChange, { upsell: { ...upsell, label } }, 'upsell.label')}
            />
          )}
        </>
      )}
    </div>
  )
}

export function OrderFormForm(props: ElementFormProps<OrderFormElement>) {
  const { node, onChange, errors, setup } = props
  const t = useT()
  const p = node.props
  const product = <SingleProductPicker value={p.product_id} error={errors.product_id} onChange={(product_id) => patch(node, onChange, { product_id })} />
  const variants = (
    <ToggleField
      label={t('builderInspector.order.variants')}
      hint={t('builderInspector.order.variantsHint')}
      checked={p.show_variants}
      onChange={(show_variants) => patch(node, onChange, { show_variants })}
    />
  )

  if (setup) {
    return (
      <div className="flex flex-col gap-4">
        {product}
        {variants}
        <PaymentField {...props} />
        <Note>{t('builderInspector.order.setupNote')}</Note>
      </div>
    )
  }

  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['button_label', 'fields.email', 'fields.note', 'quantity.default', 'quantity.max', 'success_message', 'text', 'title']}>
        {product}
        {variants}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">{t('builderInspector.order.quantity')}</legend>
          <div className="grid grid-cols-2 gap-2">
            <NumberField
              label={t('builderInspector.order.startsAt')}
              value={p.quantity.default}
              min={Q.quantityDefault.min}
              max={Q.quantityDefault.max}
              hint={`${Q.quantityDefault.min}–${Q.quantityDefault.max}`}
              error={errors['quantity.default']}
              onChange={(value) => patch(node, onChange, { quantity: { ...p.quantity, default: value } }, 'quantity.default')}
            />
            <NumberField
              label={t('builderInspector.who.atMost')}
              value={p.quantity.max}
              min={Q.quantityMax.min}
              max={Q.quantityMax.max}
              hint={t('builderInspector.order.perOrder', { min: String(Q.quantityMax.min), max: String(Q.quantityMax.max) })}
              error={errors['quantity.max']}
              onChange={(value) => patch(node, onChange, { quantity: { ...p.quantity, max: value } }, 'quantity.max')}
            />
          </div>
        </fieldset>

        <TextField label={t('builderInspector.page.title')} hint={t('builderInspector.adv.optional')} value={p.title} max={T.title} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
        <TextField label={t('builderInspector.form.text')} multiline hint={t('builderInspector.order.textHint')} value={p.text} max={T.text} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1.5 text-sm font-medium">{t('builderInspector.order.asks')}</legend>
          <Note>{t('builderInspector.order.alwaysAsked')}</Note>
          <ChoiceField label={t('builderInspector.order.email')} value={p.fields.email} error={errors['fields.email']} options={EMAIL_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))} onChange={(email) => patch(node, onChange, { fields: { ...p.fields, email } })} />
          <ChoiceField label={t('builderInspector.order.note')} value={p.fields.note} error={errors['fields.note']} options={NOTE_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))} onChange={(note) => patch(node, onChange, { fields: { ...p.fields, note } })} />
        </fieldset>

        <PaymentField {...props} />

        <TextField label={t('builderInspector.form.buttonText')} value={p.button_label} max={T.button_label} error={errors.button_label} onChange={(button_label) => patch(node, onChange, { button_label }, 'button_label')} />
        <TextField
          label={t('builderInspector.ai.field.thankYou')}
          multiline
          hint={t('builderInspector.order.thankYouHint')}
          value={p.success_message}
          max={T.success_message}
          error={errors.success_message}
          onChange={(success_message) => patch(node, onChange, { success_message }, 'success_message')}
        />

        <UpsellField {...props} />

      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['layout']}>
        <ChoiceField
          label={t('builderInspector.group.layout')}
          value={p.layout}
          error={errors.layout}
          options={[
            { value: 'stacked', label: t('builderInspector.order.stacked') },
            { value: 'two_columns', label: t('builderInspector.order.twoColumns') },
          ]}
          onChange={(layout) => patch(node, onChange, { layout })}
        />
        <Note>
          {t('builderInspector.order.fromBefore')} <ManageLink to="/storefront/shipping">{t('builderInspector.order.zones')}</ManageLink>{t('builderInspector.order.fromAfter')}
        </Note>
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'title', label: t('builderInspector.page.title'), base: p.title },
          { name: 'text', label: t('builderInspector.form.text'), base: p.text, kind: 'textarea' },
          { name: 'button_label', label: t('builderInspector.form.buttonText'), base: p.button_label },
          { name: 'success_message', label: t('builderInspector.ai.field.thankYou'), base: p.success_message, kind: 'textarea' },
          ...(p.upsell ? [{ name: 'upsell.label', label: t('builderInspector.order.tickText'), base: p.upsell.label }] : []),
        ]}
      />
    </FormGroups>
  )
}

/** The P2a form for a node, or null for other types. */
export function P2aForm(props: ElementFormProps<Element>) {
  if (props.node.type === 'order_form') return <OrderFormForm {...(props as unknown as ElementFormProps<OrderFormElement>)} />
  return null
}
