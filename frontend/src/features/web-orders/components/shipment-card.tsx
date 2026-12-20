import { useState, type FormEvent } from 'react'
import { ExternalLinkIcon, Loader2Icon, PlusIcon, RefreshCwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { useShipmentEventMutation, useSyncCourierStatusMutation, type Shipment, type ShipmentEventInput, type WebOrder } from '@/features/web-orders/api'
import { actionErrorMessage, eventActor, formatDateTime, isStaleOrderError, nextShipmentEvents, safeHttpUrl, serverLabel, shipmentBadge } from '@/features/web-orders/orders'
import { useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { isZeroDecimal } from '@/lib/money'

type DialogProps = { order: WebOrder; shipment: Shipment; onClose: () => void }

/** Records a courier update. Render with a `key` so each opening starts empty. */
function ShipmentEventDialog({ order, shipment, onClose }: DialogProps) {
  const t = useT()
  const mutation = useShipmentEventMutation()
  const idempotency = useIdempotencyKey()
  const choices = nextShipmentEvents(shipment)
  const [status, setStatus] = useState<ShipmentEventInput['status'] | null>(null)
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!status || mutation.isPending) return
    const input: ShipmentEventInput = { status, note: note.trim() || null }
    setErrors({})
    mutation.mutate(
      { id: order.id, input, idempotencyKey: idempotency.keyFor({ id: order.id, ...input }) },
      {
        onSuccess: () => {
          idempotency.settle()
          toast.success(t(`webOrders.track.recorded.${status}`, { number: order.number }))
          onClose()
        },
        onError: (error) => {
          idempotency.settle(error)
          if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
            setErrors(fieldErrorMap(error))
            return
          }
          toast.error(actionErrorMessage(error))
          if (isStaleOrderError(error)) onClose()
          else if (isRetryable(error)) toast.message(t('webOrders.retrySafely'))
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('webOrders.track.title', { number: order.number })}</DialogTitle>
          <DialogDescription>{t('webOrders.track.description')}</DialogDescription>
        </DialogHeader>
        <form id="shipment-event-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t('webOrders.track.update')}</legend>
            {choices.map((c) => (
              <div key={c} className="flex items-start gap-2 rounded-md border p-2">
                <input
                  type="radio"
                  id={`event-${c}`}
                  name="shipment-event"
                  value={c}
                  checked={status === c}
                  onChange={() => setStatus(c)}
                  className="mt-1 accent-primary"
                  aria-describedby={`event-${c}-hint`}
                />
                <Label htmlFor={`event-${c}`} className="flex flex-col items-start gap-0.5 font-normal">
                  <span className="font-medium">{t(`webOrders.shipment.${c}`)}</span>
                  <span id={`event-${c}-hint`} className="text-xs text-muted-foreground">{t(`webOrders.track.hint.${c}`)}</span>
                </Label>
              </div>
            ))}
            {errors.status && <p className="text-sm text-destructive">{errors.status}</p>}
          </fieldset>
          <FormField label={t('webOrders.form.noteOptional')} error={errors.note} hint={t('webOrders.track.noteHint')}>
            <Textarea rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('webOrders.track.notePlaceholder')} />
          </FormField>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>{t('common.back')}</Button>
          <Button type="submit" form="shipment-event-form" disabled={mutation.isPending || !status}>
            {mutation.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('webOrders.track.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type Props = { order: WebOrder; shipment: Shipment; timeZone: string | undefined; canManage: boolean }

/** The parcel: courier, tracking link, COD to collect and the courier's updates, newest last. */
export function ShipmentCard({ order, shipment, timeZone, canManage }: Props) {
  const { t, money } = useI18n()
  const [adding, setAdding] = useState(false)
  const badge = shipmentBadge(shipment.status)
  const link = safeHttpUrl(shipment.tracking_url)
  // The server says when updates are allowed (`add_shipment_event`); the shipment status decides which.
  const canAdd = canManage && (order.allowed_actions as string[]).includes('add_shipment_event') && nextShipmentEvents(shipment).length > 0
  // SHIP1: a parcel booked through the courier's API can be checked with the courier now.
  const canSync = canManage && order.allowed_actions.includes('sync_courier_status')
  const sync = useSyncCourierStatusMutation()
  const syncIdempotency = useIdempotencyKey()
  const checkStatus = () => {
    if (sync.isPending) return
    sync.mutate(
      { id: order.id, idempotencyKey: syncIdempotency.keyFor({ id: order.id, sync: shipment.courier_synced_at ?? '' }) },
      {
        onSuccess: (o) => {
          syncIdempotency.settle()
          toast.success(t('webOrders.track.synced', { status: o.shipment?.courier_status_label ?? o.shipment?.status_label ?? '' }))
        },
        onError: (e) => {
          syncIdempotency.settle(e)
          toast.error(actionErrorMessage(e))
        },
      },
    )
  }

  return (
    <Card data-testid="shipment-card">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          {t('webOrders.track.shipment')} <Badge variant={badge.variant}>{serverLabel(shipment.status_label, badge.label)}</Badge>
        </CardTitle>
        <div className="flex flex-wrap gap-2">
          {canSync && (
            <Button variant="outline" size="sm" onClick={checkStatus} disabled={sync.isPending}>
              {sync.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <RefreshCwIcon data-icon="inline-start" />} {t('webOrders.track.checkStatus')}
            </Button>
          )}
          {canAdd && (
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              <PlusIcon data-icon="inline-start" /> {t('webOrders.track.add')}
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="grid gap-6 text-sm md:grid-cols-2">
        <dl className="flex flex-col gap-2">
          <div>
            <dt className="text-muted-foreground">{t('webOrders.detail.courier')}</dt>
            <dd className="font-medium">{shipment.courier_name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('webOrders.track.trackingNumber')}</dt>
            <dd className="font-mono">
              {shipment.tracking_number ?? '—'}
              {link && (
                <a href={link} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-1 font-sans text-primary underline-offset-4 hover:underline">
                  {t('webOrders.track.trackParcel')} <ExternalLinkIcon className="size-3.5" aria-hidden /><span className="sr-only">{t('webOrders.track.newTab')}</span>
                </a>
              )}
            </dd>
          </div>
          {shipment.consignment_id && (
            <div>
              <dt className="text-muted-foreground">{t('webOrders.track.consignment')}</dt>
              <dd className="font-mono">{shipment.consignment_id}</dd>
            </div>
          )}
          {shipment.courier_status && (
            <div>
              <dt className="text-muted-foreground">{t('webOrders.track.courierStatus', { courier: shipment.courier_name })}</dt>
              <dd data-testid="courier-status">
                {shipment.courier_status_label ?? shipment.courier_status}
                {shipment.courier_synced_at && <span className="ml-1 text-xs text-muted-foreground">· {t('webOrders.track.checkedAt', { time: formatDateTime(shipment.courier_synced_at, timeZone) })}</span>}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-muted-foreground">{t('webOrders.track.cashToCollect')}</dt>
            <dd className="font-mono" data-testid="shipment-cod">{isZeroDecimal(shipment.cod_amount) ? t('webOrders.track.prepaid') : money(shipment.cod_amount, order.currency)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('webOrders.track.handedOver')}</dt>
            <dd>{formatDateTime(shipment.shipped_at, timeZone)}</dd>
          </div>
        </dl>
        <ol className="flex flex-col gap-3 border-l pl-4" aria-label={t('webOrders.track.updates')}>
          {shipment.events.map((ev, i) => {
            const by = eventActor(ev)
            return (
              <li key={ev.id ?? i} className="relative">
                <span className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-primary" aria-hidden />
                <div className="font-medium">{serverLabel(ev.status_label, shipmentBadge(ev.status).label)}</div>
                <div className="text-xs text-muted-foreground">{formatDateTime(ev.occurred_at, timeZone)}{by && ` · ${by}`}</div>
                {ev.note && <div className="text-xs">{ev.note}</div>}
              </li>
            )
          })}
        </ol>
        {shipment.status === 'returned' && order.status === 'shipped' && (
          <p role="note" className="rounded-md border border-warning/40 bg-warning/10 p-2 md:col-span-2">
            {t('webOrders.track.cameBack')} {order.allowed_actions.includes('cancel') ? t('webOrders.track.cancelToRestock') : t('webOrders.track.paidNeedsRefund')}
          </p>
        )}
      </CardContent>
      {adding && <ShipmentEventDialog order={order} shipment={shipment} onClose={() => setAdding(false)} />}
    </Card>
  )
}
