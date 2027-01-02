import type { ComponentType } from 'react'
import { Link } from 'react-router'
import { BanknoteIcon, GlobeIcon, Loader2Icon, MergeIcon, MessageSquareIcon, PackageXIcon, PinIcon, ShoppingBagIcon, StarIcon, StickyNoteIcon, Undo2Icon, UserPlusIcon, WalletIcon } from 'lucide-react'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useCustomerTimelineQuery, type CustomerTimelineEvent, type CustomerTimelineType } from '@/features/customers/api'
import { STORE_CREDIT_ENTRY_LABELS } from '@/features/customers/store-credit-api'
import { LOYALTY_TRANSACTION_LABELS } from '@/features/loyalty/api'
import { PURPOSE_LABELS } from '@/features/sms/api'
import { statusBadge } from '@/features/web-orders/orders'
import { returnStatusBadge } from '@/features/web-returns/returns'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { paymentMethodLabel } from '@/lib/payment-methods'
import { isZeroDecimal } from '@/lib/money'

const ICONS: Record<CustomerTimelineType, ComponentType<{ className?: string }>> = {
  sale: ShoppingBagIcon,
  sale_return: Undo2Icon,
  payment: BanknoteIcon,
  web_order: GlobeIcon,
  web_return: PackageXIcon,
  loyalty: StarIcon,
  store_credit: WalletIcon,
  sms: MessageSquareIcon,
  note: StickyNoteIcon,
  joined: UserPlusIcon,
  merged: MergeIcon,
}

const LINKS: Partial<Record<CustomerTimelineType, string>> = {
  sale: '/sales/',
  sale_return: '/returns/',
  web_order: '/web-orders/',
  web_return: '/web-returns/',
  merged: '/customers/',
}

function Event({ event: e }: { event: CustomerTimelineEvent }) {
  const { t, money, dateTime } = useI18n()
  const Icon = ICONS[e.type] ?? StickyNoteIcon
  const link = e.id && e.number && LINKS[e.type] ? `${LINKS[e.type]}${e.id}` : null
  const number = e.number ? (link ? <Link to={link} className="font-mono text-xs underline-offset-4 hover:underline">{e.number}</Link> : <span className="font-mono text-xs text-muted-foreground">{e.number}</span>) : null

  let detail: React.ReactNode = null
  let badge: { label: string; variant: React.ComponentProps<typeof Badge>['variant'] } | null = null
  if (e.type === 'sale') {
    if (e.status === 'cancelled') badge = { label: t('customers.timeline.cancelled'), variant: 'outline' }
    else if (e.due && !isZeroDecimal(e.due)) detail = t('customers.timeline.due', { amount: money(e.due, e.currency) })
  } else if (e.type === 'payment') {
    detail = [paymentMethodLabel(e.kind ?? ''), e.text].filter(Boolean).join(' · ')
    if (e.status === 'voided') badge = { label: t('customers.timeline.cancelled'), variant: 'outline' }
  } else if (e.type === 'web_order' && e.status) {
    badge = statusBadge(e.status)
  } else if (e.type === 'web_return' && e.status) {
    badge = returnStatusBadge(e.status, e.status_label)
  } else if (e.type === 'loyalty') {
    detail = [enumLabel(t, 'customers.loyalty.type', e.kind ?? '', LOYALTY_TRANSACTION_LABELS[e.kind as keyof typeof LOYALTY_TRANSACTION_LABELS] ?? e.kind), e.text].filter(Boolean).join(' · ')
  } else if (e.type === 'store_credit') {
    detail = [enumLabel(t, 'customers.credit.entry', e.kind ?? '', STORE_CREDIT_ENTRY_LABELS[e.kind as keyof typeof STORE_CREDIT_ENTRY_LABELS] ?? e.kind), e.text].filter(Boolean).join(' · ')
  } else if (e.type === 'merged') {
    detail = e.text
  } else if (e.type === 'sms') {
    detail = enumLabel(t, 'sms.purpose', e.kind ?? '', PURPOSE_LABELS[e.kind as keyof typeof PURPOSE_LABELS] ?? e.kind)
    if (e.status === 'failed' || e.status === 'skipped') badge = { label: enumLabel(t, 'customers.timeline.sms', e.status), variant: 'destructive' }
  }

  const amount = e.type === 'loyalty' && e.points !== undefined
    ? <span className={e.points < 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'}>{e.points > 0 ? `+${e.points}` : e.points}</span>
    : e.amount !== undefined ? <span className={e.amount.startsWith('-') ? 'text-destructive' : ''}>{money(e.amount, e.currency)}</span> : null

  return (
    <li className="relative flex gap-3 pb-5 last:pb-0" data-testid="timeline-event" data-type={e.type}>
      <span className="z-10 flex size-8 shrink-0 items-center justify-center rounded-full border bg-background text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium">{t(`customers.timeline.type.${e.type}`)}</span>
          {number}
          {e.pinned && <PinIcon className="size-3.5 text-amber-600" aria-label={t('customers.notes.pinned')} />}
          {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
          {amount && <span className="ml-auto font-mono text-sm">{amount}</span>}
        </div>
        {detail && <div className="text-sm text-muted-foreground">{detail}</div>}
        {(e.type === 'note' || e.type === 'sms') && e.text && <p className="line-clamp-3 text-sm whitespace-pre-line">{e.text}</p>}
        <div className="text-xs text-muted-foreground">
          {dateTime(e.at, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
          {e.actor?.name && ` · ${e.actor.name}`}
        </div>
      </div>
    </li>
  )
}

/** CU1b: everything that happened with the customer, newest first; older events a page at a time. */
export function CustomerTimeline({ customerId }: { customerId: string }) {
  const { t } = useI18n()
  const { data, error, isPending, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useCustomerTimelineQuery(customerId)

  if (isPending) return <LoadingState rows={4} label={t('customers.timeline.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />
  const events = data.pages.flatMap((p) => p.events)
  if (events.length === 0) return <EmptyState title={t('customers.timeline.empty')} />

  return (
    <div className="flex flex-col gap-4">
      <ol className="relative before:absolute before:top-2 before:bottom-2 before:left-4 before:w-px before:bg-border" aria-label={t('customers.timeline.title')}>
        {events.map((e) => <Event key={e.key} event={e} />)}
      </ol>
      {hasNextPage && (
        <Button variant="outline" className="self-center" onClick={() => void fetchNextPage()} disabled={isFetchingNextPage}>
          {isFetchingNextPage && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('customers.timeline.older')}
        </Button>
      )}
    </div>
  )
}
