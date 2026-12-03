import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import type { SupplierRef } from '@/features/purchasing/api'
import { useAddFollowUpMutation, useChangeExpectedDateMutation, useRemindSupplierMutation } from '@/features/purchasing/deliveries'
import { useSupplierQuery } from '@/features/suppliers/api'
import { ApiError } from '@/lib/api/client'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

/** SC5: the order a delivery action works on (a PO, or an Expected deliveries row). */
export type DeliveryOrder = { id: string; number: string; supplier: SupplierRef | null; expected_date: string | null }
export type DeliveryAction = 'date' | 'follow-up' | 'remind'

const DATE = /^\d{4}-\d{2}-\d{2}$/

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

/** Change date (with a reason), add a follow-up, or e-mail a reminder — one dialog per action. */
export function DeliveryActionDialog({ order, action, onClose }: { order: DeliveryOrder; action: DeliveryAction; onClose: () => void }) {
  const id = useId()
  const t = useT()
  const can = useCan()
  const changeDate = useChangeExpectedDateMutation()
  const followUp = useAddFollowUpMutation()
  const remind = useRemindSupplierMutation()
  const supplier = useSupplierQuery(action === 'remind' && can('suppliers.view') ? order.supplier?.id : undefined)
  const [date, setDate] = useState(action === 'date' ? (order.expected_date ?? '') : '')
  const [text, setText] = useState('')
  const [to, setTo] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const address = to ?? supplier.data?.email ?? ''
  const pending = changeDate.isPending || followUp.isPending || remind.isPending

  const done = (message: string) => {
    toast.success(message)
    onClose()
  }
  const failed = (err: Error) => setErrors(err instanceof ApiError && err.status === 429 ? { form: t('purchasing.delivery.remindedToday') } : fieldErrorMap(err))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const note = text.trim()
    if (action === 'date') {
      const local = { ...(!DATE.test(date) ? { expected_date: t('purchasing.delivery.chooseDate') } : {}), ...(note === '' ? { reason: t('purchasing.validation.giveReason') } : {}) }
      setErrors(local)
      if (Object.keys(local).length > 0) return
      changeDate.mutate({ id: order.id, expected_date: date, reason: note }, { onSuccess: () => done(t('purchasing.delivery.dateChanged', { number: order.number, date })), onError: failed })
    } else if (action === 'follow-up') {
      setErrors(note === '' ? { note: t('purchasing.delivery.writeAgreed') } : {})
      if (note === '') return
      followUp.mutate({ id: order.id, note, next_follow_up_on: date || undefined }, { onSuccess: () => done(t('purchasing.delivery.followUpAdded', { number: order.number })), onError: failed })
    } else {
      setErrors({})
      remind.mutate({ id: order.id, to: address.trim() || undefined, message: note || undefined }, {
        onSuccess: (r) => done(r?.emailed_to ? t('purchasing.delivery.remindedTo', { number: order.number, to: r.emailed_to }) : t('purchasing.delivery.reminded', { number: order.number })),
        onError: failed,
      })
    }
  }

  const title = t(action === 'date' ? 'purchasing.delivery.dateTitle' : action === 'follow-up' ? 'purchasing.delivery.followUpTitle' : 'purchasing.delivery.remindTitle', { number: order.number })
  const description =
    action === 'date'
      ? order.expected_date ? t('purchasing.delivery.dateDescription', { date: order.expected_date }) : t('purchasing.delivery.dateDescriptionNone')
      : action === 'follow-up'
        ? t('purchasing.delivery.followUpDescription', { supplier: order.supplier?.name ?? t('purchasing.theSupplier') })
        : order.expected_date
          ? t('purchasing.delivery.remindDescription', { supplier: order.supplier?.name ?? t('purchasing.theSupplierStart'), date: order.expected_date })
          : t('purchasing.delivery.remindDescriptionNoDate', { supplier: order.supplier?.name ?? t('purchasing.theSupplierStart') })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {action === 'date' && (
            <Field id={`${id}-date`} label={t('purchasing.delivery.newDate')} error={errors.expected_date}>
              <Input id={`${id}-date`} type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.expected_date || undefined} />
            </Field>
          )}
          {action === 'remind' && (
            <Field id={`${id}-to`} label={t('purchasing.email.to')} error={errors.to}>
              <Input id={`${id}-to`} type="email" value={address} placeholder={supplier.isFetching ? t('common.loadingEllipsis') : 'supplier@example.com'} onChange={(e) => setTo(e.target.value)} aria-invalid={!!errors.to || undefined} />
            </Field>
          )}
          <Field
            id={`${id}-text`}
            label={t(action === 'date' ? 'purchasing.delivery.reason' : action === 'follow-up' ? 'purchasing.delivery.note' : 'purchasing.email.message')}
            error={action === 'date' ? errors.reason : action === 'follow-up' ? errors.note : errors.message}
          >
            <Textarea id={`${id}-text`} rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          {action === 'follow-up' && (
            <Field id={`${id}-next`} label={t('purchasing.delivery.nextFollowUp')} error={errors.next_follow_up_on}>
              <Input id={`${id}-next`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          )}
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t(action === 'date' ? 'purchasing.order.changeDate' : action === 'follow-up' ? 'purchasing.order.addFollowUp' : 'purchasing.delivery.sendReminder')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
