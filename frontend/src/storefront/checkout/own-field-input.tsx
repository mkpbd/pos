import { useId, type ReactNode } from 'react'
import { useController } from 'react-hook-form'
import { fieldNameClass, inputClass, useFieldNamesInside } from '../account/form-controls'
import { maxLengthOf } from '../builder/elements/form-values'
import type { CheckoutOwnField } from '../builder/templates/checkout-parts'
import type { FormField } from '../builder/types'
import { useLocale } from '../i18n/locale'
import type { CheckoutFormApi } from './checkout-context'
import { ownFieldError } from './own-fields'
import { SearchSelect } from './search-select'

const INPUT_TYPES: Partial<Record<CheckoutOwnField['kind'], string>> = { email: 'email', phone: 'tel', date: 'date', time: 'time' }

/** CB3: an input of the store's own on its checkout design (a hidden one draws nothing). */
export function OwnFieldInput({ form, field }: { form: CheckoutFormApi; field: CheckoutOwnField }) {
  const id = useId()
  const { t, digits, translateMessage } = useLocale()
  const { field: input, fieldState } = useController({ control: form.control, name: `design_fields.${field.id}` })
  const namesInside = useFieldNamesInside()
  if (field.kind === 'hidden') return null

  const value = input.value
  const text = typeof value === 'string' ? value : ''
  const name = field.required || field.read_only ? field.label : t('checkout.extra.optional', { label: field.label })
  // The problem in words with its numbers; a message of the server as it is.
  const problem = fieldState.error && (fieldState.error.type === 'server' ? null : ownFieldError(field, value))
  const message = fieldState.error && digits(problem ? t(problem.key, problem.params) : translateMessage(fieldState.error.message ?? ''))
  const note = message ? (
    <p id={`${id}-message`} className="text-sm text-sf-sale">
      {message}
    </p>
  ) : field.help ? (
    <p id={`${id}-message`} className="text-sm">
      {field.help}
    </p>
  ) : null
  const invalid = message ? true : undefined
  const required = field.required || undefined
  const common = { 'aria-invalid': invalid, 'aria-required': required, 'aria-describedby': note ? `${id}-message` : undefined }

  if (field.kind === 'radio' || field.kind === 'checkboxes') {
    const chosen = Array.isArray(value) ? value : []
    return (
      <fieldset className="flex flex-col gap-2" aria-describedby={common['aria-describedby']}>
        <legend className="mb-1.5 text-sm font-medium text-sf-heading">{name}</legend>
        {field.options.map((option) => (
          <label key={option.id} className="flex items-center gap-3 text-sf-heading">
            <input
              type={field.kind === 'radio' ? 'radio' : 'checkbox'}
              name={id}
              value={option.id}
              aria-invalid={invalid}
              checked={field.kind === 'radio' ? value === option.id : chosen.includes(option.id)}
              onChange={(event) => input.onChange(field.kind === 'radio' ? option.id : event.target.checked ? [...chosen, option.id] : chosen.filter((other) => other !== option.id))}
              onBlur={input.onBlur}
              className="size-4 shrink-0 accent-sf-accent"
            />
            {option.label}
          </label>
        ))}
        {note}
      </fieldset>
    )
  }
  if (field.kind === 'checkbox') {
    return (
      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-3 text-sf-heading">
          <input type="checkbox" checked={value === true} onChange={(event) => input.onChange(event.target.checked)} onBlur={input.onBlur} className="mt-1 size-4 shrink-0 accent-sf-accent" {...common} />
          {name}
        </label>
        {note}
      </div>
    )
  }

  // As the checkout's other fields: a date or time box shows no placeholder, so its name stays above.
  const inside = namesInside && field.kind !== 'date' && field.kind !== 'time'
  const placeholder = inside ? name : field.placeholder || undefined
  const box = { id, value: text, onChange: input.onChange, onBlur: input.onBlur, className: inputClass, readOnly: field.read_only || undefined, placeholder, ...common }
  const max = field.kind === 'time' ? undefined : maxLengthOf(field as unknown as FormField)
  let control: ReactNode
  if (field.kind === 'select') {
    const choose = placeholder ?? t('checkout.extra.choose')
    control = field.searchable ? (
      <SearchSelect id={id} options={field.options} value={text} onChange={input.onChange} onBlur={input.onBlur} placeholder={choose} invalid={invalid} required={required} describedBy={common['aria-describedby']} />
    ) : (
      <select id={id} value={text} onChange={input.onChange} onBlur={input.onBlur} className={`${inputClass} appearance-auto`} {...common}>
        <option value="">{choose}</option>
        {field.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    )
  } else if (field.kind === 'textarea') control = <textarea rows={3} maxLength={max} {...box} />
  else control = <input type={INPUT_TYPES[field.kind] ?? 'text'} inputMode={field.kind === 'number' ? 'decimal' : undefined} autoComplete={field.kind === 'phone' ? 'tel' : field.kind === 'email' ? 'email' : undefined} maxLength={max} {...box} />
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={fieldNameClass(inside)}>
        {name}
      </label>
      {control}
      {note}
    </div>
  )
}
