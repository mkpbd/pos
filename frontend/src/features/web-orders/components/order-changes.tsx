import { Fragment, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { BanIcon, Loader2Icon, MoreHorizontalIcon, PackageIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import {
  useBulkProcessMutation,
  useBulkReasonMutation,
  useDeleteOrderPermanentlyMutation,
  useOrderPurgeCheckQuery,
  webOrderKeys,
  type BulkReasonAction,
  type BulkResult,
} from '@/features/web-orders/api'
import { bulkChangeErrorLabel, bulkErrorLabel, rowChanges, type RowChange } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'

type OrderRef = { id: string; number: string }

/**
 * WO1: the reason asked before cancelling or sending orders back to pending: one order (a list row)
 * or the selected ones. Each order is changed on its own; `onDone` gets every order's outcome.
 */
export function ReasonDialog({ action, orders, onClose, onDone }: { action: BulkReasonAction; orders: OrderRef[]; onClose: () => void; onDone: (results: BulkResult[]) => void }) {
  const t = useT()
  const mutation = useBulkReasonMutation()
  const idempotency = useIdempotencyKey()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | undefined>()
  const cancel = action === 'cancel'
  const count = orders.length
  const single = count === 1 ? orders[0]!.number : null

  const title = cancel
    ? single ? t('webOrders.do.cancel.title', { number: single }) : t('webOrders.bulk.cancelTitle', { count })
    : single ? t('webOrders.do.backToPending.title', { number: single }) : t('webOrders.bulk.pendingTitle', { count })
  const description = cancel
    ? single ? t('webOrders.do.cancel.description', { stock: t('webOrders.do.cancel.stock') }) : t('webOrders.bulk.cancelText')
    : t('webOrders.do.backToPending.description')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!reason.trim() || mutation.isPending) return
    const orderIds = orders.map((o) => o.id)
    const body = { action, orderIds, reason: reason.trim() }
    setError(undefined)
    mutation.mutate(
      { ...body, idempotencyKey: idempotency.keyFor(body) },
      {
        onSuccess: (results) => {
          idempotency.settle()
          onDone(results)
        },
        onError: (err) => {
          idempotency.settle(err)
          if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') {
            setError(fieldErrorMap(err).reason ?? errorMessage(err))
            return
          }
          toast.error(errorMessage(err))
          if (isRetryable(err)) toast.message(t('webOrders.retrySafely'))
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose() }}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form id="order-reason-form" noValidate onSubmit={submit}>
          <FormField label={t('webOrders.form.reason')} error={error} hint={cancel ? t('webOrders.do.cancel.reasonHint') : t('webOrders.do.backToPending.reasonHint')} required>
            <Textarea
              autoFocus
              rows={3}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={cancel ? t('webOrders.do.cancel.placeholder') : t('webOrders.do.backToPending.placeholder')}
            />
          </FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>{cancel ? t('webOrders.do.cancel.keep') : t('common.back')}</Button>
          <Button type="submit" form="order-reason-form" variant={cancel ? 'destructive' : 'default'} disabled={mutation.isPending || !reason.trim()}>
            {mutation.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {cancel ? (single ? t('webOrders.action.cancel') : t('webOrders.bulk.cancelButton', { count })) : single ? t('webOrders.action.back_to_pending') : t('webOrders.bulk.pendingButton', { count })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** WO1: each order's outcome of a bulk cancel / back to pending. */
export function ChangeResultDialog({ action, results, onClose }: { action: BulkReasonAction; results: BulkResult[]; onClose: () => void }) {
  const t = useT()
  const cancel = action === 'cancel'
  const done = results.filter((r) => r.ok).length
  const refused = results.length - done
  const summary = cancel
    ? refused === 0 ? t('webOrders.bulk.cancelled', { count: done }) : t('webOrders.bulk.cancelledSome', { count: done, refused })
    : refused === 0 ? t('webOrders.bulk.pendingDone', { count: done }) : t('webOrders.bulk.pendingDoneSome', { count: done, refused })
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{cancel ? t('webOrders.bulk.cancelResultTitle') : t('webOrders.bulk.pendingResultTitle')}</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto text-sm" aria-label={t('webOrders.bulk.results')}>
          {results.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
              {r.number ? <Link to={`/web-orders/${r.id}`} className="font-mono underline-offset-4 hover:underline">{r.number}</Link> : <span className="text-muted-foreground">{t('webOrders.bulk.unknownOrder')}</span>}
              {r.ok ? (
                <Badge variant={cancel ? 'destructive' : 'warning'}>{cancel ? t('webOrders.status.cancelled') : t('webOrders.status.pending_confirmation')}</Badge>
              ) : (
                <span className="text-destructive">{t('webOrders.bulk.notChanged', { reason: bulkChangeErrorLabel(r.error_code, r.message) })}</span>
              )}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button onClick={onClose}>{t('common.done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * WO1: "Delete permanently" asks the server first. A clean cancelled order (no money, parcel, return,
 * coupon, points or review) is deleted after one confirmation; any other is explained instead.
 * Keep it mounted (`order={null}` = closed): the confirm closes the dialog before the answer comes.
 */
export function DeleteOrderDialog({ order, onClose, onDeleted }: { order: OrderRef | null; onClose: () => void; onDeleted: () => void }) {
  const t = useT()
  const check = useOrderPurgeCheckQuery(order?.id ?? null)
  const purge = useDeleteOrderPermanentlyMutation()
  const queryClient = useQueryClient()
  if (!order) return null

  // A failed check falls back to the plain question: the delete answers for itself.
  const reason = check.data && !check.data.deletable ? (check.data.reason ?? 'other') : null

  const del = () =>
    purge.mutate(order.id, {
      onSuccess: () => {
        toast.success(t('webOrders.purge.done', { number: order.number }))
        onDeleted()
        queryClient.removeQueries({ queryKey: webOrderKeys.detail(order.id) })
      },
      onError: (e) => {
        onClose()
        toast.error(errorMessage(e))
      },
    })

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !purge.isPending && onClose()}
      title={reason ? t('webOrders.purge.blockedTitle', { number: order.number }) : t('webOrders.purge.title', { number: order.number })}
      description={check.isPending ? t('webOrders.purge.checking') : reason ? t(`webOrders.purge.blocked.${reason}`) : t('webOrders.purge.description')}
      confirmLabel={reason ? t('common.close') : t('webOrders.purge.confirm')}
      destructive={!reason}
      pending={check.isPending || purge.isPending}
      onConfirm={reason ? onClose : del}
    />
  )
}

const CHANGE_ICONS: Record<RowChange, typeof PackageIcon> = { process: PackageIcon, back_to_pending: Undo2Icon, cancel: BanIcon, delete: Trash2Icon }

/**
 * WO1: a list row's ⋯ menu: Start processing, Back to pending, Cancel (unpaid) and Delete permanently
 * (cancelled). Renders nothing when the row offers none of them.
 */
export function OrderRowMenu({ row }: { row: OrderRef & Parameters<typeof rowChanges>[0] }) {
  const t = useT()
  const changes = rowChanges(row)
  const process = useBulkProcessMutation()
  const idempotency = useIdempotencyKey()
  const [asking, setAsking] = useState<BulkReasonAction | null>(null)
  const [deleting, setDeleting] = useState(false)
  if (changes.length === 0) return null

  const startProcessing = () => {
    if (process.isPending) return
    const orderIds = [row.id]
    process.mutate(
      { orderIds, idempotencyKey: idempotency.keyFor({ process: orderIds }) },
      {
        onSuccess: (results) => {
          idempotency.settle()
          const r = results[0]
          if (r?.ok) toast.success(t('webOrders.do.process.success', { number: row.number }))
          else toast.error(t('webOrders.bulk.notChanged', { reason: bulkErrorLabel(r?.error_code, r?.message) }))
        },
        onError: (e) => {
          idempotency.settle(e)
          toast.error(errorMessage(e))
        },
      },
    )
  }

  const answered = (action: BulkReasonAction) => (results: BulkResult[]) => {
    setAsking(null)
    const r = results[0]
    if (r?.ok) toast.success(action === 'cancel' ? t('webOrders.do.cancel.success', { number: row.number }) : t('webOrders.do.backToPending.success', { number: row.number }))
    else toast.error(t('webOrders.bulk.notChanged', { reason: bulkChangeErrorLabel(r?.error_code, r?.message) }))
  }

  const label = (c: RowChange) => (c === 'delete' ? t('webOrders.purge.button') : t(`webOrders.action.${c}`))
  const run = (c: RowChange) => {
    if (c === 'process') startProcessing()
    else if (c === 'delete') setDeleting(true)
    else setAsking(c === 'cancel' ? 'cancel' : 'back-to-pending')
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('webOrders.rowMenu', { number: row.number })} title={t('webOrders.rowMenu', { number: row.number })} disabled={process.isPending}>
            {process.isPending ? <Loader2Icon className="animate-spin" /> : <MoreHorizontalIcon />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max">
          {changes.map((c, i) => {
            const Icon = CHANGE_ICONS[c]
            const risky = c === 'cancel' || c === 'delete'
            return (
              <Fragment key={c}>
                {risky && i > 0 && !(c === 'delete' && changes[i - 1] === 'cancel') && <DropdownMenuSeparator />}
                <DropdownMenuItem variant={risky ? 'destructive' : 'default'} onSelect={() => run(c)}><Icon /> {label(c)}</DropdownMenuItem>
              </Fragment>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      {asking && <ReasonDialog action={asking} orders={[row]} onClose={() => setAsking(null)} onDone={answered(asking)} />}
      <DeleteOrderDialog order={deleting ? row : null} onClose={() => setDeleting(false)} onDeleted={() => setDeleting(false)} />
    </>
  )
}
