import { useId } from 'react'
import { LightbulbIcon } from 'lucide-react'
import { InDesignOrder, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { aiEnabledFor, SEGMENT_INFO, useCustomerInsightsQuery, type CustomerInsights as CustomerInsightsData } from '@/features/ai/api'
import { AiBranchSelect, AiByline, AiOffNotice, NamedTable, NarrativeMissing } from '@/features/ai/components/ai-states'
import { SafeMarkdown } from '@/features/ai/components/safe-markdown'
import { useAuth } from '@/features/auth/use-auth'
import { formatDay } from '@/features/promotions/report'
import { formatDateCell } from '@/features/reports/format'
import { enumLabel } from '@/i18n/labels'
import { useI18n, useT, type I18n } from '@/i18n/use-i18n'
import { useUrlFilters } from '@/lib/use-url-filters'
import { cn } from '@/lib/utils'

const SEGMENT_TONE: Record<string, string> = {
  champions: 'border-l-success',
  loyal: 'border-l-success/60',
  potential: 'border-l-info',
  new: 'border-l-info/60',
  at_risk: 'border-l-warning',
  hibernating: 'border-l-muted-foreground/40',
}

const segmentLabel = (key: string) => SEGMENT_INFO[key]?.label ?? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

/** A segment's name / description: the server's English as sent, in Bangla by segment key (unknown keys as sent). */
const segmentText = ({ t, locale }: Pick<I18n, 't' | 'locale'>, prefix: 'ai.segment' | 'ai.segmentHint', key: string, english: string) =>
  locale === 'en' ? english : enumLabel(t, prefix, key, english)

/** Customers tab: RFM segments over the last 12 months, top customers (masked) and loyalty suggestions. */
export function CustomerInsights() {
  const me = useAuth()
  const t = useT()
  const id = useId()
  // RD-02: the branch in the URL, so Back shows the same view.
  const [filters, setFilters] = useUrlFilters({ branch: '' }, 'customers.')
  const branchId = me.branches.some((b) => b.id === filters.branch) ? filters.branch : null
  const { data, error, isPending, isFetching, refetch } = useCustomerInsightsQuery(branchId)

  return (
    <PageLayout className="flex flex-col gap-6">
      <PagePart id="customer_filters">
        <div className="flex flex-wrap items-end gap-3">
          <PageItem id="branch">{(words) => <AiBranchSelect id={`${id}-branch`} label={words(t('ai.branch'))} value={branchId} onChange={(branch) => setFilters({ branch: branch ?? '' })} />}</PageItem>
        </div>
      </PagePart>
      {isPending ? (
        <PagePart id="segments"><LoadingState rows={6} label={t('ai.customers.loading')} /></PagePart>
      ) : error ? (
        <PagePart id="segments"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>
      ) : (
        <PageLayout className={cn('flex flex-col gap-6 transition-opacity', isFetching && 'opacity-60')} aria-busy={isFetching}>
          <CustomerBody data={data} aiOn={data.aiEnabled ?? aiEnabledFor(me)} currency={data.currency ?? me.organization?.base_currency ?? null} />
        </PageLayout>
      )}
    </PageLayout>
  )
}

function CustomerBody({ data, aiOn, currency }: { data: CustomerInsightsData; aiOn: boolean; currency: string | null }) {
  const me = useAuth()
  const i18n = useI18n()
  const { t, money: formatMoney } = i18n
  const timeZone = me.organization?.timezone
  const period = data.range ? `${formatDay(data.range.from)} – ${formatDay(data.range.to)}` : t('ai.customers.lastYear')
  const total = data.totalCustomers ?? data.segments.reduce((sum, s) => sum + s.count, 0)

  if (total === 0 && data.topCustomers.length === 0) {
    return (
      <PagePart id="segments">
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('ai.customers.empty', { period })}
        </p>
      </PagePart>
    )
  }

  return (
    <>
      <PagePart id="customer_summary">
        {data.narrative ? (
          <Card data-testid="customers-narrative">
            <CardHeader><PageItem id="heading">{(words) => <CardTitle><h2>{words(t('ai.insights.summary'))}</h2></CardTitle>}</PageItem></CardHeader>
            <CardContent className="flex flex-col gap-3">
              <SafeMarkdown text={data.narrative} />
              <AiByline generatedAt={data.generatedAt} />
            </CardContent>
          </Card>
        ) : !aiOn || data.narrativeStatus === 'disabled' ? (
          <AiOffNotice>{t('ai.customers.offText')}</AiOffNotice>
        ) : data.narrativeStatus === 'budget_exceeded' || data.narrativeStatus === 'unavailable' ? (
          <NarrativeMissing status={data.narrativeStatus} />
        ) : null}
      </PagePart>

      <PagePart id="segments">
        <section aria-labelledby="rfm-segments" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <PageItem id="heading">{(words) => <h2 id="rfm-segments" className="font-heading text-lg font-semibold">{words(t('ai.segments.title'))}</h2>}</PageItem>
            <PageItem id="intro"><p className="text-sm text-muted-foreground">{t('ai.segments.summary', { count: total.toLocaleString('en-US'), period })}</p></PageItem>
          </div>
          <ul className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            <InDesignOrder>
              {data.segments.map((s) => (
                <PageItem key={s.key} id={s.key}>
                  {(words, help) => (
                    <li>
                      <Card size="sm" className={cn('h-full border-l-4', SEGMENT_TONE[s.key] ?? 'border-l-border')} data-testid={`segment-${s.key}`}>
                        <CardContent className="flex h-full flex-col gap-1">
                          <h3 className="text-sm font-semibold">{words(segmentText(i18n, 'ai.segment', s.key, s.label))}</h3>
                          <p className="font-mono text-2xl font-bold">{s.count.toLocaleString('en-US')}</p>
                          {s.description && <p className="text-xs text-muted-foreground">{help(segmentText(i18n, 'ai.segmentHint', s.key, s.description))}</p>}
                          {s.monetary && <p className="text-xs text-muted-foreground">{t('ai.segments.spent', { amount: formatMoney(s.monetary, currency ?? undefined) })}</p>}
                        </CardContent>
                      </Card>
                    </li>
                  )}
                </PageItem>
              ))}
            </InDesignOrder>
          </ul>
        </section>
      </PagePart>

      <PageLayout className="grid gap-6 xl:grid-cols-3">
        <PagePart id="top_customers">
          <Card className="xl:col-span-2">
            <CardHeader>
              <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('ai.top.title'))}</h2></CardTitle>}</PageItem>
              <PageItem id="intro">{(words) => <CardDescription>{words(t('ai.top.description'))}</CardDescription>}</PageItem>
            </CardHeader>
            <CardContent>
              {data.topCustomers.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('ai.top.empty')}</p>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <NamedTable label={t('ai.top.title')}>
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col" column="customer">{t('ai.col.customer')}</TableHead>
                        <TableHead scope="col" column="segment">{t('ai.col.segment')}</TableHead>
                        <TableHead scope="col" column="orders" className="text-right">{t('ai.col.orders')}</TableHead>
                        <TableHead scope="col" column="spend" className="text-right">{t('ai.col.spend')}</TableHead>
                        <TableHead scope="col" column="last_purchase" className="hidden text-right sm:table-cell">{t('ai.col.lastPurchase')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.topCustomers.map((c) => (
                        <TableRow key={c.key}>
                          <TableCell column="customer">
                            {c.name ? <div className="font-medium">{c.name}</div> : <div className="text-muted-foreground italic">{t('ai.top.nameHidden')}</div>}
                            {c.phone_hint && <div className="font-mono text-xs text-muted-foreground" aria-label={t('ai.top.phoneEnding', { digits: c.phone_hint.replace(/\D/g, '') })}>{c.phone_hint}</div>}
                          </TableCell>
                          <TableCell column="segment"><Badge variant="outline">{segmentText(i18n, 'ai.segment', c.segment, segmentLabel(c.segment))}</Badge></TableCell>
                          <TableCell column="orders" className="text-right font-mono">{c.orders ?? '—'}</TableCell>
                          <TableCell column="spend" className="text-right font-mono tabular-nums">{formatMoney(c.spend)}</TableCell>
                          <TableCell column="last_purchase" className="hidden text-right whitespace-nowrap sm:table-cell">
                            {c.last_purchase_at ? formatDateCell(c.last_purchase_at.slice(0, 10), timeZone) : c.recency_days !== null ? t('ai.top.daysAgo', { days: String(c.recency_days) }) : '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </NamedTable>
                </div>
              )}
            </CardContent>
          </Card>
        </PagePart>

        <PagePart id="suggestions">
          <Card>
            <CardHeader>
              <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('ai.suggestions.title'))}</h2></CardTitle>}</PageItem>
              <PageItem id="intro">{(words) => <CardDescription>{words(t('ai.suggestions.description'))}</CardDescription>}</PageItem>
            </CardHeader>
            <CardContent>
              {data.suggestions.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('ai.suggestions.empty')}</p>
              ) : (
                <ul className="flex flex-col gap-3" data-testid="loyalty-suggestions">
                  {data.suggestions.map((s) => (
                    <li key={s.key} className="flex gap-2 text-sm">
                      <LightbulbIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <div className="flex flex-col gap-0.5">
                        <span>{s.text}</span>
                        {(s.segment || s.count !== null) && (
                          <span className="text-xs text-muted-foreground">
                            {s.segment ? segmentText(i18n, 'ai.segment', s.segment, segmentLabel(s.segment)) : ''}
                            {s.segment && s.count !== null ? ' · ' : ''}
                            {s.count !== null ? t('ai.suggestions.customers', { count: s.count }) : ''}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </PagePart>
      </PageLayout>
    </>
  )
}
