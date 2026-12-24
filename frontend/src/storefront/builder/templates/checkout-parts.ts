import type { BuilderPage, FormField, FormFieldKind, FormFieldOption, RenderElement, RenderPageSection } from '../types'
import type { CheckoutInputStyle, CheckoutLabelStyle, CheckoutOptionStyle, CheckoutSectionStyle } from './types'

/*
 * CB1–CB3: the checkout's own parts — each block of the standard checkout as an element of its own
 * (only in `template:checkout`), so a design can move, size and style them one by one, and
 * `checkout_field`, an input of the store's own. One place for their shapes and what a published
 * design says about the checkout form; the server (ElementRegistry::CHECKOUT) defines the same.
 */

export const CHECKOUT_PART_TYPES = [
  'checkout_contact', 'checkout_address', 'checkout_delivery', 'checkout_payment',
  'checkout_extra', 'checkout_notes', 'checkout_summary', 'checkout_submit', 'checkout_field',
] as const
export type CheckoutPartType = (typeof CHECKOUT_PART_TYPES)[number]

/** The parts without which nobody can order: a design made of parts needs each, shown to everyone. */
export const CHECKOUT_REQUIRED_PARTS = [
  'checkout_contact', 'checkout_address', 'checkout_delivery', 'checkout_payment', 'checkout_summary', 'checkout_submit',
] as const satisfies readonly CheckoutPartType[]

export function isCheckoutPartType(type: unknown): type is CheckoutPartType {
  return (CHECKOUT_PART_TYPES as readonly unknown[]).includes(type)
}

/** The box around a part: as the whole checkout's (`section_style`), or none at all. */
export type CheckoutPartBox = CheckoutSectionStyle | 'none'
export type CheckoutButtonSize = 'sm' | 'md' | 'lg'
export type CheckoutButtonAlign = 'full' | 'left' | 'center' | 'right'
/** Of the part's width: all, half, a third, two thirds. */
export type CheckoutFieldWidth = 'full' | 'half' | 'third' | 'two_thirds'
export type CheckoutFieldPhoneWidth = 'full' | 'half'

export type CheckoutContactFieldId = 'name' | 'email' | 'phone'
export type CheckoutAddressFieldId = 'division' | 'district' | 'area' | 'postcode' | 'address_line'

/** CB2: one standard field of the contact or address part. '' = the standard words (or the store's own name for it). */
export type CheckoutPartField = {
  id: CheckoutContactFieldId | CheckoutAddressFieldId
  width: CheckoutFieldWidth
  phone_width: CheckoutFieldPhoneWidth
  /** ✱ ≤ 60. */
  label: string
  /** ✱ ≤ 80. */
  placeholder: string
  /** ✱ ≤ 160. */
  help: string
  /** Only CHECKOUT_OPTIONAL_FIELDS; one the store's settings require is asked for anyway. */
  hidden: boolean
}

type PartHeading = {
  /** ✱ ≤ 80 ('' = the standard heading). */
  title: string
  show_title: boolean
  /** The part's number before its heading (counted down the page). */
  show_number: boolean
  box: CheckoutPartBox
}
type PartInputs = { input_style: CheckoutInputStyle; label_style: CheckoutLabelStyle }

export type CheckoutFieldsPartProps = PartHeading & PartInputs & { fields: CheckoutPartField[] }
export type CheckoutOptionsPartProps = PartHeading & { option_style: CheckoutOptionStyle; show_icons: boolean; accent_color: string | null }
/** The store's own fields of Settings → Checkout. */
export type CheckoutExtraProps = PartHeading & PartInputs
export type CheckoutNotesProps = PartHeading & PartInputs & { open: boolean }
export type CheckoutSummaryProps = Omit<PartHeading, 'show_number'> & {
  sticky: boolean
  /** On phones its column comes first, as on the standard page. */
  phone_first: boolean
  show_coupon: boolean
  show_edit_cart: boolean
}
export type CheckoutSubmitProps = {
  /** ✱ ≤ 60 ('' = "Place order"). */
  label: string
  box: CheckoutPartBox
  button_size: CheckoutButtonSize
  button_align: CheckoutButtonAlign
  button_color: string | null
  button_text_color: string | null
  show_trust: boolean
  /** ✱ ≤ 160. */
  trust_text: string
  mobile_bar: boolean
}

