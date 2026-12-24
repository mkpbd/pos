import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, PackageCheckIcon, PackageIcon, PhoneCallIcon, Trash2Icon, TruckIcon, UserCheckIcon, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { useQuickStepMutation, type BulkResult, type QuickStep, type WebOrderRow } from '@/features/web-orders/api'
import { CourierField } from '@/features/web-orders/components/order-action-dialog'
import { bulkChangeErrorLabel, rowQuickSteps } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'

type OrderRef = { id: string; number: string }

export const QUICK_STEP_ICONS: Record<QuickStep, LucideIcon> = {
  confirm: PhoneCallIcon,
  process: PackageIcon,
  ship: TruckIcon,
  deliver: PackageCheckIcon,
  deliver_direct: UserCheckIcon,
  delete: Trash2Icon,
}

/** The Actions menu's label of each step, with the number of orders it takes. */
export const QUICK_STEP_LABELS = {
  confirm: 'webOrders.bulk.confirmButton',
  process: 'webOrders.bulkMenu.process',
  ship: 'webOrders.bulkMenu.ship',
  deliver: 'webOrders.bulkMenu.deliver',
  deliver_direct: 'webOrders.bulkMenu.deliver_direct',
  delete: 'webOrders.bulkMenu.delete',
} as const

const DONE_STATUS = {
  confirm: 'webOrders.status.confirmed',
  process: 'webOrders.status.processing',
  ship: 'webOrders.status.shipped',
  deliver: 'webOrders.status.delivered',
  deliver_direct: 'webOrders.status.delivered',
  delete: 'webOrders.quick.deleted',
} as const

/**
 * WO4: asks once before a one-click step runs on the selected orders or one list row: Shipped
 * (choose the courier), Delivered, Delivered without a courier, Delete for good, and a row's
 * Confirm / Start processing. Each order is changed on its own; `onDone` gets every order's outcome.
 */
export function QuickStepDialog({ step, orders, onClose, onDone }: { step: QuickStep; orders: OrderRef[]; onClose: () => void; onDone: (results: BulkResult[]) => void }) {
  const t = useT()
  const mutation = useQuickStepMutation()
  const idempotency = useIdempotencyKey()
  const [courierId, setCourierId] = useState('')
  const [error, setError] = useState<string | undefined>()
  const count = orders.length
  const ship = step === 'ship'
  const destructive = step === 'delete'

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (mutation.isPending || count === 0 || (ship && !courierId)) return
    const orderIds = orders.map((o) => o.id)
    const body = { step, orderIds, courierId: ship ? courierId : undefined }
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
          if (err instanceof ApiError && err.code === 'VALIDATION_FAILED' && ship) {
            setError(fieldErrorMap(err).courier_id ?? errorMessage(err))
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
          <DialogTitle>{t(`webOrders.quick.title.${step}`, { count })}</DialogTitle>
          <DialogDescription>{t(`webOrders.quick.text.${step}`)}</DialogDescription>
        </DialogHeader>
        <form id="quick-step-form" noValidate onSubmit={submit} className="flex flex-col gap-3">
          {count <= 5 && <p className="font-mono text-sm" data-testid="quick-step-orders">{orders.map((o) => o.number).join(', ')}</p>}
          {ship && <CourierField value={courierId} error={error} onChange={setCourierId} />}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>{t('common.back')}</Button>
          <Button type="submit" form="quick-step-form" variant={destructive ? 'destructive' : 'default'} disabled={mutation.isPending || (ship && !courierId)}>
            {mutation.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t(QUICK_STEP_LABELS[step], { count })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** WO4: each order's outcome of a one-click step. */
export function QuickStepResultDialog({ step, results, onClose }: { step: QuickStep; results: BulkResult[]; onClose: () => void }) {
  const t = useT()
  const done = results.filter((r) => r.ok).length
  const refused = results.length - done
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('webOrders.quick.resultTitle')}</DialogTitle>
          <DialogDescription>{refused === 0 ? t('webOrders.quick.done', { count: done }) : t('webOrders.quick.doneSome', { count: done, refused })}</DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto text-sm" aria-label={t('webOrders.bulk.results')}>
          {results.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
              {r.number && !(r.ok && step === 'delete') ? (
                <Link to={`/web-orders/${r.id}`} className="font-mono underline-offset-4 hover:underline">{r.number}</Link>
              ) : (
                <span className={r.number ? 'font-mono' : 'text-muted-foreground'}>{r.number ?? t('webOrders.bulk.unknownOrder')}</span>
              )}
              {r.ok ? (
                <Badge variant={step === 'delete' ? 'destructive' : step === 'deliver' || step === 'deliver_direct' ? 'success' : 'info'}>{t(DONE_STATUS[step])}</Badge>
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

/** WO4: one order's outcome as a toast (a list row's button): done, or why not. */
export function toastQuickResult(t: ReturnType<typeof useT>, step: QuickStep, result: BulkResult | undefined) {
  if (!result) return
  const number = result.number ?? ''
  if (result.ok) toast.success(t('webOrders.quick.doneOne', { number, status: t(DONE_STATUS[step]) }))
  else toast.error(t('webOrders.quick.refusedOne', { number, reason: bulkChangeErrorLabel(result.error_code, result.message) }))
}

const ROW_LABELS = {
  confirm: 'webOrders.quick.row.confirm',
  process: 'webOrders.quick.row.process',
  ship: 'webOrders.quick.row.ship',
  deliver: 'webOrders.quick.row.deliver',
  deliver_direct: 'webOrders.quick.row.deliver_direct',
  delete: 'webOrders.quick.row.delete',
} as const

/**
 * WO4: a list row's one-click buttons for its next main step(s) (rowQuickSteps). The name shows on
 * wide screens; narrower ones show the icon with the name as its tooltip and accessible name.
 */
export function RowQuickSteps({ row, onStep }: { row: Pick<WebOrderRow, 'id' | 'number' | 'status' | 'fulfilment'>; onStep: (step: QuickStep) => void }) {
  const t = useT()
  const steps = rowQuickSteps(row)
  if (steps.length === 0) return null
  return (
    <div className="flex items-center justify-end gap-1" data-testid={`row-steps-${row.id}`}>
      {steps.map((step) => {
        const Icon = QUICK_STEP_ICONS[step]
        const label = step === 'deliver' && row.fulfilment === 'pickup' ? t('webOrders.quick.row.collected') : t(ROW_LABELS[step])
        const name = t('webOrders.quick.rowAria', { step: label, number: row.number })
        return (
          <Button
            key={step}
            type="button"
            size="sm"
            variant="outline"
            className={step === 'delete' ? 'text-destructive hover:text-destructive' : undefined}
            aria-label={name}
            title={name}
            onClick={() => onStep(step)}
          >
            <Icon data-icon="inline-start" /> <span className="max-xl:sr-only">{label}</span>
          </Button>
        )
      })}
    </div>
  )
}
