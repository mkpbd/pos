import { Link } from 'react-router'
import { HandCoinsIcon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useCodOutstandingQuery } from '@/features/cod-remittances/api'
import { daysSince } from '@/features/cod-remittances/remittances'
import { useI18n } from '@/i18n/use-i18n'

/**
 * CR1: the cash each courier still holds — delivered COD orders not yet paid — with how long
 * the oldest has waited and a button that starts recording that courier's payment.
 */
export function OutstandingCards({ currency, listState }: { currency: string | undefined; listState?: unknown }) {
  const { t, money } = useI18n()
  const { data, error, isPending, refetch } = useCodOutstandingQuery()

  return (
    <section aria-labelledby="cod-outstanding-title" className="flex flex-col gap-3">
      <h2 id="cod-outstanding-title" className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">{t('cod.outstanding.title')}</h2>
      {isPending ? (
        <LoadingState rows={1} label={t('cod.outstanding.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground" data-testid="outstanding-none">{t('cod.outstanding.none')}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label={t('cod.outstanding.title')}>
          {data.map((o) => {
            const days = daysSince(o.oldest_delivered_at)
            const name = o.courier.name ?? '—'
            return (
              <li key={o.courier.id}>
                <Card className="h-full" data-testid={`outstanding-${o.courier.id}`}>
                  <CardContent className="flex h-full flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium">{name}</span>
                      {days !== null && (
                        <Badge variant={days >= 14 ? 'destructive' : days >= 7 ? 'warning' : 'outline'}>
                          {days === 0 ? t('cod.outstanding.today') : t('cod.outstanding.oldest', { count: days })}
                        </Badge>
                      )}
                    </div>
                    <div className="font-mono text-xl font-semibold tabular-nums">{money(o.amount, currency)}</div>
                    <div className="text-sm text-muted-foreground">{t('cod.orders', { count: o.order_count })}</div>
                    <Button asChild size="sm" variant="outline" className="mt-auto self-start">
                      <Link to={`/cod-remittances/new?courier_id=${o.courier.id}`} state={listState} aria-label={t('cod.outstanding.recordFor', { courier: name })}>
                        <HandCoinsIcon data-icon="inline-start" /> {t('cod.outstanding.record')}
                      </Link>
                    </Button>
                  </CardContent>
                </Card>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
