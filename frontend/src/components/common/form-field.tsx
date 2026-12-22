import { cloneElement, useId, type ReactElement, type ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/use-i18n'

type FormFieldProps = {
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
  /** A single input-like element; it receives id and aria attributes. */
  children: ReactElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; 'aria-required'?: boolean }>
}

/** The "*" FormField puts beside a required label, for a label laid out by hand (a Select with its own Label). */
export function RequiredStar() {
  return <span aria-hidden className="text-sm leading-none text-destructive">*</span>
}

export function FormField({ label, error, hint, className, required, children }: FormFieldProps) {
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
      {cloneElement(children, {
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
