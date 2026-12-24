import { fieldError, initialValues, submitValues, type FieldError, type FormValues } from '../builder/elements/form-values'
import type { CheckoutOwnField } from '../builder/templates/checkout-parts'
import type { FormField, FormSubmitValue } from '../builder/types'

/*
 * CB3: the shopper's answers to the inputs of its own a store put on its checkout design, checked
 * in the browser the way the server checks them against the published design (it decides).
 */

/** An own input as a field of the form builder (its checks and starting values are the same). */
const asFormField = (field: CheckoutOwnField): FormField => ({ ...field, kind: field.kind === 'time' || field.kind === 'hidden' || field.kind === 'label' ? 'text' : field.kind, reply_to: false })

/** The inputs shoppers fill in: the server takes the others' values from the design. */
const askedFor = (fields: readonly CheckoutOwnField[]) => fields.filter((field) => field.kind !== 'hidden' && !field.read_only)

const latinDigits = (text: string) => text.replace(/[০-৯]/g, (digit) => String(digit.charCodeAt(0) - 0x09e6))

/** The starting values: the design's, then what was typed earlier in this tab. */
export function ownFieldValues(fields: readonly CheckoutOwnField[], typed: FormValues | undefined): FormValues {
  const values = initialValues(fields.map(asFormField))
  for (const field of fields) {
    if (field.default_value !== '') values[field.id] = field.default_value
    const before = typed?.[field.id]
    if (before !== undefined && !field.read_only && typeof before === typeof values[field.id] && Array.isArray(before) === Array.isArray(values[field.id])) values[field.id] = before
  }
  return values
}

/** The problem with one answer, or null. */
export function ownFieldError(field: CheckoutOwnField, value: FormValues[string] | undefined): FieldError | null {
  if (field.kind === 'hidden' || field.read_only) return null
  const answer = typeof value === 'string' && (field.kind === 'number' || field.kind === 'phone') ? latinDigits(value) : value
  const error = fieldError(asFormField(field), answer)
  if (error || typeof answer !== 'string' || answer.trim() === '') return error
  const text = answer.trim()
  if (field.kind === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) return { key: 'content.builder.form.errorTime' }
  if (field.kind === 'number' && !/^-?\d{1,10}(\.\d{1,2})?$/.test(text)) return { key: 'content.builder.form.errorNumber' }
  if (field.min_length !== null && [...text].length < field.min_length) return { key: 'content.builder.form.errorMinLength', params: { min: field.min_length } }
  return null
}

/** The answers as the order request carries them (unanswered ones left out). */
export function ownFieldAnswers(fields: readonly CheckoutOwnField[], values: FormValues): Record<string, FormSubmitValue> {
  const asked = askedFor(fields)
  const typed = Object.fromEntries(asked.map((field) => {
    const value = values[field.id] ?? ''
    return [field.id, typeof value === 'string' && (field.kind === 'number' || field.kind === 'phone') ? latinDigits(value) : value]
  }))
  return submitValues(asked.map(asFormField), typed)
}
