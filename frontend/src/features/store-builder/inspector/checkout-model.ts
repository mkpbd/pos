/*
 * CB1–CB3 editor model (pure): plain words for the checkout's own parts and the store's own
 * inputs, what a changed kind of input keeps, and friendly messages for their problems. The prop
 * rules are the storefront's (`checkoutPartPropProblems` in validate.ts).
 */

import { ClockIcon, EyeOffIcon, TagIcon } from 'lucide-react'
import { translate } from '@/i18n/use-i18n'
import {
  CHECKOUT_BOX_PARTS,
  CHECKOUT_BOX_PLACES,
  CHECKOUT_FIELD_DEFAULT_KINDS,
  CHECKOUT_FIELD_READ_ONLY_KINDS,
  CHECKOUT_PART_TEXT,
  CHECKOUT_PART_TYPES,
  type CheckoutBoxPlace,
  type CheckoutButtonAlign,
  type CheckoutButtonSize,
  type CheckoutFieldKind,
  type CheckoutFieldPhoneWidth,
  type CheckoutFieldPlace,
  type CheckoutFieldProps,
  type CheckoutFieldWidth,
  type CheckoutPartBox,
  type CheckoutPartField,
} from '@/storefront/builder/templates/checkout-parts'
import { checkoutPartPropProblems, type PropProblem } from '@/storefront/builder/prop-problems'
import { B8B_LIMITS } from '@/storefront/builder/validate'
import type { BuilderContent } from '@/storefront/builder/types'
import { elementName } from '../builder-text'
import { elementOfType } from '../checkout-fields-edit'
import { withLabels } from './b18-motion'
import { FORM_FIELD_KINDS, isChoice } from './b8b-model'

export const CHECKOUT_TYPES: ReadonlySet<string> = new Set(CHECKOUT_PART_TYPES)

export const PART_BOXES: { value: CheckoutPartBox; label: string }[] = withLabels('builderForms.cb.box', 'value', [{ value: 'filled' }, { value: 'outlined' }, { value: 'plain' }, { value: 'none' }] as const)
export const BUTTON_SIZES: { value: CheckoutButtonSize; label: string }[] = withLabels('builderForms.cb.buttonSize', 'value', [{ value: 'sm' }, { value: 'md' }, { value: 'lg' }] as const)
export const BUTTON_ALIGNS: { value: CheckoutButtonAlign; label: string }[] = withLabels('builderForms.cb.buttonAlign', 'value', [{ value: 'full' }, { value: 'left' }, { value: 'center' }, { value: 'right' }] as const)
export const FIELD_WIDTHS: { value: CheckoutFieldWidth; label: string }[] = withLabels('builderForms.cb.width', 'value', [{ value: 'full' }, { value: 'half' }, { value: 'third' }, { value: 'two_thirds' }] as const)
export const FIELD_PHONE_WIDTHS: { value: CheckoutFieldPhoneWidth; label: string }[] = withLabels('builderForms.cb.phoneWidth', 'value', [{ value: 'full' }, { value: 'half' }] as const)

/** The standard field's name in the admin's language. */
export const partFieldName = (id: CheckoutPartField['id']): string => translate(`builderForms.cb.field.${id}`)

/** The kinds of an own input: the form builder's, a time, and a value sent along unseen. */
export const CHECKOUT_FIELD_KINDS: { kind: CheckoutFieldKind; label: string; hint: string; icon: typeof ClockIcon }[] = [
  ...FORM_FIELD_KINDS,
  {
    kind: 'time',
    icon: ClockIcon,
    get label() {
      return translate('builderForms.cb.kind.time')
    },
    get hint() {
      return translate('builderForms.cb.kindHint.time')
    },
  },
  {
    kind: 'hidden',
    icon: EyeOffIcon,
    get label() {
      return translate('builderForms.cb.kind.hidden')
    },
    get hint() {
      return translate('builderForms.cb.kindHint.hidden')
    },
  },
  {
    kind: 'label',
    icon: TagIcon,
    get label() {
      return translate('builderForms.cb.kind.label')
    },
    get hint() {
      return translate('builderForms.cb.kindHint.label')
    },
  },
]

/** CB4: the kinds offered first (Add panel, a box's "Add a field"); the rest are in the field's own form. */
export const COMMON_FIELD_KINDS = (['text', 'textarea', 'select', 'label', 'radio', 'checkbox', 'checkboxes', 'number', 'date'] as const).map((kind) => CHECKOUT_FIELD_KINDS.find((entry) => entry.kind === kind)!)

