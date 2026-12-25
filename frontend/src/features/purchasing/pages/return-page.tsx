import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeftIcon, Loader2Icon, MailIcon, SendIcon } from 'lucide-react'
import { toast } from 'sonner'
import { PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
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
import { useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { fieldErrorMap } from '@/lib/forms'

/** SC4b: send the debit note PDF to the supplier; the address is prefilled from the supplier record. */
function EmailDebitNoteDialog({ purchaseReturn, onClose }: { purchaseReturn: PurchaseReturn; onClose: () => void }) {
  const can = useCan()
  const t = useT()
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
        toast.success(t('purchasing.email.debitSent', { number: purchaseReturn.number, to: r.emailed_to }))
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
            <DialogTitle>{t('purchasing.email.debitTitle', { number: purchaseReturn.number })}</DialogTitle>
            <DialogDescription>{t('purchasing.email.debitDescription', { supplier: purchaseReturn.supplier?.name ?? t('purchasing.theSupplierStart') })}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dn-email-to">{t('purchasing.email.to')}</Label>
            <Input id="dn-email-to" type="email" value={address} placeholder={supplier.isFetching ? t('common.loadingEllipsis') : 'supplier@example.com'} onChange={(e) => setTo(e.target.value)} aria-invalid={!!errors.to || undefined} />
            {errors.to && <p className="text-sm text-destructive">{errors.to}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="dn-email-message">{t('purchasing.email.message')}</Label>
            <Textarea id="dn-email-message" rows={3} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} aria-invalid={!!errors.message || undefined} />
            {errors.message && <p className="text-sm text-destructive">{errors.message}</p>}
          </div>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={email.isPending}>
              {email.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />}
              {t('purchasing.email.send')}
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
  const t = useT()
  const [emailing, setEmailing] = useState(false)
  const { data, error, isPending, refetch } = usePurchaseReturnQuery(returnId)

  if (isPending) return <PagePart id="lines"><LoadingState rows={6} label={t('purchasing.return.loading')} /></PagePart>
  if (!data) return <PagePart id="lines"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  return (
    <PageLayout className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('purchasing.return.back')}><Link to="/purchasing/returns"><ArrowLeftIcon /></Link></Button></PageItem>
            <h1 className="font-heading text-2xl font-semibold tracking-tight">{data.number}</h1>
          </div>
          <PageItems className="flex flex-wrap gap-2">
            <PageItem id="print">{(words) => <PdfButton path={debitNotePdfPath(data.id)} filename={`${data.number}.pdf`} label={words(t('purchasing.return.printDebitNote'))} />}</PageItem>
            {can('purchases.return') && <PageItem id="email">{(words) => <Button variant="outline" onClick={() => setEmailing(true)}><MailIcon data-icon="inline-start" /> {words(t('purchasing.emailSupplier'))}</Button>}</PageItem>}
          </PageItems>
        </div>
      </PagePart>
      {data.emailed_at && (
        <PagePart id="emailed">
          <p role="note" className="text-sm text-muted-foreground">
            {rich(t('purchasing.emailedTo'), { to: <span className="text-foreground">{data.emailed_to}</span>, date: formatDateTime(data.emailed_at, me.organization?.timezone) })}
          </p>
        </PagePart>
      )}
      <PagePart id="info">
        <Card>
          <PageFields as={CardContent} className="grid gap-2 pt-6 text-sm sm:grid-cols-4">
            <PageItem id="supplier">{(words) => <div><span className="text-muted-foreground">{words(t('purchasing.col.supplier'))}</span><div className="font-medium">{data.supplier?.name}</div></div>}</PageItem>
            <PageItem id="store">{(words) => <div><span className="text-muted-foreground">{words(t('purchasing.return.fromStore'))}</span><div className="font-medium">{data.store?.name}</div></div>}</PageItem>
            <PageItem id="date">{(words) => <div><span className="text-muted-foreground">{words(t('purchasing.col.date'))}</span><div className="font-medium">{formatDateTime(data.created_at, me.organization?.timezone)}</div></div>}</PageItem>
            <PageItem id="receipt">
              {(words) => (
                <div>
                  <span className="text-muted-foreground">{words(t('purchasing.col.receipt'))}</span>
                  <div className="font-medium">
                    {data.goods_receipt_id
                      ? <Link to={`/purchasing/receipts/${data.goods_receipt_id}`} className="underline-offset-4 hover:underline">{t('purchasing.viewReceipt')}</Link>
                      : t('purchasing.withoutReceipt')}
                  </div>
                </div>
              )}
            </PageItem>
            <PageItem id="reason">{(words) => <div className="sm:col-span-4"><span className="text-muted-foreground">{words(t('purchasing.col.reason'))}</span><div>{data.reason}</div></div>}</PageItem>
            {data.notes && <PageItem id="notes">{(words) => <div className="sm:col-span-4"><span className="text-muted-foreground">{words(t('purchasing.return.notes'))}</span><div>{data.notes}</div></div>}</PageItem>}
          </PageFields>
        </Card>
      </PagePart>
      <PagePart id="lines">
        <DocumentLinesTable
          lines={data.lines ?? []}
          currency={data.currency}
          subtotal={data.subtotal}
          taxTotal={data.tax_total}
          total={data.total}
          extra={(data.lines ?? []).some((l) => l.serials?.length) ? [{ id: 'serials', header: t('purchasing.receipt.serials'), cell: (l: PurchaseLine) => l.serials?.join(', ') || '—' }] : []}
        />
      </PagePart>
      {emailing && <EmailDebitNoteDialog purchaseReturn={data} onClose={() => setEmailing(false)} />}
    </PageLayout>
  )
}
