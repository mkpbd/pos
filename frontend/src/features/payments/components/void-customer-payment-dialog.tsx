import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useVoidCustomerPaymentMutation, type CustomerPayment } from '@/features/customers/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'

/** CT2: takes back a payment recorded by mistake, with a reason. Mount it per payment. */
export function VoidCustomerPaymentDialog({ payment, onClose }: { payment: CustomerPayment; onClose: () => void }) {
  const { t, money } = useI18n()
  const voidPayment = useVoidCustomerPaymentMutation()
  const [reason, setReason] = useState('')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!reason.trim() || voidPayment.isPending) return
    voidPayment.mutate({ id: payment.id, reason: reason.trim() }, {
      onSuccess: (p) => {
        toast.success(t('payments.void.voided', { number: p.number }))
        onClose()
      },
    })
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !voidPayment.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('payments.void.title', { number: payment.number })}</DialogTitle>
          <DialogDescription>
            {t('payments.void.description', { name: payment.customer?.name ?? '', amount: money(payment.amount, payment.currency) })}
            {payment.method === 'cash' && ` ${t('payments.void.drawer')}`}
          </DialogDescription>
        </DialogHeader>
        <form id="void-customer-payment-form" className="grid gap-1.5" onSubmit={submit}>
          <Label htmlFor="void-customer-payment-reason">{t('payments.void.reason')}</Label>
          <Input id="void-customer-payment-reason" autoFocus maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('payments.void.reasonPlaceholder')} />
          {voidPayment.error && <p role="alert" className="text-sm text-destructive">{errorMessage(voidPayment.error)}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={voidPayment.isPending}>{t('payments.void.keep')}</Button>
          <Button type="submit" form="void-customer-payment-form" variant="destructive" disabled={!reason.trim() || voidPayment.isPending}>
            {voidPayment.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('payments.void.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