/** `label` (CB4): words between the inputs, asking nothing. */
export type CheckoutFieldKind = FormFieldKind | 'time' | 'hidden' | 'label'
/** CB3: an input of the store's own; its answer is kept on the order under its name. */
export type CheckoutFieldProps = PartInputs & {
  kind: CheckoutFieldKind
  /** ✱ 1–80. */
  label: string
  /** ✱ ≤ 80. */
  placeholder: string
  /** ✱ ≤ 160. */
  help: string
  required: boolean
  /** select / radio / checkboxes: 2–20 (label ✱ ≤ 80); [] for the other kinds. */
  options: FormFieldOption[]
  min: number | null
  max: number | null
  max_length: number | null
  min_length: number | null
  /** select only: a box to search the choices. */
  searchable: boolean
  /** An option's id for select / radio, else the value itself; CHECKOUT_FIELD_DEFAULT_KINDS only. */
  default_value: string
  /** Shown but not changeable (text, textarea, number); the server uses `default_value`. */
  read_only: boolean
  /** CB4: '' = by itself, else its place inside a part's box. */
  place: CheckoutFieldPlace
  /** Of the box's width, as a standard field's. */
  width: CheckoutFieldWidth
  phone_width: CheckoutFieldPhoneWidth
}

/**
 * CB4: the places for own inputs inside a part's box: at its start or end, or right after one of its
 * standard fields. Each of these parts is on every published checkout, shown to everyone, so what is
 * asked there is never lost. A part is on a page once, so a place says whose box it is.
 */
export const CHECKOUT_BOX_PLACES = {
  checkout_contact: ['contact_start', 'name', 'email', 'phone', 'contact_end'],
  checkout_address: ['address_start', 'division', 'district', 'area', 'postcode', 'address_line', 'address_end'],
  checkout_delivery: ['delivery'],
  checkout_payment: ['payment'],
  checkout_submit: ['submit'],
} as const satisfies Partial<Record<CheckoutPartType, readonly string[]>>
export type CheckoutBoxPart = keyof typeof CHECKOUT_BOX_PLACES
export type CheckoutBoxPlace = (typeof CHECKOUT_BOX_PLACES)[CheckoutBoxPart][number]
export type CheckoutFieldPlace = '' | CheckoutBoxPlace

export const CHECKOUT_BOX_PARTS = Object.keys(CHECKOUT_BOX_PLACES) as CheckoutBoxPart[]

/** The part whose box a place is in (null: by itself). */
export const placePart = (place: unknown): CheckoutBoxPart | null => CHECKOUT_BOX_PARTS.find((part) => (CHECKOUT_BOX_PLACES[part] as readonly unknown[]).includes(place)) ?? null

type PlacedElement = { id: string; type: string; props?: unknown; columns?: readonly { elements?: readonly PlacedElement[] }[] }

/**
 * CB4: the own inputs a page draws inside a part's box, by part, in the page's order. One whose
 * part is not on the page is left out: it is drawn where it stands.
 */
export function boxedFields<E extends PlacedElement>(sections: readonly { columns?: readonly { elements?: readonly E[] }[] }[]): ReadonlyMap<CheckoutBoxPart, readonly E[]> {
  const boxed = new Map<CheckoutBoxPart, E[]>()
  const parts = new Set<string>()
  const visit = (columns: readonly { elements?: readonly PlacedElement[] }[] | undefined) => {
    for (const element of (columns ?? []).flatMap((column) => column.elements ?? [])) {
      if (element.type === 'inner_row') visit(element.columns)
      else if (element.type === 'checkout_field') {
        const part = placePart(isObject(element.props) ? element.props.place : null)
        if (part) boxed.set(part, [...(boxed.get(part) ?? []), element as E])
      } else parts.add(element.type)
    }
  }
  for (const section of sections) visit(section.columns)
  for (const part of boxed.keys()) if (!parts.has(part)) boxed.delete(part)
  return boxed
}

export const CHECKOUT_PART_ENUMS = {
  box: ['filled', 'outlined', 'plain', 'none'],
  buttonSize: ['sm', 'md', 'lg'],
  buttonAlign: ['full', 'left', 'center', 'right'],
  fieldWidth: ['full', 'half', 'third', 'two_thirds'],
  fieldPhoneWidth: ['full', 'half'],
  fieldPlace: ['', 'contact_start', 'name', 'email', 'phone', 'contact_end', 'address_start', 'division', 'district', 'area', 'postcode', 'address_line', 'address_end', 'delivery', 'payment', 'submit'],
  fieldKind: ['text', 'email', 'phone', 'textarea', 'number', 'select', 'radio', 'checkbox', 'checkboxes', 'date', 'time', 'hidden', 'label'],
} as const satisfies { fieldKind: readonly CheckoutFieldKind[]; fieldPlace: readonly CheckoutFieldPlace[]; box: readonly CheckoutPartBox[] } & Record<string, readonly string[]>

