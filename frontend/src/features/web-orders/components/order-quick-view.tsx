import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowUpRightIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useWebOrderQuery, WEB_ORDER_ACTIONS, type WebOrder, type WebOrderAction } from '@/features/web-orders/api'
import { OrderActionDialog } from '@/features/web-orders/components/order-action-dialog'
import { DeleteOrderDialog } from '@/features/web-orders/components/order-changes'
import {
  actionLabel,
  formatDateTime,
  historyActor,
  paymentBadge,
  paymentMethodLabel,
  paymentRecorder,
  recordedMethodLabel,
  serverLabel,
  statusBadge,
} from '@/features/web-orders/orders'
import { useI18n } from '@/i18n/use-i18n'
import { isZeroDecimal, trimDecimal } from '@/lib/money'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  )
}

function Body({ order, listState, onClose }: { order: WebOrder; listState?: unknown; onClose: () => void }) {
  const { t, money } = useI18n()
  const me = useAuth()
  const can = useCan()
  const timeZone = me.organization?.timezone
  const [action, setAction] = useState<WebOrderAction | null>(null)
  const [deleting, setDeleting] = useState(false)
  const c = order.currency
  const status = statusBadge(order.status, order.fulfilment)
  const payment = paymentBadge(order.payment_status)
  const actions = can('web_orders.manage') ? WEB_ORDER_ACTIONS.filter((a) => order.allowed_actions.includes(a)) : []
  const address = order.shipping_address
  const discount = order.discount_total && !isZeroDecimal(order.discount_total) ? order.discount_total : null

  return (
    <>
      <SheetHeader className="gap-2 border-b pr-12">
        <SheetTitle className="flex flex-wrap items-center gap-2">
          <span className="font-mono">{order.number}</span>
          <Badge variant={status.variant}>{serverLabel(order.status_label, status.label)}</Badge>
          <Badge variant={payment.variant}>{payment.label}</Badge>
        </SheetTitle>
        <SheetDescription>{t('webOrders.detail.placed', { date: formatDateTime(order.placed_at, timeZone) })}</SheetDescription>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('webOrders.detail.actions')}>
          {actions.map((a, i) => (
            <Button key={a} size="sm" variant={i === 0 && a !== 'cancel' && a !== 'back_to_pending' ? 'default' : 'outline'} className={a === 'cancel' ? 'text-destructive hover:text-destructive' : undefined} onClick={() => setAction(a)}>
              {actionLabel(a, order.fulfilment)}
            </Button>
          ))}
          {order.allowed_actions.includes('edit') && can('web_orders.edit') && (
            <Button asChild size="sm" variant="outline"><Link to={`/web-orders/${order.id}/edit`} state={listState}><PencilIcon data-icon="inline-start" /> {t('webOrders.detail.edit')}</Link></Button>
          )}
          {/* WO4: a clean cancelled order can be deleted for good from here too. */}
          {order.allowed_actions.includes('delete') && can('web_orders.manage') && (
            <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => setDeleting(true)}><Trash2Icon data-icon="inline-start" /> {t('webOrders.purge.button')}</Button>
          )}
          <Button asChild size="sm" variant="ghost"><Link to={`/web-orders/${order.id}`} state={listState}><ArrowUpRightIcon data-icon="inline-start" /> {t('webOrders.menu.open')}</Link></Button>
        </div>
      </SheetHeader>

      <div className="flex flex-col gap-5 overflow-y-auto px-4 pt-4 pb-6">
        {order.cancel_reason && order.status === 'cancelled' && (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-sm">{t('webOrders.quick.cancelled', { reason: order.cancel_reason })}</p>
        )}

        <Section title={t('webOrders.quick.customer')}>
          <p>{order.contact.name}</p>
          <p className="text-muted-foreground">{[order.contact.phone, order.contact.email].filter(Boolean).join(' · ')}</p>
        </Section>

        <Section title={order.fulfilment === 'pickup' ? t('webOrders.quick.pickup') : t('webOrders.quick.delivery')}>
          {order.fulfilment === 'pickup' ? (
            <p>{order.pickup_point?.name ?? order.shipping_method_name}</p>
          ) : address ? (
            <p>{[address.address_line, address.area, address.district].filter(Boolean).join(', ')}</p>
          ) : null}
          <p className="text-muted-foreground">
            {[order.shipping_method_name, order.courier_name, order.tracking_number].filter(Boolean).join(' · ')}
          </p>
        </Section>

        <Section title={t('webOrders.quick.items')}>
          <ul className="flex flex-col divide-y rounded-md border">
            {order.lines.map((l, i) => (
              <li key={l.id ?? i} className="flex items-start justify-between gap-3 p-2">
                <span className="min-w-0">
                  {l.product_name}
                  {l.variant_name && <span className="text-muted-foreground"> · {l.variant_name}</span>}
                  <span className="block text-xs text-muted-foreground">{trimDecimal(l.quantity)} × {money(l.unit_price, c)}</span>
                </span>
                <span className="font-mono whitespace-nowrap">{money(l.line_total, c)}</span>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-sm">
            <dt className="text-muted-foreground">{t('webOrders.quick.subtotal')}</dt><dd className="text-right font-mono">{money(order.subtotal, c)}</dd>
            {discount && <><dt className="text-muted-foreground">{t('webOrders.quick.discount')}</dt><dd className="text-right font-mono">−{money(discount, c)}</dd></>}
            <dt className="text-muted-foreground">{t('webOrders.quick.deliveryFee')}</dt><dd className="text-right font-mono">{money(order.shipping_total, c)}</dd>
            <dt className="font-medium">{t('webOrders.quick.total')}</dt><dd className="text-right font-mono font-semibold">{money(order.total, c)}</dd>
            {order.paid_total && !isZeroDecimal(order.paid_total) && (
              <><dt className="text-muted-foreground">{t('webOrders.quick.paid')}</dt><dd className="text-right font-mono">{money(order.paid_total, c)}</dd></>
            )}
          </dl>
          <p className="text-xs text-muted-foreground">{paymentMethodLabel(order.payment_method)}</p>
        </Section>

        {order.payments.length > 0 && (
          <Section title={t('webOrders.quick.payments')}>
            <ul className="flex flex-col gap-1">
              {order.payments.map((p, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>
                    {recordedMethodLabel(p.method, p.method_label)}{p.reference && <span className="text-muted-foreground"> · {p.reference}</span>}
                    <span className="block text-xs text-muted-foreground">{formatDateTime(p.recorded_at, timeZone)} · {paymentRecorder(p)}</span>
                  </span>
                  <span className="font-mono whitespace-nowrap">{p.direction === 'out' ? '−' : ''}{money(p.amount, c)}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title={t('webOrders.history.title')}>
          <ol className="flex flex-col gap-2 border-l pl-3" aria-label={t('webOrders.history.label')}>
            {order.history.map((h, i) => (
              <li key={i}>
                <span className="font-medium">{h.label}</span>
                <span className="block text-xs text-muted-foreground">{formatDateTime(h.at, timeZone)} · {historyActor(h)}</span>
                {h.note && <span className="block text-xs">{h.note}</span>}
              </li>
            ))}
          </ol>
        </Section>
      </div>

      {action && <OrderActionDialog key={action} order={order} action={action} onClose={() => setAction(null)} />}
      <DeleteOrderDialog order={deleting ? order : null} onClose={() => setDeleting(false)} onDeleted={() => { setDeleting(false); onClose() }} />
    </>
  )
}

/**
 * WO2: an order at a glance next to the list (items, totals, address, payments, history) with the
 * order page's steps; the list stays where it was. `orderId` null = closed.
 */
export function OrderQuickView({ orderId, listState, onClose }: { orderId: string | null; listState?: unknown; onClose: () => void }) {
  const { t } = useI18n()
  const detail = useWebOrderQuery(orderId ?? undefined)
  return (
    <Sheet open={orderId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg" aria-describedby={undefined}>
        {detail.data ? (
          <Body order={detail.data} listState={listState} onClose={onClose} />
        ) : (
          <>
            <SheetHeader><SheetTitle>{t('webOrders.menu.quickView')}</SheetTitle></SheetHeader>
            <div className="px-4">
              {detail.error ? <ErrorState error={detail.error} onRetry={() => void detail.refetch()} /> : <LoadingState rows={5} label={t('webOrders.detail.loading')} />}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