/** CB4: the places an own input can have on this page, by name; '' first. */
export function fieldPlaces(content: BuilderContent): { value: CheckoutFieldPlace; label: string }[] {
  const boxes = CHECKOUT_BOX_PARTS.filter((part) => elementOfType(content, part)).flatMap((part): { value: CheckoutFieldPlace; label: string }[] => {
    const name = elementName(part)
    const places: readonly CheckoutBoxPlace[] = CHECKOUT_BOX_PLACES[part]
    if (places.length === 1) return [{ value: places[0]!, label: translate('builderForms.cb.place.in', { part: name }) }]
    return places.map((place) => ({
      value: place,
      label: place.endsWith('_start')
        ? translate('builderForms.cb.place.start', { part: name })
        : place.endsWith('_end')
          ? translate('builderForms.cb.place.end', { part: name })
          : translate('builderForms.cb.place.after', { part: name, field: partFieldName(place as CheckoutPartField['id']) }),
    }))
  })
  return [{ value: '', label: translate('builderForms.cb.place.own') }, ...boxes]
}

export const isChoiceKind = (kind: CheckoutFieldKind) => kind !== 'time' && kind !== 'hidden' && kind !== 'label' && isChoice(kind)
export const hasExample = (kind: CheckoutFieldKind) => ['text', 'email', 'phone', 'textarea', 'number', 'select'].includes(kind)
export const hasDefault = (kind: CheckoutFieldKind) => CHECKOUT_FIELD_DEFAULT_KINDS.includes(kind)
export const canBeReadOnly = (kind: CheckoutFieldKind) => CHECKOUT_FIELD_READ_ONLY_KINDS.includes(kind)

/** An own input after its kind changed: only what applies to the new kind stays (as the server keeps it). */
export function withFieldKind(props: CheckoutFieldProps, kind: CheckoutFieldKind): CheckoutFieldProps {
  const choice = isChoiceKind(kind)
  const text = kind === 'text' || kind === 'textarea'
  const options = choice ? (props.options.length >= B8B_LIMITS.formOptions.min ? props.options : [{ id: 'o_1', label: 'Choice 1' }, { id: 'o_2', label: 'Choice 2' }]) : []
  const sameValue = hasDefault(kind) && choice === isChoiceKind(props.kind) && (kind !== 'number' || /^-?\d{1,10}(\.\d{1,2})?$/.test(props.default_value))
  return {
    ...props,
    kind,
    placeholder: hasExample(kind) ? props.placeholder : '',
    required: kind !== 'hidden' && kind !== 'label' && props.required,
    options,
    min: kind === 'number' ? props.min : null,
    max: kind === 'number' ? props.max : null,
    max_length: text ? props.max_length : null,
    min_length: text ? props.min_length : null,
    searchable: kind === 'select' && props.searchable,
    default_value: sameValue ? props.default_value : '',
    read_only: canBeReadOnly(kind) && props.read_only && sameValue,
  }
}

const T = CHECKOUT_PART_TEXT
const LIMITS: Record<string, number> = { title: T.title, trust_text: T.trust_text, default_value: T.field.default_value, ...T.part_field }

/** A friendly message for a problem of a checkout part or an own input. */
export function checkoutPartMessage(type: string, problem: PropProblem): string {
  const key = problem.path.split('.').pop() ?? ''
  const own = type === 'checkout_field'
  if (problem.code === 'too_long') {
    const max = own && key in T.field ? T.field[key as keyof typeof T.field] : type === 'checkout_submit' && key === 'label' ? T.submit_label : (LIMITS[key] ?? null)
    return max ? translate('builderInspector.v.atMost', { max: String(max) }) : translate('builderInspector.v.tooLong')
  }
  if (own) {
    if (problem.path === 'label' && problem.code === 'required') return translate('builderForms.cb.problem.label')
    if (problem.path.startsWith('options.')) return translate('builderForms.cb.problem.choice')
    if (problem.path === 'options') return translate('builderForms.cb.problem.choices', { min: B8B_LIMITS.formOptions.min, max: B8B_LIMITS.formOptions.max })
    if (problem.path === 'default_value') return translate(problem.code === 'required' ? 'builderForms.cb.problem.value' : 'builderForms.cb.problem.number')
    if (problem.path === 'max') return translate('builderForms.cb.problem.range')
    if (problem.path === 'min_length' && problem.code === 'out_of_range') return translate('builderForms.cb.problem.lengths')
    if (problem.path === 'min_length' || problem.path === 'max_length') return translate('builderForms.cb.problem.length', { min: B8B_LIMITS.formMaxLength.min, max: B8B_LIMITS.formMaxLength.max })
  }
  return translate('builderInspector.v.chooseOption')
}

/** Every problem of a checkout part: `{path: 'props.<field>', message}`. */
export const checkoutPartProblems = (type: string, props: unknown): { path: string; message: string }[] =>
  checkoutPartPropProblems(type, props).map((problem) => ({ path: `props.${problem.path}`, message: checkoutPartMessage(type, problem) }))
