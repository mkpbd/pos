import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { AlertTriangleIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField, RequiredStar } from '@/components/common/form-field'
import { LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { useCouriersQuery } from '@/features/shipping/api'
import { sortCouriers } from '@/features/shipping/shipping'
import { useWebOrderActionMutation, type WebOrder, type WebOrderAction } from '@/features/web-orders/api'
import { actionErrorMessage, cancelRefundDue, isStaleOrderError, paymentMethodLabel, refundBlocker } from '@/features/web-orders/orders'
import { WEB_REFUND_METHODS, type WebRefundMethod } from '@/features/web-returns/api'
import { refundMethodName } from '@/features/web-returns/returns'
import { isSendMoneyCode } from '@/features/online-payments/gateway-form'
import { remainingAfterAdvance } from '@/features/web-orders/payment-claims'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT, type I18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { rich } from '@/lib/i18n/rich'

type Copy = { title: string; description: string; submit: string; success: string }

function copyFor({ t, money }: I18n, action: WebOrderAction, order: WebOrder, refundDue: string | null): Copy {
  const number = order.number
  const total = money(order.total, order.currency)
  // BD1c: after an advance, only the rest is collected on delivery.
  const rest = remainingAfterAdvance(order)
  const onDelivery = rest ? money(rest, order.currency) : total
  // CT3: nobody collects an order on account; delivering it puts it on the customer's dues.
  const onAccount = order.on_account ? ` ${t('webOrders.do.onAccount', { total: money(order.on_account.amount, order.currency) })}` : ''
  switch (action) {
    case 'confirm':
      return {
        title: t('webOrders.do.confirm.title', { number }),
        description: t('webOrders.do.confirm.description'),
        submit: t('webOrders.action.confirm'),
        success: t('webOrders.do.confirm.success', { number }),
      }
    case 'confirm_payment':
      return {
        title: t('webOrders.do.confirmPayment.title', { number }),
        description: isSendMoneyCode(order.payment_method)
          ? t('webOrders.do.confirmPayment.sendMoney', { method: paymentMethodLabel(order.payment_method), total })
          : t('webOrders.do.confirmPayment.bank', { total }),
        submit: t('webOrders.action.confirm_payment'),
        success: t('webOrders.do.confirmPayment.success', { number }),
      }
    case 'process':
      return {
        title: t('webOrders.do.process.title', { number }),
        description: t('webOrders.do.process.description'),
        submit: t('webOrders.action.process'),
        success: t('webOrders.do.process.success', { number }),
      }
    case 'ship':
      return {
        title: t('webOrders.do.ship.title', { number }),
        description:
          order.payment_method === 'cod' && (order.payment_status === 'unpaid' || rest !== null)
            ? t('webOrders.do.ship.descriptionCod', { amount: onDelivery })
            : t('webOrders.do.ship.description') + onAccount,
        submit: t('webOrders.do.ship.submit'),
        success: t('webOrders.do.ship.success', { number }),
      }
    case 'ready':
      // BD3: a pickup order is packed and waiting at the pickup point.
      return {
        title: t('webOrders.do.ready.title', { number }),
        description: t('webOrders.do.ready.description', { name: order.pickup_point?.name ?? order.shipping_method_name ?? '' }),
        submit: t('webOrders.do.ready.submit'),
        success: t('webOrders.do.ready.success', { number }),
      }
    case 'deliver':
      if (order.fulfilment === 'pickup') {
        return {
          title: t('webOrders.do.collect.title', { number }),
          description: t('webOrders.do.collect.description') + onAccount,
          submit: t('webOrders.do.collect.submit'),
          success: t('webOrders.do.collect.success', { number }),
        }
      }
      return {
        title: t('webOrders.do.deliver.title', { number }),
        description: t('webOrders.do.deliver.description') + onAccount,
        submit: t('webOrders.do.deliver.submit'),
        success: t('webOrders.do.deliver.success', { number }),
      }
    case 'deliver_direct':
      // WO4: handed over by the store's own rider or at the shop; no courier.
      return {
        title: t('webOrders.do.deliverDirect.title', { number }),
        description:
          order.payment_method === 'cod' && (order.payment_status === 'unpaid' || rest !== null)
            ? t('webOrders.do.deliverDirect.descriptionCod', { amount: onDelivery })
            : t('webOrders.do.deliverDirect.description') + onAccount,
        submit: t('webOrders.do.deliverDirect.submit'),
        success: t('webOrders.do.deliverDirect.success', { number }),
      }
    case 'record_cod_payment':
      return {
        title: t('webOrders.do.cod.title', { number }),
        description: t('webOrders.do.cod.description', { amount: onDelivery }),
        submit: t('webOrders.do.cod.submit'),
        success: t('webOrders.do.cod.success', { number }),
      }
    case 'back_to_pending':
      // WO1: the order waits for confirmation again; stock and payments stay.
      return {
        title: t('webOrders.do.backToPending.title', { number }),
        description: t('webOrders.do.backToPending.description'),
        submit: t('webOrders.action.back_to_pending'),
        success: t('webOrders.do.backToPending.success', { number }),
      }
    case 'cancel': {
      const stock = order.shipment?.status === 'returned' ? t('webOrders.do.cancel.stockReturned') : t('webOrders.do.cancel.stock')
      return {
        title: t('webOrders.do.cancel.title', { number }),
        description: refundDue
          ? t('webOrders.do.cancel.descriptionRefund', { stock, amount: money(refundDue, order.currency) })
          : t('webOrders.do.cancel.description', { stock }),
        submit: refundDue ? t('webOrders.do.cancel.submitRefund') : t('webOrders.action.cancel'),
        success: refundDue ? t('webOrders.do.cancel.successRefund', { number }) : t('webOrders.do.cancel.success', { number }),
      }
    }
  }
}

type Fields = { reference: string; courier_id: string; tracking_number: string; note: string; reason: string; refund_method: WebRefundMethod | ''; refund_reference: string }
const EMPTY: Fields = { reference: '', courier_id: '', tracking_number: '', note: '', reason: '', refund_method: '', refund_reference: '' }

function bodyFor(action: WebOrderAction, f: Fields, refundDue: string | null, booking = false): Record<string, unknown> | undefined {
  switch (action) {
    case 'confirm':
    case 'ready':
    case 'deliver_direct':
      return f.note.trim() ? { note: f.note.trim() } : {}
    case 'confirm_payment':
      return { reference: f.reference.trim() }
    case 'record_cod_payment':
      return { reference: f.reference.trim() || null }
    case 'ship':
      // SHIP1: a pickup request gets its tracking code from the courier.
      if (booking) return { courier_id: f.courier_id, note: f.note.trim() || null }
      return { courier_id: f.courier_id, tracking_number: f.tracking_number.trim() || null, note: f.note.trim() || null }
    case 'back_to_pending':
      return { reason: f.reason.trim() }
    case 'cancel':
      if (!refundDue) return { reason: f.reason.trim() }
      return {
        reason: f.reason.trim(),
        refund: f.refund_reference.trim() ? { method: f.refund_method, reference: f.refund_reference.trim() } : { method: f.refund_method },
      }
    default:
      return undefined
  }
}

function missingRequired(action: WebOrderAction, f: Fields, refundDue: string | null, canRefund: boolean): boolean {
  if (action === 'confirm_payment') return !f.reference.trim()
  if (action === 'ship') return !f.courier_id
  if (action === 'back_to_pending') return !f.reason.trim()
  if (action === 'cancel') return !f.reason.trim() || (refundDue !== null && (!canRefund || !f.refund_method))
  return false
}

/** Active couriers to pick from when shipping; points managers to the couriers settings when there are none. */
export function CourierField({ value, error, onChange }: { value: string; error?: string; onChange: (id: string) => void }) {
  const t = useT()
  const couriers = useCouriersQuery()
  const can = useCan()
  const active = sortCouriers(couriers.data ?? []).filter((c) => c.is_active)

  if (couriers.isPending) return <LoadingState rows={1} label={t('webOrders.ship.loadingCouriers')} />
  if (couriers.error) return <p role="alert" className="text-sm text-destructive">{t('webOrders.ship.couriersFailed', { message: errorMessage(couriers.error) })}</p>
  if (active.length === 0) {
    return (
      <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
        {can('shipping.manage')
          ? rich(t('webOrders.ship.noCouriersAdd'), { link: <Link to="/storefront/shipping/couriers" className="font-medium underline underline-offset-4">{t('webOrders.ship.addCourier')}</Link> })
          : t('webOrders.ship.noCouriersAsk')}
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-0.5"><Label htmlFor="ship-courier">{t('webOrders.detail.courier')}</Label><RequiredStar /></div>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="ship-courier" className="w-full" aria-required aria-invalid={error ? true : undefined} aria-describedby={error ? 'ship-courier-error' : undefined}>
          <SelectValue placeholder={t('webOrders.ship.chooseCourier')} />
        </SelectTrigger>
        <SelectContent>
          {active.map((c) => <SelectItem key={c.id} value={c.id}>{c.api_connected ? t('webOrders.ship.courierApi', { name: c.name }) : c.name}</SelectItem>)}
        </SelectContent>
      </Select>
      {error && <p id="ship-courier-error" className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

/** Render with `key={action}` so each opening starts with empty fields. */
type Props = { order: WebOrder; action: WebOrderAction; onClose: () => void }

/** One dialog for every staff action; each submit carries an Idempotency-Key reused on a safe retry. */
export function OrderActionDialog({ order, action, onClose }: Props) {
  const i18n = useI18n()
  const { t, money } = i18n
  const mutation = useWebOrderActionMutation()
  const idempotency = useIdempotencyKey()
  const [fields, setFields] = useState<Fields>(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [blocker, setBlocker] = useState<{ code: string; message: string } | null>(null)
  const can = useCan()
  const canRefund = can('web_orders.refund')
  // Cancelling a paid order refunds it in full (E11); unpaid orders cancel as before.
  const refundDue = action === 'cancel' ? cancelRefundDue(order) : null
  const copy = copyFor(i18n, action, order, refundDue)
  const set = (patch: Partial<Fields>) => setFields((f) => ({ ...f, ...patch }))
  const missing = missingRequired(action, fields, refundDue, canRefund)
  // SHIP1: shipping with an API-linked courier sends it a pickup request instead.
  const couriers = useCouriersQuery({ enabled: action === 'ship' })
  const booking = action === 'ship' && (couriers.data ?? []).some((c) => c.id === fields.courier_id && c.is_active && c.api_connected === true)
  const bookingCourier = booking ? couriers.data?.find((c) => c.id === fields.courier_id)?.name ?? '' : ''

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (missing || mutation.isPending) return
    const body = bodyFor(action, fields, refundDue, booking)
    const path = booking ? 'courier-booking' : undefined
    setErrors({})
    setBlocker(null)
    mutation.mutate(
      { id: order.id, action, body, path, idempotencyKey: idempotency.keyFor({ id: order.id, action, body, path }) },
      {
        onSuccess: (saved) => {
          idempotency.settle()
          toast.success(booking ? t('webOrders.do.ship.booked', { number: order.number, courier: bookingCourier, tracking: saved.shipment?.tracking_number ?? '' }) : copy.success)
          onClose()
        },
        onError: (error) => {
          idempotency.settle(error)
          if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
            setErrors(fieldErrorMap(error))
            return
          }
          const refundProblem = refundBlocker(error)
          if (refundProblem) {
            setBlocker(refundProblem)
            return
          }
          toast.error(actionErrorMessage(error))
          if (isStaleOrderError(error)) onClose()
          else if (isRetryable(error)) toast.message(t('webOrders.retrySafely'))
        },
      },
    )
  }

  const destructive = action === 'cancel'
  // UX-WO-03: the actions with a field that must be filled say so, and mark it.
  const hasRequired = action === 'confirm_payment' || action === 'ship' || action === 'cancel' || action === 'back_to_pending'

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose() }}>
      {/* UX-WO-03: a stray click outside keeps what was typed; Back, × and Esc still close. */}
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        {hasRequired && <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>}
        <form id="order-action-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          {(action === 'confirm_payment' || action === 'record_cod_payment') && (
            <FormField
              label={action === 'confirm_payment' ? t('webOrders.do.reference') : t('webOrders.do.referenceOptional')}
              error={errors.reference}
              required={action === 'confirm_payment'}
              hint={action === 'confirm_payment' ? (isSendMoneyCode(order.payment_method) ? t('webOrders.do.referenceHintTrxid') : t('webOrders.do.referenceHintBank')) : t('webOrders.do.referenceHintCod')}
            >
              <Input autoFocus maxLength={80} value={fields.reference} onChange={(e) => set({ reference: e.target.value })} />
            </FormField>
          )}
          {action === 'ready' && (
            <FormField label={t('webOrders.form.noteOptional')} error={errors.note}>
              <Textarea autoFocus rows={2} maxLength={200} value={fields.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('webOrders.do.ready.notePlaceholder')} />
            </FormField>
          )}
          {action === 'deliver_direct' && (
            <FormField label={t('webOrders.form.noteOptional')} error={errors.note}>
              <Textarea autoFocus rows={2} maxLength={200} value={fields.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('webOrders.do.deliverDirect.notePlaceholder')} />
            </FormField>
          )}
          {action === 'confirm' && (
            <FormField label={t('webOrders.form.noteOptional')} error={errors.note} hint={t('webOrders.do.confirm.noteHint')}>
              <Textarea autoFocus rows={2} maxLength={200} value={fields.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('webOrders.do.confirm.notePlaceholder')} />
            </FormField>
          )}
          {action === 'ship' && (
            <>
              <CourierField value={fields.courier_id} error={errors.courier_id} onChange={(courier_id) => set({ courier_id })} />
              {booking ? (
                <p role="note" className="rounded-md border border-info/40 bg-info/10 p-2 text-sm" data-testid="pickup-request-note">
                  {t('webOrders.do.ship.pickupNote', { courier: bookingCourier })}
                </p>
              ) : (
                <FormField label={t('webOrders.do.ship.tracking')} error={errors.tracking_number} hint={t('webOrders.do.ship.trackingHint')}>
                  <Input maxLength={60} value={fields.tracking_number} onChange={(e) => set({ tracking_number: e.target.value })} />
                </FormField>
              )}
              <FormField label={t('webOrders.form.noteOptional')} error={errors.note}>
                <Textarea rows={2} maxLength={200} value={fields.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('webOrders.do.ship.notePlaceholder')} />
              </FormField>
            </>
          )}
          {action === 'cancel' && (
            <FormField label={t('webOrders.form.reason')} error={errors.reason} hint={t('webOrders.do.cancel.reasonHint')} required>
              <Textarea
                autoFocus
                rows={3}
                maxLength={200}
                value={fields.reason}
                onChange={(e) => set({ reason: e.target.value })}
                placeholder={order.shipment?.status === 'returned' ? t('webOrders.do.cancel.placeholderReturned') : t('webOrders.do.cancel.placeholder')}
              />
            </FormField>
          )}
          {action === 'back_to_pending' && (
            <FormField label={t('webOrders.form.reason')} error={errors.reason} hint={t('webOrders.do.backToPending.reasonHint')} required>
              <Textarea autoFocus rows={3} maxLength={200} value={fields.reason} onChange={(e) => set({ reason: e.target.value })} placeholder={t('webOrders.do.backToPending.placeholder')} />
            </FormField>
          )}
          {action === 'cancel' && refundDue && (
            canRefund ? (
              <fieldset className="flex flex-col gap-4 rounded-md border p-3">
                <legend className="px-1 text-sm font-medium">{t('webOrders.detail.refund')}</legend>
                <p className="text-sm">
                  {rich(t('webOrders.do.cancel.refundDue'), { amount: <span className="font-mono font-semibold" data-testid="cancel-refund-due">{money(refundDue, order.currency)}</span> })}
                </p>
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-0.5"><Label htmlFor="cancel-refund-method">{t('webOrders.form.paidBackBy')}</Label><RequiredStar /></div>
                  <Select value={fields.refund_method} onValueChange={(v) => set({ refund_method: v as WebRefundMethod })}>
                    <SelectTrigger
                      id="cancel-refund-method"
                      className="w-full"
                      aria-required
                      aria-invalid={errors['refund.method'] ? true : undefined}
                      aria-describedby={errors['refund.method'] ? 'cancel-refund-method-error' : undefined}
                    >
                      <SelectValue placeholder={t('webOrders.form.chooseMethod')} />
                    </SelectTrigger>
                    <SelectContent>
                      {WEB_REFUND_METHODS.map((m) => <SelectItem key={m} value={m}>{refundMethodName(m)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {errors['refund.method'] && <p id="cancel-refund-method-error" className="text-sm text-destructive">{errors['refund.method']}</p>}
                </div>
                <FormField
                  label={t('webOrders.do.cancel.refundReference')}
                  error={errors['refund.reference']}
                  hint={fields.refund_method === 'cash' ? t('webOrders.form.cashHint') : t('webOrders.form.transactionHint')}
                >
                  <Input maxLength={80} value={fields.refund_reference} onChange={(e) => set({ refund_reference: e.target.value })} />
                </FormField>
              </fieldset>
            ) : (
              <p role="note" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
                {t('webOrders.do.cancel.noRefundPermission', { amount: money(refundDue, order.currency) })}
              </p>
            )
          )}
          {blocker && (
            <div role="alert" className="flex gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              <div className="flex flex-col gap-1">
                <span>{blocker.message}</span>
                {blocker.code === 'CASH_SESSION_REQUIRED' && (
                  <span className="text-muted-foreground">
                    {rich(t('webOrders.do.cancel.openSession'), {
                      pos: <Link to="/pos" className="underline">{t('webOrders.do.cancel.posTerminal')}</Link>,
                      registers: <Link to="/cash-registers" className="underline">{t('webOrders.do.cancel.cashRegisters')}</Link>,
                    })}
                  </span>
                )}
                {blocker.code === 'INSUFFICIENT_CASH' && <span className="text-muted-foreground">{t('webOrders.do.cancel.refundOtherWay')}</span>}
              </div>
            </div>
          )}
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>{destructive ? t('webOrders.do.cancel.keep') : t('common.back')}</Button>
          <Button type="submit" form="order-action-form" variant={destructive ? 'destructive' : 'default'} disabled={mutation.isPending || missing}>
            {mutation.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {booking ? t('webOrders.do.ship.submitPickup') : copy.submit}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
