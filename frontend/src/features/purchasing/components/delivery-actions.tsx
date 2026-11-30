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
import { fieldErrorMap } from '@/lib/forms'

/** SC5: the order a delivery action works on (a PO, or an Expected deliveries row). */
export type DeliveryOrder = { id: string; number: string; supplier: SupplierRef | null; expected_date: string | null }
export type DeliveryAction = 'date' | 'follow-up' | 'remind'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const REMINDED_TODAY = 'A reminder was already e-mailed for this order today. Try again tomorrow.'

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
  const failed = (err: Error) => setErrors(err instanceof ApiError && err.status === 429 ? { form: REMINDED_TODAY } : fieldErrorMap(err))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const note = text.trim()
    if (action === 'date') {
      const local = { ...(!DATE.test(date) ? { expected_date: 'Choose the new date.' } : {}), ...(note === '' ? { reason: 'Give a reason.' } : {}) }
      setErrors(local)
      if (Object.keys(local).length > 0) return
      changeDate.mutate({ id: order.id, expected_date: date, reason: note }, { onSuccess: () => done(`${order.number} now expected on ${date}.`), onError: failed })
    } else if (action === 'follow-up') {
      setErrors(note === '' ? { note: 'Write what was agreed.' } : {})
      if (note === '') return
      followUp.mutate({ id: order.id, note, next_follow_up_on: date || undefined }, { onSuccess: () => done(`Follow-up added to ${order.number}.`), onError: failed })
    } else {
      setErrors({})
      remind.mutate({ id: order.id, to: address.trim() || undefined, message: note || undefined }, {
        onSuccess: (r) => done(`Reminder for ${order.number} e-mailed${r?.emailed_to ? ` to ${r.emailed_to}` : ''}.`),
        onError: failed,
      })
    }
  }

  const title = action === 'date' ? `Change expected date of ${order.number}` : action === 'follow-up' ? `Follow up ${order.number}` : `E-mail a reminder for ${order.number}`
  const description =
    action === 'date'
      ? `Currently expected ${order.expected_date ?? 'on no date'}. The first promised date is kept for supplier performance.`
      : action === 'follow-up'
        ? `What ${order.supplier?.name ?? 'the supplier'} said, and when to check again.`
        : `${order.supplier?.name ?? 'The supplier'} gets the purchase order PDF with a reminder that it was due${order.expected_date ? ` on ${order.expected_date}` : ''}. One reminder per order per day.`

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {action === 'date' && (
            <Field id={`${id}-date`} label="New expected date" error={errors.expected_date}>
              <Input id={`${id}-date`} type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.expected_date || undefined} />
            </Field>
          )}
          {action === 'remind' && (
            <Field id={`${id}-to`} label="To" error={errors.to}>
              <Input id={`${id}-to`} type="email" value={address} placeholder={supplier.isFetching ? 'Loading…' : 'supplier@example.com'} onChange={(e) => setTo(e.target.value)} aria-invalid={!!errors.to || undefined} />
            </Field>
          )}
          <Field
            id={`${id}-text`}
            label={action === 'date' ? 'Reason' : action === 'follow-up' ? 'Note' : 'Message (optional)'}
            error={action === 'date' ? errors.reason : action === 'follow-up' ? errors.note : errors.message}
          >
            <Textarea id={`${id}-text`} rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          {action === 'follow-up' && (
            <Field id={`${id}-next`} label="Next follow-up (optional)" error={errors.next_follow_up_on}>
              <Input id={`${id}-next`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          )}
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {action === 'date' ? 'Change date' : action === 'follow-up' ? 'Add follow-up' : 'Send reminder'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
