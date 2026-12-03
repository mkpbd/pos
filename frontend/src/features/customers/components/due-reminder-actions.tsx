import { Loader2Icon, MessageCircleIcon, SendIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCan } from '@/features/auth/use-auth'
import { useCustomerQuery, useSendDueReminderMutation, type Customer } from '@/features/customers/api'
import { errorMessage } from '@/i18n/api-errors'
import type { AdminTranslate } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { compareDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

function reminderError(error: unknown, t: AdminTranslate): string {
  if (!(error instanceof ApiError)) return errorMessage(error)
  if (error.code === 'SMS_NOT_READY') return t('customers.reminder.smsNotReady')
  if (error.code === 'SMS_TEMPLATE_OFF') return t('customers.reminder.smsOff')
  if (error.code === 'NO_DUE') return t('customers.reminder.noDue')
  if (error.status === 429) return t('customers.reminder.tooMany')
  if (error.code === 'VALIDATION_FAILED') return Object.values(error.fieldErrors).flat()[0] ?? errorMessage(error)
  return errorMessage(error)
}

/**
 * R1: on a customer who owes money, "Send due reminder (SMS)" (customers.manage or
 * payments.collect) and a WhatsApp click-to-chat link with the same text (from the customer's
 * detail; null without a phone or a balance).
 */
export function DueReminderActions({ customer, balance }: { customer: Customer; balance: string }) {
  const can = useCan()
  const t = useT()
  const detail = useCustomerQuery(customer.id)
  const send = useSendDueReminderMutation(customer.id)
  const owes = compareDecimal(balance, '0') > 0
  const whatsapp = detail.data?.whatsapp_reminder_url ?? null
  const canSend = (can('customers.manage') || can('payments.collect')) && !!customer.phone

  if (!owes || (!canSend && !whatsapp)) return null
  const sent = send.data

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {canSend && (
          <Button size="sm" variant="outline" disabled={send.isPending} onClick={() => send.mutate()}>
            {send.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />}
            {t('customers.reminder.send')}
          </Button>
        )}
        {whatsapp && whatsapp.startsWith('https://wa.me/') && (
          <Button size="sm" variant="outline" asChild>
            <a href={whatsapp} target="_blank" rel="noopener noreferrer">
              <MessageCircleIcon data-icon="inline-start" /> WhatsApp
            </a>
          </Button>
        )}
      </div>
      {send.error && <p role="alert" className="text-sm text-destructive">{reminderError(send.error, t)}</p>}
      {sent && (
        <p role="status" className={cn('text-sm', sent.status === 'failed' || sent.status === 'skipped' ? 'text-destructive' : 'text-success')} data-testid="due-reminder-sent">
          {sent.status === 'failed' ? t('customers.reminder.failed', { recipient: sent.recipient_masked }) : sent.status === 'skipped' ? t('customers.reminder.skipped', { recipient: sent.recipient_masked }) : t('customers.reminder.sent', { recipient: sent.recipient_masked })}
        </p>
      )}
    </div>
  )
}
