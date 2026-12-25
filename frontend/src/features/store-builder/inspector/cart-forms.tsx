/*
 * CP1: Content tab forms of the cart page's own parts — the box around each, its heading and its
 * own words. The cart itself — the products, prices, discounts and totals — stays the shopper's,
 * as the store prices it. Rules: ./cart-model.ts.
 */

import { useT } from '@/i18n/use-i18n'
import { CART_PART_TEXT_LIMITS, type CartBoxProps, type CartCheckoutProps, type CartItemsProps, type CartPartType, type CartTotalsProps } from '@/storefront/builder/templates/cart-parts'
import type { Element } from '@/storefront/builder/types'
import { PART_BOXES } from './checkout-model'
import { Bangla, Note, type BanglaField } from './form-kit'
import { patch, type AnyElement, type ElementFormProps } from './form-model'
import { FormGroup, FormGroups } from './inspector-group'
import { ChoiceField, TextField, ToggleField } from './pickers'

type AllProps = Partial<CartItemsProps & CartTotalsProps & CartCheckoutProps & CartBoxProps>
type PartNode = AnyElement & { props: AllProps & Record<string, unknown> }
type PartFormProps = ElementFormProps<PartNode>

/** The own words of each part, in the order the form shows them. */
const WORDS: Record<CartPartType, readonly ('empty_text' | 'empty_button' | 'title' | 'label' | 'continue_label')[]> = {
  cart_items: ['empty_text', 'empty_button'],
  cart_progress: [],
  cart_coupon: [],
  cart_totals: ['title'],
  cart_checkout: ['label', 'continue_label'],
}

export function CartPartForm(given: ElementFormProps<Element>) {
  const t = useT()
  const props = given as unknown as PartFormProps
  const { node, onChange, errors } = props
  const type = node.type as CartPartType
  const p = node.props
  const L = CART_PART_TEXT_LIMITS[type]
  const set = (values: Partial<AllProps>, key?: string) => patch(node, onChange, values as PartNode['props'], key)
  const words = (name: (typeof WORDS)[CartPartType][number]) => (
    <TextField key={name} label={t(`builderForms.cp.${name}`)} hint={t('builderForms.cb.standardWords')} value={p[name] ?? ''} max={L[name]!} error={errors[name]} onChange={(value) => set({ [name]: value }, name)} />
  )
  const bangla: BanglaField[] = WORDS[type].map((name) => ({ name, label: t(`builderForms.cp.${name}`), base: p[name] ?? '' }))
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['box', 'show_count', 'show_recent', 'show_title', 'show_continue', ...WORDS[type]]}>
        <Note>{t(`builderForms.cp.note.${type}`)}</Note>
        {type === 'cart_items' && (
          <>
            <ToggleField label={t('builderForms.cp.show_count')} checked={p.show_count ?? true} onChange={(show_count) => set({ show_count })} />
            {words('empty_text')}
            {words('empty_button')}
            <ToggleField label={t('builderForms.cp.show_recent')} hint={t('builderForms.cp.show_recentHint')} checked={p.show_recent ?? true} onChange={(show_recent) => set({ show_recent })} />
          </>
        )}
        {type === 'cart_totals' && (
          <>
            <ToggleField label={t('builderForms.cb.showTitle')} hint={t('builderForms.cb.showTitleHint')} checked={p.show_title ?? true} onChange={(show_title) => set({ show_title })} />
            {(p.show_title ?? true) && words('title')}
          </>
        )}
        {type === 'cart_checkout' && (
          <>
            {words('label')}
            <ToggleField label={t('builderForms.cp.show_continue')} checked={p.show_continue ?? true} onChange={(show_continue) => set({ show_continue })} />
            {(p.show_continue ?? true) && words('continue_label')}
          </>
        )}
        {type !== 'cart_items' && <ChoiceField label={t('builderForms.cb.boxLabel')} hint={t('builderForms.cb.boxHint')} value={p.box ?? 'none'} options={PART_BOXES} error={errors.box} onChange={(box) => set({ box })} />}
      </FormGroup>
      {bangla.length > 0 && <Bangla {...props} fields={bangla} />}
    </FormGroups>
  )
}
