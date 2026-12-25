import { useState, type FormEvent } from 'react'
import { Loader2Icon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import type { Review } from '@/features/reviews/api'
import { useT } from '@/i18n/use-i18n'

type Props = {
  review: Review
  pending: boolean
  error?: string
  onReject: (reason: string | null) => void
  onClose: () => void
}

/** Rejecting hides the review from the store; the optional reason is shown to its author. */
export function RejectReviewDialog({ review, pending, error, onReject, onClose }: Props) {
  const t = useT()
  const [reason, setReason] = useState(review.rejection_reason ?? '')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (pending) return
    onReject(reason.trim() || null)
  }

  return (
    <Dialog window="window.reviews.reject" open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('reviews.rejectDialog.title')}</DialogTitle>
          <DialogDescription>{t('reviews.rejectDialog.text', { customer: review.customer.name, product: review.product.name })}</DialogDescription>
        </DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="reject-review-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <FormField name="reason" label={t('reviews.rejectDialog.reason')} error={error} hint={t('reviews.rejectDialog.reasonHint')}>
            <Textarea autoFocus rows={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('reviews.rejectDialog.placeholder')} />
          </FormField>
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onClose} disabled={pending}>{words(t('reviews.rejectDialog.back'))}</Button>}</PageItem>
          <PageItem id="submit">
            <Button type="submit" form="reject-review-form" variant="destructive" disabled={pending}>
              {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('reviews.rejectDialog.confirm')}
            </Button>
          </PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
