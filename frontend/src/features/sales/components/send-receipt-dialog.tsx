import { useId, useState, type FormEvent } from 'react'
import { CopyIcon, Loader2Icon, MailIcon, MessageSquareIcon, SendIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { copyText } from '@/features/marketing/clipboard'
import type { ReceiptChannel } from '@/features/sales/api'
import { sendReceiptError, useReceiptLinkQuery, useSendReceiptMutation, type SendReceiptResult } from '@/features/sales/receipt-send-api'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n/use-i18n'
import type { AdminMessageKey } from '@/i18n/types'

export type SendReceiptCustomer = { phone: string | null; email: string | null }

type Props = {
  saleId: string
  /** The sale's customer: their phone / e-mail fill the recipient (null for a walk-in sale). */
  customer: SendReceiptCustomer | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

type ChannelInfo = { value: ReceiptChannel; label: AdminMessageKey; icon: typeof MailIcon; field: AdminMessageKey; type: string; inputMode: 'tel' | 'email'; placeholder: string }

const CHANNEL: Record<ReceiptChannel, ChannelInfo> = {
  sms: { value: 'sms', label: 'till.send.sms', icon: MessageSquareIcon, field: 'till.send.mobile', type: 'tel', inputMode: 'tel', placeholder: '01XXXXXXXXX' },
  email: { value: 'email', label: 'till.send.email', icon: MailIcon, field: 'till.send.address', type: 'email', inputMode: 'email', placeholder: 'name@example.com' },
}
const CHANNELS = [CHANNEL.sms, CHANNEL.email]

/**
 * POS1d: sends a sale's receipt to the customer by SMS (a short text with the receipt link) or
 * e-mail (the full receipt), and copies the public receipt link. Used at the till after a sale and
 * on the sale page.
 */
export function SendReceiptDialog({ open, onOpenChange, ...props }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Mounted per opening: the recipient starts from the customer each time. */}
        {open && <SendReceiptForm {...props} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function SendReceiptForm({ saleId, customer, onClose }: Omit<Props, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const id = useId()
  const t = useT()
  const defaults: Record<ReceiptChannel, string> = { sms: customer?.phone?.trim() ?? '', email: customer?.email?.trim() ?? '' }
  const [channel, setChannel] = useState<ReceiptChannel>(() => (!defaults.sms && defaults.email ? 'email' : 'sms'))
  const [to, setTo] = useState(defaults)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [sent, setSent] = useState<SendReceiptResult | null>(null)
  const send = useSendReceiptMutation(saleId)
  const link = useReceiptLinkQuery(saleId)
  const url = link.data?.url ?? null
  const current = CHANNEL[channel]

  const reset = () => {
    setFieldError(null)
    setFormError(null)
    setSent(null)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const recipient = to[channel].trim()
    if (recipient === '') {
      setFieldError(channel === 'sms' ? t('till.send.mobileRequired') : t('till.send.emailRequired'))
      return
    }
    reset()
    send.mutate(
      { channel, to: recipient },
      {
        onSuccess: (result) => setSent(result),
        onError: (error) => {
          const problem = sendReceiptError(error)
          setFieldError(problem.field ?? null)
          setFormError(problem.form ?? null)
        },
      },
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('till.send.title')}</DialogTitle>
        <DialogDescription>{t('till.send.description')}</DialogDescription>
      </DialogHeader>
      <form id={`${id}-form`} noValidate onSubmit={submit} className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">{t('till.send.by')}</legend>
          <div role="radiogroup" aria-label={t('till.send.by')} className="grid grid-cols-2 gap-2">
            {CHANNELS.map((c) => (
              <label
                key={c.value}
                className={cn(
                  'flex cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                  channel === c.value ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-muted',
                )}
              >
                <input
                  type="radio"
                  name={`${id}-channel`}
                  value={c.value}
                  checked={channel === c.value}
                  onChange={() => { setChannel(c.value); reset() }}
                  className="sr-only"
                />
                <c.icon className="size-4" aria-hidden />
                {t(c.label)}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-to`}>{t(current.field)}</Label>
          <Input
            id={`${id}-to`}
            type={current.type}
            inputMode={current.inputMode}
            autoComplete="off"
            maxLength={channel === 'sms' ? 20 : 254}
            placeholder={current.placeholder}
            value={to[channel]}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? `${id}-to-error` : undefined}
            onChange={(e) => {
              const value = e.target.value
              setTo((t) => ({ ...t, [channel]: value }))
              reset()
            }}
          />
          {fieldError && <p id={`${id}-to-error`} className="text-sm text-destructive">{fieldError}</p>}
        </div>

        {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
        {sent && (
          <p role="status" className={cn('text-sm', sent.status === 'queued' ? 'text-success' : 'text-destructive')} data-testid="receipt-sent">
            {sent.status === 'queued' ? t('till.send.sent', { to: sent.recipient_masked }) : sent.status === 'skipped' ? t('till.send.skipped', { to: sent.recipient_masked }) : t('till.send.failed', { to: sent.recipient_masked })}
          </p>
        )}
      </form>
      <DialogFooter className="gap-2 sm:justify-between">
        {url ? (
          <Button type="button" variant="outline" onClick={() => void copyText(url, t('till.send.linkCopied'))}>
            <CopyIcon data-icon="inline-start" /> {t('till.send.copyLink')}
          </Button>
        ) : (
          <span className="hidden sm:block" />
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>{sent ? t('common.done') : t('common.cancel')}</Button>
          <Button type="submit" form={`${id}-form`} disabled={send.isPending}>
            {send.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />}
            {t('till.send.send')}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}