/** Text limits (✱ translatable). */
export const CHECKOUT_PART_TEXT = {
  title: 80,
  submit_label: 60,
  trust_text: 160,
  part_field: { label: 60, placeholder: 80, help: 160 },
  field: { label: 80, placeholder: 80, help: 160, option: 80, default_value: 255 },
} as const

/** The translatable texts of each part with their longest length (the registry's patterns). */
export const CHECKOUT_PART_TEXT_LIMITS: Record<CheckoutPartType, Record<string, number>> = (() => {
  const { title, submit_label, trust_text, part_field: f, field } = CHECKOUT_PART_TEXT
  const fields = { title, 'fields.*.label': f.label, 'fields.*.placeholder': f.placeholder, 'fields.*.help': f.help }
  return {
    checkout_contact: fields,
    checkout_address: fields,
    checkout_delivery: { title },
    checkout_payment: { title },
    checkout_extra: { title },
    checkout_notes: { title },
    checkout_summary: { title },
    checkout_submit: { label: submit_label, trust_text },
    checkout_field: { label: field.label, placeholder: field.placeholder, help: field.help, 'options.*.label': field.option },
  }
})()

/** The most inputs of its own one checkout design holds. */
export const CHECKOUT_FIELDS_MAX = 20

/** The standard fields a design may leave out. */
export const CHECKOUT_OPTIONAL_FIELDS: readonly CheckoutPartField['id'][] = ['email', 'division', 'postcode']

/** The kinds that may start with a value, and those shoppers may only read. */
export const CHECKOUT_FIELD_DEFAULT_KINDS: readonly CheckoutFieldKind[] = ['text', 'textarea', 'number', 'select', 'radio', 'hidden']
export const CHECKOUT_FIELD_READ_ONLY_KINDS: readonly CheckoutFieldKind[] = ['text', 'textarea', 'number']

const FIELD_WIDTHS: Record<'checkout_contact' | 'checkout_address', readonly (readonly [CheckoutPartField['id'], CheckoutFieldWidth])[]> = {
  checkout_contact: [['name', 'full'], ['email', 'half'], ['phone', 'half']],
  checkout_address: [['division', 'half'], ['district', 'half'], ['area', 'half'], ['postcode', 'half'], ['address_line', 'full']],
}

/** A part's standard fields as a new design has them. */
export function standardPartFields(type: 'checkout_contact' | 'checkout_address'): CheckoutPartField[] {
  return FIELD_WIDTHS[type].map(([id, width]) => ({ id, width, phone_width: 'full', label: '', placeholder: '', help: '', hidden: false }))
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const oneOf = <T extends string>(value: unknown, known: readonly T[]): T | undefined => ((known as readonly unknown[]).includes(value) ? (value as T) : undefined)
const textOf = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '')
const numberOf = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/** The fields of a contact / address part, whatever the payload holds: every standard field once, in the design's order. */
export function readPartFields(type: 'checkout_contact' | 'checkout_address', value: unknown): CheckoutPartField[] {
  const standard = standardPartFields(type)
  const T = CHECKOUT_PART_TEXT.part_field
  const out: CheckoutPartField[] = []
  for (const item of Array.isArray(value) ? value : []) {
    const base = isObject(item) ? standard.find((field) => field.id === item.id) : undefined
    if (!base || !isObject(item) || out.some((field) => field.id === base.id)) continue
    out.push({
      id: base.id,
      width: oneOf(item.width, CHECKOUT_PART_ENUMS.fieldWidth) ?? base.width,
      phone_width: oneOf(item.phone_width, CHECKOUT_PART_ENUMS.fieldPhoneWidth) ?? 'full',
      label: textOf(item.label, T.label),
      placeholder: textOf(item.placeholder, T.placeholder),
      help: textOf(item.help, T.help),
      hidden: item.hidden === true && CHECKOUT_OPTIONAL_FIELDS.includes(base.id),
    })
  }
  return [...out, ...standard.filter((field) => !out.some((given) => given.id === field.id))]
}

