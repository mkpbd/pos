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
   * UX-PC-02: a "*" after the label ("required" for screen readers, also when the child is a
   * wrapper the aria attributes cannot reach) and `aria-required` on the input. Optional:
   * forms adopt it module by module.
   */
  required?: boolean
  /** A single input-like element; it receives id and aria attributes. */
  children: ReactElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; 'aria-required'?: boolean }>
}

export function FormField({ label, error, hint, className, required, children }: FormFieldProps) {
  const id = useId()
  // Client-side (zod) messages are dictionary keys; server messages arrive in the user's language.
  const { message, t } = useI18n()
  const messageId = `${id}-message`

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id}>
        {label}
        {required && (
          <>
            <span aria-hidden className="-ml-1 text-destructive">*</span>
            <span className="sr-only">({t('common.required')})</span>
          </>
        )}
      </Label>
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
