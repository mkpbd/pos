import { useState, type FormEvent } from 'react'
import { CheckIcon, CopyIcon, Loader2Icon, SmartphoneIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { copyText } from '@/features/marketing/clipboard'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import type { WebOrder } from '@/features/web-orders/api'
import { formatDateTime, paymentMethodLabel } from '@/features/web-orders/orders'
import { useConfirmPaymentClaimMutation, useRejectPaymentClaimMutation, type PaymentClaim } from '@/features/web-orders/payment-claims-api'
import { accountTypeName, claimBadge, claimErrorMessage, isStaleClaimError, purposeLabel, REJECT_REASON_MAX } from '@/features/web-orders/payment-claims'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { rich } from '@/lib/i18n/rich'
import { isZeroDecimal } from '@/lib/money'

type Review = { kind: 'confirm' | 'reject'; claim: PaymentClaim }

function ReviewDialog({ order, review, onClose }: { order: WebOrder; review: Review; onClose: () => void }) {
  const { t, money } = useI18n()
  const confirm = useConfirmPaymentClaimMutation()
  const reject = useRejectPaymentClaimMutation()
  const idempotency = useIdempotencyKey()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { claim, kind } = review
  const pending = confirm.isPending || reject.isPending
  const amount = money(claim.amount, order.currency)
  const method = paymentMethodLabel(claim.method)
  const trxid = claim.transaction_id

  const onError = (e: Error) => {
    idempotency.settle(e)
    if (e instanceof ApiError && e.code === 'VALIDATION_FAILED') {
      setError(e.fieldErrors.reason?.[0] ?? errorMessage(e))
      return
    }
    toast.error(claimErrorMessage(e))
    if (isStaleClaimError(e)) onClose()
    else if (isRetryable(e)) toast.message(t('webOrders.retrySafely'))
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (pending) return
    setError(null)
    if (kind === 'confirm') {
      const payload = { orderId: order.id, claimId: claim.id, action: 'confirm' }
      confirm.mutate(
        { orderId: order.id, claimId: claim.id, idempotencyKey: idempotency.keyFor(payload) },
        {
          onSuccess: () => {
            idempotency.settle()
            toast.success(t('webOrders.claims.confirmed', { amount, number: order.number }))
            onClose()
          },
          onError,
        },
      )
      return
    }
    const text = reason.trim()
    if (!text) {
      setError(t('webOrders.claims.reasonRequired'))
      return
    }
    const payload = { orderId: order.id, claimId: claim.id, action: 'reject', reason: text }
    reject.mutate(
      { orderId: order.id, claimId: claim.id, reason: text, idempotencyKey: idempotency.keyFor(payload) },
      {
        onSuccess: () => {
          idempotency.settle()
          toast.success(t('webOrders.claims.rejected', { trxid }))
          onClose()
        },
        onError,
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === 'confirm' ? t('webOrders.claims.confirmTitle', { amount, method }) : t('webOrders.claims.rejectTitle', { trxid })}</DialogTitle>
          <DialogDescription>
            {kind === 'confirm'
              ? t('webOrders.claims.confirmDescription', { amount, phone: claim.sender_phone, trxid, app: method.replace(/\s*\([^)]*\)$/, '') })
              : t('webOrders.claims.rejectDescription')}
          </DialogDescription>
        </DialogHeader>
        <form id="payment-claim-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          {kind === 'reject' ? (
            <FormField label={t('webOrders.form.reason')} error={error ?? undefined} hint={t('webOrders.claims.reasonHint', { max: REJECT_REASON_MAX })}>
              <Textarea autoFocus rows={3} maxLength={REJECT_REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('webOrders.claims.reasonPlaceholder')} />
            </FormField>
          ) : (
            error && <p role="alert" className="text-sm text-destructive">{error}</p>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>{t('common.back')}</Button>
          <Button type="submit" form="payment-claim-form" variant={kind === 'reject' ? 'destructive' : 'default'} disabled={pending}>
            {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {kind === 'confirm' ? t('webOrders.action.confirm_payment') : t('webOrders.claims.reject')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ClaimItem({ order, claim, timeZone, canReview, onReview }: { order: WebOrder; claim: PaymentClaim; timeZone: string | undefined; canReview: boolean; onReview: (r: Review) => void }) {
  const { t, money } = useI18n()
  const badge = claimBadge(claim.status)
  const trxid = claim.transaction_id
  return (
    <li className="flex flex-col gap-2 border-t pt-3 first:border-t-0 first:pt-0" data-testid={`payment-claim-${claim.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{paymentMethodLabel(claim.method)}</span>
          <Badge variant={badge.variant}>{badge.label}</Badge>
          <span className="text-xs text-muted-foreground">{purposeLabel(claim.purpose)}</span>
        </span>
        <span className="font-mono font-medium">{money(claim.amount, order.currency)}</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">{t('webOrders.claims.trxid')}</dt>
        <dd className="flex flex-wrap items-center gap-1">
          <span className="font-mono font-semibold tracking-wide" data-testid="claim-trxid">{claim.transaction_id}</span>
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={t('webOrders.claims.copy', { trxid })} onClick={() => void copyText(claim.transaction_id, t('webOrders.claims.copied'))}>
            <CopyIcon />
          </Button>
        </dd>
        <dt className="text-muted-foreground">{t('webOrders.claims.sentFrom')}</dt>
        <dd className="font-mono">{claim.sender_phone}</dd>
        <dt className="text-muted-foreground">{t('webOrders.claims.sent')}</dt>
        <dd>{formatDateTime(claim.submitted_at, timeZone)}</dd>
        {claim.reviewed_at && (
          <>
            <dt className="text-muted-foreground">{claim.status === 'rejected' ? t('webOrders.claims.status.rejected') : t('webOrders.claims.checked')}</dt>
            <dd>{formatDateTime(claim.reviewed_at, timeZone)}{claim.reviewed_by?.name && ` · ${claim.reviewed_by.name}`}</dd>
          </>
        )}
        {claim.reject_reason && (
          <>
            <dt className="text-muted-foreground">{t('webOrders.form.reason')}</dt>
            <dd data-testid="claim-reject-reason">{claim.reject_reason}</dd>
          </>
        )}
      </dl>
      {claim.status === 'submitted' && canReview && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('webOrders.claims.check', { trxid })}>
          <Button size="sm" onClick={() => onReview({ kind: 'confirm', claim })}><CheckIcon data-icon="inline-start" /> {t('webOrders.action.confirm_payment')}</Button>
          <Button size="sm" variant="outline" onClick={() => onReview({ kind: 'reject', claim })}><XIcon data-icon="inline-start" /> {t('webOrders.claims.reject')}</Button>
        </div>
      )}
    </li>
  )
}

/**
 * BD1c: the Send Money payment of an order — what the customer still has to send (the order total, or
 * the advance delivery charge on cash on delivery), and every transaction ID they sent, newest first.
 * Staff with web_orders.manage confirm the money arrived or reject the transaction ID with a reason.
 */
export function PaymentClaimsCard({ order, timeZone, canManage }: { order: WebOrder; timeZone: string | undefined; canManage: boolean }) {
  const { t, money } = useI18n()
  const [review, setReview] = useState<Review | null>(null)
  const due = order.payment_due ?? null
  const claims = order.payment_claims ?? []
  const methods = due?.methods ?? []
  const advance = !isZeroDecimal(order.advance_amount) ? order.advance_amount ?? null : null
  const canReview = canManage && order.allowed_actions.includes('confirm_payment_claim')

  return (
    <Card data-testid="payment-claims-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><SmartphoneIcon className="size-4" aria-hidden /> {t('webOrders.claims.title')}</CardTitle>
        <CardDescription>{t('webOrders.claims.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {due && (
          <div className="flex flex-col gap-1 rounded-md border border-warning/40 bg-warning/10 p-3" data-testid="payment-due">
            <p>
              <span className="text-muted-foreground">{due.purpose === 'advance' ? t('webOrders.claims.advanceDue') : t('webOrders.claims.amountDue')}</span>{' '}
              <span className="font-mono text-base font-semibold">{money(due.amount, due.currency || order.currency)}</span>
            </p>
            {due.expires_at && <p>{rich(t('webOrders.claims.autoCancel'), { date: <strong>{formatDateTime(due.expires_at, timeZone)}</strong> })}</p>}
            {methods.length > 0 && (
              <p className="text-muted-foreground">
                {rich(t('webOrders.claims.sendsTo'), {
                  methods: methods.map((m, i) => (
                    <span key={m.code}>
                      {i > 0 && ', '}
                      <span className="text-foreground">{m.display_name}</span>
                      {m.account_number && <span className="font-mono text-foreground"> {m.account_number}</span>}
                      {m.account_type && ` (${accountTypeName(m.account_type)})`}
                    </span>
                  )),
                })}
              </p>
            )}
          </div>
        )}
        {!due && advance && (
          <p data-testid="advance-note">
            {rich(order.payment_status === 'partially_paid' || order.payment_status === 'paid' ? t('webOrders.claims.advancePaid') : t('webOrders.claims.advanceAsked'), {
              amount: <span className="font-mono font-medium">{money(advance, order.currency)}</span>,
            })}
          </p>
        )}
        {claims.length === 0 ? (
          <p className="text-muted-foreground">{t('webOrders.claims.none')}</p>
        ) : (
          <ul className="flex flex-col gap-3" aria-label={t('webOrders.claims.list')}>
            {claims.map((c) => <ClaimItem key={c.id} order={order} claim={c} timeZone={timeZone} canReview={canReview} onReview={setReview} />)}
          </ul>
        )}
      </CardContent>
      {review && <ReviewDialog key={`${review.kind}-${review.claim.id}`} order={order} review={review} onClose={() => setReview(null)} />}
    </Card>
  )
}