/** CB3: an own input as the checkout form uses it: the form builder's field (checked like one) with the extras. */
export type CheckoutOwnField = Omit<FormField, 'kind' | 'reply_to'> & Pick<CheckoutFieldProps, 'kind' | 'min_length' | 'searchable' | 'default_value' | 'read_only'>

/** An own input's props, whatever the payload holds; null = not an input this build knows. */
export function readOwnField(id: string, value: unknown): CheckoutOwnField | null {
  const p = isObject(value) ? value : {}
  const kind = oneOf(p.kind, CHECKOUT_PART_ENUMS.fieldKind)
  if (!kind) return null
  const T = CHECKOUT_PART_TEXT.field
  const isText = kind === 'text' || kind === 'textarea'
  const choice = kind === 'select' || kind === 'radio' || kind === 'checkboxes'
  return {
    id,
    kind,
    label: textOf(p.label, T.label),
    placeholder: textOf(p.placeholder, T.placeholder),
    help: textOf(p.help, T.help),
    required: p.required === true,
    options: choice && Array.isArray(p.options) ? p.options.filter((o): o is FormFieldOption => isObject(o) && typeof o.id === 'string' && typeof o.label === 'string') : [],
    min: kind === 'number' ? numberOf(p.min) : null,
    max: kind === 'number' ? numberOf(p.max) : null,
    max_length: isText ? numberOf(p.max_length) : null,
    min_length: isText ? numberOf(p.min_length) : null,
    searchable: kind === 'select' && p.searchable === true,
    default_value: CHECKOUT_FIELD_DEFAULT_KINDS.includes(kind) ? textOf(p.default_value, T.default_value) : '',
    read_only: CHECKOUT_FIELD_READ_ONLY_KINDS.includes(kind) && p.read_only === true,
  }
}

/** What a design made of parts says about the checkout form. */
export type CheckoutDesign = {
  /** The published version filled in (the server enforces its required inputs); null in a draft preview. */
  version: number | null
  /** The store's own inputs, in the design's order. */
  fields: CheckoutOwnField[]
  /** The optional standard fields left out. */
  hidden: ReadonlySet<CheckoutPartField['id']>
  /** Whether the settings' own fields have a place of their own (else they show above the order button). */
  hasExtra: boolean
  submit: { label: string; mobileBar: boolean }
}

/** The elements of a payload that are drawn (not hidden), inner rows included, in document order. */
function shownElements(sections: readonly RenderPageSection[] | undefined): RenderElement[] {
  const out: RenderElement[] = []
  const visit = (elements: readonly RenderElement[] | undefined) => {
    for (const element of elements ?? []) {
      if (element.hidden === true) continue
      out.push(element)
      if (element.type === 'inner_row') for (const column of element.columns ?? []) visit(column.elements)
    }
  }
  for (const section of sections ?? []) {
    if (section.type === 'global_section' || section.hidden === true) continue
    for (const column of section.columns ?? []) visit(column.elements)
  }
  return out
}

/** CB1: the design of a checkout made of parts, or null when a part nobody can order without is missing (the standard page then shows). */
export function checkoutDesignOf(page: { sections: readonly RenderPageSection[]; document?: BuilderPage['document'] } | null | undefined): CheckoutDesign | null {
  const elements = shownElements(page?.sections)
  if (!CHECKOUT_REQUIRED_PARTS.every((type) => elements.some((element) => element.type === type))) return null
  const propsOf = (type: CheckoutPartType) => (elements.find((element) => element.type === type)?.props ?? {}) as Record<string, unknown>
  const submit = propsOf('checkout_submit')
  return {
    version: page?.document?.source === 'draft' ? null : (page?.document?.version ?? null),
    // A label asks nothing.
    fields: elements.flatMap((element) => (element.type === 'checkout_field' ? (readOwnField(element.id, element.props) ?? []) : [])).filter((field) => field.kind !== 'label'),
    hidden: new Set((['checkout_contact', 'checkout_address'] as const).flatMap((type) => readPartFields(type, propsOf(type).fields).filter((field) => field.hidden).map((field) => field.id))),
    hasExtra: elements.some((element) => element.type === 'checkout_extra'),
    submit: { label: textOf(submit.label, CHECKOUT_PART_TEXT.submit_label).trim(), mobileBar: submit.mobile_bar !== false },
  }
}
