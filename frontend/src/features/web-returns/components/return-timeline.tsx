import type { WebReturn } from '@/features/web-returns/api'
import { historyActor, returnStatusBadge } from '@/features/web-returns/returns'
import { formatDateTime } from '@/features/web-orders/orders'
import { useT } from '@/i18n/use-i18n'

/** Each step taken so far, from the timestamps (or the server's history when it sends one). */
export function Timeline({ ret, timeZone }: { ret: WebReturn; timeZone: string | undefined }) {
  const t = useT()
  const staff = t('webOrders.actor.staff')
  const customer = t('webOrders.actor.customer')
  const entries =
    ret.history && ret.history.length > 0
      ? ret.history.map((h) => ({ label: returnStatusBadge(h.status, h.label).label, at: h.at, who: historyActor(h), note: h.note ?? null }))
      : [
          { label: t('webReturns.status.requested'), at: ret.created_at, who: ret.requested_by === 'customer' ? customer : staff, note: ret.customer_note },
          ret.approved_at ? { label: t('webReturns.status.approved'), at: ret.approved_at, who: ret.approved_by?.name ?? staff, note: ret.staff_note } : null,
          ret.rejected_at ? { label: t('webReturns.status.rejected'), at: ret.rejected_at, who: ret.rejected_by?.name ?? staff, note: ret.rejection_reason } : null,
          ret.received_at ? { label: t('webReturns.history.received'), at: ret.received_at, who: ret.received_by?.name ?? staff, note: null } : null,
          ret.refunded_at ? { label: t('webReturns.status.refunded'), at: ret.refunded_at, who: ret.refunded_by?.name ?? staff, note: null } : null,
          ret.cancelled_at ? { label: t('webOrders.history.cancelledByCustomer'), at: ret.cancelled_at, who: customer, note: null } : null,
        ].filter((e) => e !== null)

  return (
    <ol className="flex flex-col gap-3 border-l pl-4 text-sm" aria-label={t('webReturns.history.label')}>
      {entries.map((h, i) => (
        <li key={i} className="relative">
          <span className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-primary" aria-hidden />
          <div className="font-medium">{h.label}</div>
          <div className="text-xs text-muted-foreground">{formatDateTime(h.at, timeZone)} · {h.who}</div>
          {h.note && <div className="text-xs">{h.note}</div>}
        </li>
      ))}
    </ol>
  )
}
