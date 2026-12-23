import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowUpRightIcon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useWebReturnQuery, type WebReturn, type WebReturnAction } from '@/features/web-returns/api'
import { ReturnActionDialog } from '@/features/web-returns/components/return-action-dialog'
import { Timeline } from '@/features/web-returns/components/return-timeline'
import { customerName, lineName, reasonLabel, returnActionLabel, returnActions, returnStatusBadge, trimQuantity, waitingBadge } from '@/features/web-returns/returns'
import { formatDateTime } from '@/features/web-orders/orders'
import { useI18n } from '@/i18n/use-i18n'
import { isZeroDecimal } from '@/lib/money'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  )
}

function Body({ ret, listState }: { ret: WebReturn; listState?: unknown }) {
  const { t, money } = useI18n()
  const me = useAuth()
  const can = useCan()
  const timeZone = me.organization?.timezone
  const [action, setAction] = useState<WebReturnAction | null>(null)
  const c = ret.currency ?? me.organization?.base_currency
  const status = returnStatusBadge(ret.status, ret.status_label)
  const waiting = waitingBadge(ret.waiting_since)
  const actions = can('web_orders.refund') ? returnActions(ret) : []

  return (
    <>
      <SheetHeader className="gap-2 border-b pr-12">
        <SheetTitle className="flex flex-wrap items-center gap-2">
          <span className="font-mono">{ret.number}</span>
          <Badge variant={status.variant}>{status.label}</Badge>
          {waiting && <Badge variant={waiting.variant}>{waiting.label}</Badge>}
        </SheetTitle>
        <SheetDescription>
          {reasonLabel(ret.reason_code, ret.reason_label)} · {formatDateTime(ret.created_at, timeZone)}
        </SheetDescription>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('webReturns.detail.actions')}>
          {actions.map((a) => (
            <Button key={a} size="sm" variant={a === 'reject' ? 'outline' : 'default'} onClick={() => setAction(a)}>{returnActionLabel(a)}</Button>
          ))}
          <Button asChild size="sm" variant="ghost"><Link to={`/web-returns/${ret.id}`} state={listState}><ArrowUpRightIcon data-icon="inline-start" /> {t('webReturns.menu.open')}</Link></Button>
        </div>
      </SheetHeader>

      <div className="flex flex-col gap-5 overflow-y-auto px-4 pt-4 pb-6 text-sm">
        <Section title={t('webOrders.col.customer')}>
          <p>{customerName(ret) ?? t('webReturns.guest')}</p>
          <p className="text-muted-foreground">{[ret.contact?.phone ?? ret.contact_phone, ret.contact?.email].filter(Boolean).join(' · ')}</p>
          <p>
            {t('webOrders.col.order')} <Link to={`/web-orders/${ret.order.id}`} className="font-mono underline-offset-4 hover:underline">{ret.order.number}</Link>
          </p>
        </Section>

        {ret.customer_note && (
          <Section title={t('webReturns.detail.customerNote')}>
            <p className="whitespace-pre-line">{ret.customer_note}</p>
          </Section>
        )}

        <Section title={t('webReturns.detail.items')}>
          <ul className="flex flex-col divide-y rounded-md border">
            {ret.lines.map((l) => (
              <li key={l.id ?? l.order_line_id} className="flex items-center gap-3 p-2">
                {l.image_url ? <img src={l.image_url} alt="" className="size-9 shrink-0 rounded border object-cover" loading="lazy" /> : <span className="size-9 shrink-0 rounded border bg-muted" aria-hidden />}
                <span className="min-w-0 flex-1">
                  {lineName(l)}
                  <span className="block text-xs text-muted-foreground">× {trimQuantity(l.quantity)}</span>
                </span>
                <span className="font-mono whitespace-nowrap">{money(l.amount, c)}</span>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5">
            {!isZeroDecimal(ret.shipping_refund) && (
              <><dt className="text-muted-foreground">{t('webReturns.detail.includesDelivery')}</dt><dd className="text-right font-mono">{money(ret.shipping_refund ?? '0', c)}</dd></>
            )}
            <dt className="font-medium">{t('webOrders.detail.refund')}</dt><dd className="text-right font-mono font-semibold">{money(ret.refund_amount, c)}</dd>
          </dl>
        </Section>

        <Section title={t('webOrders.history.title')}>
          <Timeline ret={ret} timeZone={timeZone} />
        </Section>
      </div>
      {action && <ReturnActionDialog key={action} ret={ret} action={action} onClose={() => setAction(null)} />}
    </>
  )
}

/** WR1: one return in a side drawer, opened from the list, with its steps. */
export function ReturnQuickView({ returnId, listState, onClose }: { returnId: string | null; listState?: unknown; onClose: () => void }) {
  const { t } = useI18n()
  const query = useWebReturnQuery(returnId ?? undefined)
  return (
    <Sheet open={returnId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        {query.data ? (
          <Body ret={query.data} listState={listState} />
        ) : (
          <>
            <SheetHeader className="sr-only"><SheetTitle>{t('webReturns.menu.quickView')}</SheetTitle></SheetHeader>
            <div className="p-4">{query.error ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : <LoadingState rows={4} label={t('webReturns.detail.loading')} />}</div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
