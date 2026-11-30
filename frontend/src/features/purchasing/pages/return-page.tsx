import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeftIcon, Loader2Icon, MailIcon, SendIcon } from 'lucide-react'
import { toast } from 'sonner'
import { PdfButton } from '@/components/common/pdf-button'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { DocumentLinesTable } from '@/features/purchasing/components/document-totals'
import { debitNotePdfPath, useEmailPurchaseReturnMutation, usePurchaseReturnQuery, type PurchaseLine, type PurchaseReturn } from '@/features/purchasing/api'
import { useSupplierQuery } from '@/features/suppliers/api'
import { formatDateTime } from '@/features/web-orders/orders'
import { fieldErrorMap } from '@/lib/forms'

/** SC4b: send the debit note PDF to the supplier; the address is prefilled from the supplier record. */
function EmailDebitNoteDialog({ purchaseReturn, onClose }: { purchaseReturn: PurchaseReturn; onClose: () => void }) {
  const can = useCan()
  const email = useEmailPurchaseReturnMutation()
  const supplier = useSupplierQuery(can('suppliers.view') ? purchaseReturn.supplier?.id : undefined)
  const [to, setTo] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const address = to ?? supplier.data?.email ?? ''

  const send = (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    email.mutate({ id: purchaseReturn.id, to: address.trim() || undefined, message: message.trim() || undefined }, {
      onSuccess: (r) => {
        toast.success(`Debit note ${purchaseReturn.number} e-mailed to ${r.emailed_to}.`)
        onClose()
      },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={send} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>E-mail debit note {purchaseReturn.number}</DialogTitle>
            <DialogDescription>{purchaseReturn.supplier?.name ?? 'The supplier'} gets the debit note as a PDF attachment.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dn-email-to">To</Label>
            <Input id="dn-email-to" type="email" value={address} placeholder={supplier.isFetching ? 'Loading…' : 'supplier@example.com'} onChange={(e) => setTo(e.target.value)} aria-invalid={!!errors.to || undefined} />
            {errors.to && <p className="text-sm text-destructive">{errors.to}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dn-email-message">Message (optional)</Label>
            <Textarea id="dn-email-message" rows={3} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} aria-invalid={!!errors.message || undefined} />
            {errors.message && <p className="text-sm text-destructive">{errors.message}</p>}
          </div>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={email.isPending}>
              {email.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />}
              Send e-mail
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A purchase return: its lines, the debit note (print / e-mail to the supplier). */
export function PurchaseReturnPage() {
  const { returnId } = useParams()
  const can = useCan()
  const me = useAuth()
  const [emailing, setEmailing] = useState(false)
  const { data, error, isPending, refetch } = usePurchaseReturnQuery(returnId)

  if (isPending) return <LoadingState rows={6} label="Loading return" />
  if (!data) return <ErrorState error={error} onRetry={() => refetch()} />

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label="Back to returns"><Link to="/purchasing/returns"><ArrowLeftIcon /></Link></Button>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{data.number}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <PdfButton path={debitNotePdfPath(data.id)} filename={`${data.number}.pdf`} label="Print debit note" />
          {can('purchases.return') && <Button variant="outline" onClick={() => setEmailing(true)}><MailIcon data-icon="inline-start" /> E-mail to supplier</Button>}
        </div>
      </div>
      {data.emailed_at && (
        <p role="note" className="text-sm text-muted-foreground">
          E-mailed to <span className="text-foreground">{data.emailed_to}</span> on {formatDateTime(data.emailed_at, me.organization?.timezone)}
        </p>
      )}
      <Card>
        <CardContent className="grid gap-2 pt-6 text-sm sm:grid-cols-4">
          <div><span className="text-muted-foreground">Supplier</span><div className="font-medium">{data.supplier?.name}</div></div>
          <div><span className="text-muted-foreground">From store</span><div className="font-medium">{data.store?.name}</div></div>
          <div><span className="text-muted-foreground">Date</span><div className="font-medium">{formatDateTime(data.created_at, me.organization?.timezone)}</div></div>
          <div>
            <span className="text-muted-foreground">Receipt</span>
            <div className="font-medium">
              {data.goods_receipt_id
                ? <Link to={`/purchasing/receipts/${data.goods_receipt_id}`} className="underline-offset-4 hover:underline">View receipt</Link>
                : 'Without receipt'}
            </div>
          </div>
          <div className="sm:col-span-4"><span className="text-muted-foreground">Reason</span><div>{data.reason}</div></div>
          {data.notes && <div className="sm:col-span-4"><span className="text-muted-foreground">Notes</span><div>{data.notes}</div></div>}
        </CardContent>
      </Card>
      <DocumentLinesTable
        lines={data.lines ?? []}
        currency={data.currency}
        subtotal={data.subtotal}
        taxTotal={data.tax_total}
        total={data.total}
        extra={(data.lines ?? []).some((l) => l.serials?.length) ? [{ header: 'Serials', cell: (l: PurchaseLine) => l.serials?.join(', ') || '—' }] : []}
      />
      {emailing && <EmailDebitNoteDialog purchaseReturn={data} onClose={() => setEmailing(false)} />}
    </div>
  )
}
