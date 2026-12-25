import { cloneElement, use, useId, useState, type ReactElement, type ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/use-i18n'
import { PartViewCtx, type PartView } from './page-part-context'

type FormFieldProps = {
  /**
   * U5: the field's own name in the form (and in what is sent). A page design can then give it other
   * words, a help text, another place and width, or leave it out (one with an error always shows).
   */
  name?: string
  label: string
  error?: string
  hint?: ReactNode
  className?: string
  /**
   * UX-PC-02: a "*" beside the label (outside it, so the field's name stays the label) and
   * `aria-required` on the input, which screen readers announce. A child that wraps its input
   * passes `aria-required` on itself. Optional: forms adopt it module by module.
   */
  required?: boolean
  /**
   * A single input-like element; it receives id and aria attributes. One that takes its name from an
   * `aria-label` (a Select's trigger) is a function of the label, so both say the same:
   * `{(label) => <Select …><SelectTrigger aria-label={label}>…}`
   */
  children: Control | ((label: string) => Control)
}

type Control = ReactElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; 'aria-required'?: boolean }>

/** The "*" FormField puts beside a required label, for a label laid out by hand (a Select with its own Label). */
export function RequiredStar() {
  return <span aria-hidden className="text-sm leading-none text-destructive">*</span>
}

export function FormField({ name, ...field }: FormFieldProps) {
  const view = use(PartViewCtx)
  return view && name !== undefined ? <DesignedField {...field} name={name} view={view} /> : <Field {...field} />
}
/** It is an item of the part it stands in (see PageItem in ./page-part.tsx). */
FormField.itemProp = 'name'

/** One the design leaves out shows once it has an error, and stays: the error can go with the first key typed. */
function DesignedField({ name, view, ...field }: FormFieldProps & { name: string; view: PartView }) {
  const [failed, setFailed] = useState(false)
  if (field.error && !failed) setFailed(true)
  return view.item(name, (words, help) => <Field {...field} label={words(field.label)} hint={help(field.hint)} />, failed)
}

function Field({ label, error, hint, className, required, children }: Omit<FormFieldProps, 'name'>) {
  const id = useId()
  // Client-side (zod) messages are dictionary keys; server messages arrive in the user's language.
  const { message } = useI18n()
  const messageId = `${id}-message`

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {required ? (
        <div className="flex items-center gap-0.5">
          <Label htmlFor={id}>{label}</Label>
          <RequiredStar />
        </div>
      ) : (
        <Label htmlFor={id}>{label}</Label>
      )}
      {cloneElement(typeof children === 'function' ? children(label) : children, {
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error || hint ? messageId : undefined,
        ...(required ? { 'aria-required': true } : {}),
      })}
      {error ? (
        <p id={messageId} className="text-sm text-destructive">
          {message(error)}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
