import { useState } from 'react'
import { EyeIcon, PercentIcon, ReceiptIcon, ShoppingBagIcon, WalletIcon, type LucideIcon } from 'lucide-react'
import { TrendChart } from '@/components/common/charts/trend-chart'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { DayRow, LandingPageRow, MarketingStats, SourceRow } from '@/features/marketing/api'
import { formatCount, formatPercent, sourceLabel, STATS_METRICS, type StatsMetric } from '@/features/marketing/marketing'
import { formatQuantity, longAxisLabel, shortAxisLabel } from '@/features/reports/format'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'

type Tile = { key: string; label: AdminMessageKey; icon: LucideIcon; value: string; currency?: string | null; detail: string; hint?: string }

/** Headline figures of the range: plain numbers with one line of context each (no colour coding). */
export function StatTiles({ stats }: { stats: MarketingStats }) {
  const { t: tr, money } = useI18n()
  const t = stats.totals
  const cancelled = t.cancelled_orders ?? 0
  const tiles: Tile[] = [
    { key: 'visits', label: 'marketing.metric.visits', icon: EyeIcon, value: formatCount(t.visits), detail: tr('marketing.stats.visitors', { count: formatCount(t.unique_visitors) }) },
    {
      key: 'orders',
      label: 'marketing.metric.orders',
      icon: ShoppingBagIcon,
      value: formatCount(t.orders),
      detail: `${tr('marketing.stats.items', { count: formatQuantity(String(t.items)) })}${cancelled > 0 ? ` · ${tr('marketing.stats.cancelled', { count: formatCount(cancelled) })}` : ''}`,
    },
    { key: 'revenue', label: 'marketing.metric.revenue', icon: WalletIcon, value: money(t.revenue), currency: stats.currency, detail: tr('marketing.stats.revenueDetail') },
    {
      key: 'conversion',
      label: 'marketing.stats.conversion',
      icon: PercentIcon,
      value: formatPercent(t.conversion_rate),
      detail: t.conversion_rate === null ? tr('marketing.stats.noVisitors') : tr('marketing.stats.per100'),
      hint: tr('marketing.stats.conversionHint'),
    },
    {
      key: 'aov',
      label: 'marketing.stats.aov',
      icon: ReceiptIcon,
      value: t.average_order_value === null ? '—' : money(t.average_order_value),
      currency: t.average_order_value === null ? null : stats.currency,
      detail: t.average_order_value === null ? tr('marketing.stats.noOrders') : tr('marketing.stats.perOrder'),
    },
  ]

  return (
    <section aria-label={tr('marketing.stats.keyFigures')}>
      <ul className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        {tiles.map((tile) => (
          <li key={tile.key}>
            <Card size="sm" className="h-full" data-testid={`stat-${tile.key}`}>
              <CardContent className="flex h-full flex-col gap-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-xs font-bold tracking-[0.08rem] text-heading uppercase" title={tile.hint}>{tr(tile.label)}</h3>
                  <tile.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </div>
                <p className="flex flex-wrap items-baseline gap-x-1.5 text-foreground">
                  {tile.currency && <span className="text-xs font-medium text-muted-foreground">{tile.currency}</span>}
                  <span className="font-mono text-xl font-bold whitespace-nowrap">{tile.value}</span>
                </p>
                <p className="text-xs text-muted-foreground">{tile.detail}</p>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  )
}

const metricValue = (row: DayRow, metric: StatsMetric) => (metric === 'revenue' ? row.revenue : row[metric])

/**
 * One measure per day on one axis: the owner switches between visits, orders and revenue
 * (different scales never share a chart). The table underneath has every figure.
 */
export function DayChart({ days, currency }: { days: DayRow[]; currency: string | null }) {
  const { t, money } = useI18n()
  const [metric, setMetric] = useState<StatsMetric>('visits')
  const labelKey = STATS_METRICS.find((m) => m.key === metric)?.label
  const label = labelKey ? t(labelKey) : metric
  const title = t('marketing.stats.byDayTitle', { metric: label })
  const format = (v: string) => (metric === 'revenue' ? money(v, currency ?? undefined) : formatCount(v))

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle><h2>{t('marketing.stats.byDay')}</h2></CardTitle>
          <CardDescription>{t('marketing.stats.byDayDescription')}</CardDescription>
        </div>
        <Tabs value={metric} onValueChange={(v) => setMetric(v as StatsMetric)}>
          <TabsList aria-label={t('marketing.stats.figureShown')}>
            {STATS_METRICS.map((m) => <TabsTrigger key={m.key} value={m.key}>{t(m.label)}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <TrendChart
          key={metric}
          title={title}
          variant="area"
          height={200}
          xHeader={t('marketing.stats.day')}
          series={[{ key: 'value', label }]}
          data={days.map((d) => ({ key: d.date, label: shortAxisLabel(d.date), longLabel: longAxisLabel(d.date), values: { value: metricValue(d, metric) } }))}
          formatValue={format}
          emptyText={t('marketing.stats.noDays')}
        />
        <details className="rounded-md border">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{t('marketing.stats.dayTable')}</summary>
          <div className="max-h-96 overflow-auto border-t">
            <Table aria-label={t('marketing.stats.figuresByDay')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('marketing.stats.day')}</TableHead>
                  <TableHead className="text-right">{t('marketing.metric.visits')}</TableHead>
                  <TableHead className="text-right">{t('marketing.stats.differentVisitors')}</TableHead>
                  <TableHead className="text-right">{t('marketing.metric.orders')}</TableHead>
                  <TableHead className="text-right">{t('marketing.metric.revenue')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {days.map((d) => (
                  <TableRow key={d.date}>
                    <TableCell className="whitespace-nowrap">{longAxisLabel(d.date)}</TableCell>
                    <TableCell className="text-right font-mono">{formatCount(d.visits)}</TableCell>
                    <TableCell className="text-right font-mono">{formatCount(d.unique_visitors)}</TableCell>
                    <TableCell className="text-right font-mono">{formatCount(d.orders)}</TableCell>
                    <TableCell className="text-right font-mono whitespace-nowrap">{money(d.revenue)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </details>
      </CardContent>
    </Card>
  )
}

export function SourcesCard({ rows }: { rows: SourceRow[] }) {
  const { t, money } = useI18n()
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>{t('marketing.stats.sources')}</h2></CardTitle>
        <CardDescription>{t('marketing.stats.sourcesDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('marketing.stats.noVisitsOrders')}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('marketing.stats.bySource')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('marketing.stats.sourceMedium')}</TableHead>
                  <TableHead className="text-right">{t('marketing.metric.visits')}</TableHead>
                  <TableHead className="text-right">{t('marketing.metric.orders')}</TableHead>
                  <TableHead className="text-right">{t('marketing.metric.revenue')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={`${r.source ?? ''}|${r.medium ?? ''}`}>
                    <TableCell className={r.source || r.medium ? 'font-medium' : 'text-muted-foreground'}>{sourceLabel(r.source, r.medium)}</TableCell>
                    <TableCell className="text-right font-mono">{formatCount(r.visits)}</TableCell>
                    <TableCell className="text-right font-mono">{formatCount(r.orders)}</TableCell>
                    <TableCell className="text-right font-mono whitespace-nowrap">{money(r.revenue)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export function LandingPagesCard({ rows }: { rows: LandingPageRow[] }) {
  const { t, money } = useI18n()
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>{t('marketing.stats.landing')}</h2></CardTitle>
        <CardDescription>{t('marketing.stats.landingDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('marketing.stats.noVisits')}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('marketing.stats.landing')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('marketing.stats.page')}</TableHead>
                  <TableHead className="text-right">{t('marketing.metric.visits')}</TableHead>
                  <TableHead className="text-right">{t('marketing.metric.orders')}</TableHead>
                  <TableHead className="text-right">{t('marketing.metric.revenue')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.path}>
                    <TableCell className="font-mono text-xs break-all">{r.path}</TableCell>
                    <TableCell className="text-right font-mono">{formatCount(r.visits)}</TableCell>
                    <TableCell className="text-right font-mono">{formatCount(r.orders)}</TableCell>
                    <TableCell className="text-right font-mono whitespace-nowrap">{money(r.revenue)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
