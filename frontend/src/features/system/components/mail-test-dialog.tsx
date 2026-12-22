import { useState, type FormEvent } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useSendTestMailMutation } from '@/features/system/api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** POST /platform/system/mail-test — sent synchronously, so a mail server failure shows up right here. */
export function MailTestDialog({ open, onOpenChange, defaultTo }: { open: boolean; onOpenChange: (open: boolean) => void; defaultTo: string }) {
  const t = useT()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('system.mail.title')}</DialogTitle>
          <DialogDescription>{t('system.mail.description')}</DialogDescription>
        </DialogHeader>
        {/* Mounted only while open: every opening starts from a clean form. */}
        {open && <MailTestForm defaultTo={defaultTo} onDone={() => onOpenChange(false)} onCancel={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function MailTestForm({ defaultTo, onDone, onCancel }: { defaultTo: string; onDone: () => void; onCancel: () => void }) {
  const t = useT()
  const send = useSendTestMailMutation()
  const [to, setTo] = useState(defaultTo)
  const [fieldError, setFieldError] = useState<string | undefined>()
  const [failure, setFailure] = useState<string | null>(null)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const address = to.trim()
    setFailure(null)
    if (!EMAIL.test(address)) {
      setFieldError(t('system.mail.invalid'))
      return
    }
    setFieldError(undefined)
    send.mutate(address, {
      onSuccess: () => {
        toast.success(t('system.mail.sent', { address }))
        onDone()
      },
      onError: (error) => {
        if (error instanceof ApiError && error.code === 'VALIDATION_FAILED' && error.fieldErrors.to?.[0]) {
          setFieldError(error.fieldErrors.to[0])
          return
        }
        // MAIL_FAILED already reads "The test e-mail could not be sent: <reason>".
        setFailure(errorMessage(error))
      },
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FormField label={t('system.mail.to')} error={fieldError}>
        <Input type="email" autoComplete="email" value={to} onChange={(e) => setTo(e.target.value)} />
      </FormField>
      {failure && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm break-words text-destructive">
          {failure}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={send.isPending}>
          {send.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" aria-hidden />}
          {t('system.mail.send')}
        </Button>
      </DialogFooter>
    </form>
  )
}
