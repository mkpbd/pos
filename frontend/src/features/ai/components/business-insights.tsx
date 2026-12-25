import { useId } from 'react'
import { Link } from 'react-router'
import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon, MinusIcon } from 'lucide-react'
import { InDesignOrder, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { aiEnabledFor, useInsightsQuery, type InsightKpi, type InsightPeriod, type InsightSignal, type Insights } from '@/features/ai/api'
import { AiBranchSelect, AiByline, AiOffNotice, NamedTable, NarrativeMissing } from '@/features/ai/components/ai-states'
import { SafeMarkdown } from '@/features/ai/components/safe-markdown'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { formatDay } from '@/features/promotions/report'
import { changeDirection, formatChange, formatDateCell, formatQuantity, percentChange } from '@/features/reports/format'
import { formatRate } from '@/features/supplier-performance/performance'
import { enumLabel } from '@/i18n/labels'
import type { AdminTranslate } from '@/i18n/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'
import { useUrlFilters } from '@/lib/use-url-filters'
import { cn } from '@/lib/utils'

const PERIODS: InsightPeriod[] = ['daily', 'monthly']

/** The server's figures by their keys, which a page design knows them by; written out for page-marks.test.ts. One with another key shows too. */
type KpiId = 'net_sales' | 'orders' | 'average_ticket' | 'gross_sales' | 'returns' | 'gross_profit' | 'margin'

const rangeText = (r: { from: string; to: string } | null) => (r ? (r.from === r.to ? formatDay(r.from) : `${formatDay(r.from)} – ${formatDay(r.to)}`) : null)

/** Business insights tab: deterministic facts (always), plus the AI narrative when AI is on. */
export function BusinessInsights() {
  const me = useAuth()
  const t = useT()
  const id = useId()
  // RD-02: period and branch in the URL, so Back (e.g. from reordering) shows the same view.
  const [filters, setFilters] = useUrlFilters({ period: 'daily', branch: '' }, 'insights.')
  const period: InsightPeriod = PERIODS.includes(filters.period as InsightPeriod) ? filters.period as InsightPeriod : 'daily'
  const branchId = me.branches.some((b) => b.id === filters.branch) ? filters.branch : null
  const { data, error, isPending, isFetching, refetch } = useInsightsQuery(period, branchId)

  return (
    <PageLayout className="flex flex-col gap-6">
      <PagePart id="insight_filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="period">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <span id={`${id}-period`} className="text-sm leading-none font-medium">{words(t('ai.period'))}</span>
                <div role="group" aria-labelledby={`${id}-period`} className="inline-flex rounded-lg bg-muted p-[3px]">
                  {PERIODS.map((p) => (
                    <Button
                      key={p}
                      type="button"
                      size="sm"
                      variant={period === p ? 'default' : 'ghost'}
                      aria-pressed={period === p}
                      title={t(`ai.period.${p}.hint`)}
                      onClick={() => setFilters({ period: p })}
                    >
                      {t(`ai.period.${p}`)}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </PageItem>
          <PageItem id="branch">{(words) => <AiBranchSelect id={`${id}-branch`} label={words(t('ai.branch'))} value={branchId} onChange={(branch) => setFilters({ branch: branch ?? '' })} />}</PageItem>
        </PageItems>
      </PagePart>

      {isPending ? (
        <PagePart id="figures"><LoadingState rows={6} label={t('ai.insights.loading')} /></PagePart>
      ) : error ? (
        <PagePart id="figures"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>
      ) : (
        <PageLayout className={cn('flex flex-col gap-6 transition-opacity', isFetching && 'opacity-60')} aria-busy={isFetching}>
          <InsightsBody data={data} aiOn={data.aiEnabled ?? aiEnabledFor(me)} currency={data.facts.currency ?? me.organization?.base_currency ?? null} />
        </PageLayout>
      )}
    </PageLayout>
  )
}

function InsightsBody({ data, aiOn, currency }: { data: Insights; aiOn: boolean; currency: string | null }) {
  const me = useAuth()
  const can = useCan()
  const { t, locale, money: formatMoney } = useI18n()
  const { facts } = data
  const money = (v: string | null) => formatMoney(v, currency ?? undefined)
  const current = rangeText(facts.range)
  const previous = rangeText(facts.previousRange)
  const shortage = facts.shortageRisk
  const slow = facts.slowMovers

  return (
    <>
      <PagePart id="summary">
        <section aria-labelledby="insights-summary">
          <h2 id="insights-summary" className="sr-only">{t('ai.insights.summary')}</h2>
          {data.narrative ? (
            <Card data-testid="insights-narrative">
              <CardHeader>
                <PageItem id="heading"><CardTitle><h3>{current ? t('ai.insights.summaryFor', { range: current }) : t('ai.insights.summary')}</h3></CardTitle></PageItem>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <SafeMarkdown text={data.narrative} />
                <AiByline generatedAt={data.generatedAt} />
              </CardContent>
            </Card>
          ) : !aiOn || data.narrativeStatus === 'disabled' ? (
            <AiOffNotice />
          ) : (
            <NarrativeMissing status={data.narrativeStatus} />
          )}
        </section>
      </PagePart>

      <PagePart id="figures">
        <section aria-labelledby="insights-kpis" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <PageItem id="heading">{(words) => <h2 id="insights-kpis" className="font-heading text-lg font-semibold">{words(t('ai.insights.kpis'))}</h2>}</PageItem>
            {current && <PageItem id="range"><p className="text-sm text-muted-foreground">{previous ? t('ai.insights.versus', { current, previous }) : current}</p></PageItem>}
          </div>
          {facts.kpis.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('ai.insights.noSales')}</p>
          ) : (
            <ul className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-4">
              <InDesignOrder>
                {facts.kpis.map((kpi) => (
                  <PageItem key={kpi.key} id={kpi.key as KpiId}>
                    {(words) => <KpiTile kpi={kpi} label={words(locale === 'en' ? kpi.label : enumLabel(t, 'ai.kpi', kpi.key, kpi.label))} currency={currency} />}
                  </PageItem>
                ))}
              </InDesignOrder>
            </ul>
          )}
        </section>
      </PagePart>

      <PageLayout className="grid gap-6 lg:grid-cols-2">
        <PagePart id="unusual_days">
          <Card>
            <CardHeader>
              <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('ai.anomalies.title'))}</h2></CardTitle>}</PageItem>
              <PageItem id="intro">{(words) => <CardDescription>{words(t('ai.anomalies.description'))}</CardDescription>}</PageItem>
            </CardHeader>
            <CardContent>
              {facts.anomalies.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('ai.anomalies.empty')}</p>
              ) : (
                <ul className="flex flex-col gap-2" data-testid="insights-anomalies">
                  {facts.anomalies.map((a) => (
                    <li key={a.date} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                      <div className="flex flex-col">
                        <span className="font-medium">{formatDay(a.date)}</span>
                        <span className="text-xs text-muted-foreground">
                          {t('ai.anomalies.netSales', { amount: money(a.net_sales) })}{a.mean ? t('ai.anomalies.typical', { amount: money(a.mean) }) : ''}{a.z_score ? ` · z = ${trimDecimal(roundTo(a.z_score, 1))}` : ''}
                        </span>
                      </div>
                      <Badge variant={a.direction === 'high' ? 'success' : 'warning'}>{a.direction === 'high' ? t('ai.anomalies.high') : t('ai.anomalies.low')}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </PagePart>

        <PagePart id="margins">
          <Card>
            <CardHeader>
              <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('ai.signals.title'))}</h2></CardTitle>}</PageItem>
              <PageItem id="intro">{(words) => <CardDescription>{words(t('ai.signals.description'))}</CardDescription>}</PageItem>
            </CardHeader>
            <CardContent>
              {facts.signals.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('ai.signals.empty')}</p>
              ) : (
                <ul className="flex flex-col gap-2" data-testid="insights-signals">
                  {facts.signals.map((s) => (
                    <li key={s.key} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                      <div className="flex flex-col">
                        <span className="font-medium">{signalLabel(t, s)}</span>
                        <span className="text-xs text-muted-foreground">
                          {s.kind === 'margin' ? t('ai.signals.margin') : t('ai.signals.returnRate')} {formatRate(s.value)}{s.previous ? t('ai.signals.was', { value: formatRate(s.previous) }) : ''}
                          {s.amount ? t('ai.signals.returned', { amount: money(s.amount) }) : ''}
                        </span>
                      </div>
                      <Badge variant="warning">{s.kind === 'margin' ? t('ai.signals.marginDrop') : t('ai.signals.returnSpike')}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </PagePart>
      </PageLayout>

      {facts.topMovers.length > 0 && (
        <PagePart id="movers">
          <Card>
            <CardHeader>
              <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('ai.movers.title'))}</h2></CardTitle>}</PageItem>
              <PageItem id="intro">{(words) => <CardDescription>{words(t('ai.movers.description'))}</CardDescription>}</PageItem>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <NamedTable label={t('ai.movers.title')}>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col" column="product">{t('ai.col.product')}</TableHead>
                      <TableHead scope="col" column="net_sales" className="text-right">{t('ai.col.netSales')}</TableHead>
                      <TableHead scope="col" column="previous" className="hidden text-right sm:table-cell">{t('ai.col.previous')}</TableHead>
                      <TableHead scope="col" column="change" className="text-right">{t('ai.col.change')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {facts.topMovers.map((m) => {
                      const change = m.change_pct ?? percentChange(m.net_sales, m.previous)
                      return (
                        <TableRow key={m.key}>
                          <TableCell column="product" className="font-medium">{m.name}</TableCell>
                          <TableCell column="net_sales" className="text-right font-mono tabular-nums">{formatMoney(m.net_sales)}</TableCell>
                          <TableCell column="previous" className="hidden text-right font-mono tabular-nums sm:table-cell">{formatMoney(m.previous)}</TableCell>
                          <TableCell column="change" className="text-right">
                            {change === null && m.direction === 'up' ? <Badge variant="info">{t('ai.movers.new')}</Badge> : <Change change={change} />}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </NamedTable>
              </div>
            </CardContent>
          </Card>
        </PagePart>
      )}

      <PageLayout className={cn('grid gap-6', shortage && 'xl:grid-cols-2')}>
        {/* Shortage risk comes from purchasing data: the server leaves it out without purchases.view. */}
        {shortage && (
          <PagePart id="shortage">
            <Card>
              <CardHeader>
                <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('ai.shortage.title'))}</h2></CardTitle>}</PageItem>
                <PageItem id="intro">{(words) => <CardDescription>{words(t('ai.shortage.description'))}</CardDescription>}</PageItem>
                {can('purchases.view') && shortage.items.length > 0 && (
                  <PageItem id="reorder">
                    {(words) => (
                      <CardAction>
                        <Button asChild variant="outline" size="sm"><Link to="/purchasing/reorder">{words(t('ai.shortage.reorder'))} <ArrowRightIcon data-icon="inline-end" /></Link></Button>
                      </CardAction>
                    )}
                  </PageItem>
                )}
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {shortage.items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('ai.shortage.empty')}</p>
                ) : (
                  <>
                    <div className="overflow-x-auto rounded-md border">
                      <NamedTable label={t('ai.shortage.title')}>
                        <TableHeader>
                          <TableRow>
                            <TableHead scope="col" column="product">{t('ai.col.product')}</TableHead>
                            <TableHead scope="col" column="cover" className="text-right">{t('ai.col.cover')}</TableHead>
                            <TableHead scope="col" column="lead_time" className="text-right">{t('ai.col.leadTime')}</TableHead>
                            <TableHead scope="col" column="suggested_buy" className="hidden text-right sm:table-cell">{t('ai.col.suggestedBuy')}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {shortage.items.map((r) => (
                            <TableRow key={r.key}>
                              <TableCell column="product">
                                <div className="font-medium">{r.name}</div>
                                <div className="text-xs text-muted-foreground">{[r.sku, r.store, r.supplier].filter(Boolean).join(' · ')}</div>
                              </TableCell>
                              <TableCell column="cover" className="text-right whitespace-nowrap">{r.days_of_cover !== null ? t('ai.days.short', { days: trimDecimal(roundTo(r.days_of_cover, 1)) }) : '—'}</TableCell>
                              <TableCell column="lead_time" className="text-right whitespace-nowrap">{r.lead_time_days !== null ? t('ai.days.short', { days: String(r.lead_time_days) }) : '—'}</TableCell>
                              <TableCell column="suggested_buy" className="hidden text-right font-mono sm:table-cell">{r.suggested_purchase ? formatQuantity(r.suggested_purchase) : '—'}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </NamedTable>
                    </div>
                    {shortage.count > shortage.items.length && <p className="text-xs text-muted-foreground">{t('ai.shortage.showing', { shown: String(shortage.items.length), count: String(shortage.count) })}</p>}
                  </>
                )}
              </CardContent>
            </Card>
          </PagePart>
        )}

        <PagePart id="slow_movers">
          <Card>
            <CardHeader>
              <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('ai.slow.title'))}</h2></CardTitle>}</PageItem>
              <PageItem id="intro"><CardDescription>{t('ai.slow.description', { days: String(slow.days) })}</CardDescription></PageItem>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {slow.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('ai.slow.empty', { days: String(slow.days) })}</p>
              ) : (
                <>
                  <div className="overflow-x-auto rounded-md border">
                    <NamedTable label={t('ai.slow.title')}>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col" column="product">{t('ai.col.product')}</TableHead>
                          <TableHead scope="col" column="on_hand" className="text-right">{t('ai.col.onHand')}</TableHead>
                          {slow.items.some((r) => r.stock_value !== null) && <TableHead scope="col" column="stock_value" className="text-right">{t('ai.col.stockValue')}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {slow.items.map((r) => (
                          <TableRow key={r.key}>
                            <TableCell column="product">
                              <div className="font-medium">{r.name}</div>
                              {r.variants_in_stock !== null && r.variants_in_stock > 1 && <div className="text-xs text-muted-foreground">{t('ai.slow.variants', { count: String(r.variants_in_stock) })}</div>}
                            </TableCell>
                            <TableCell column="on_hand" className="text-right font-mono">{formatQuantity(r.on_hand)}</TableCell>
                            {slow.items.some((x) => x.stock_value !== null) && <TableCell column="stock_value" className="text-right font-mono tabular-nums">{formatMoney(r.stock_value)}</TableCell>}
                          </TableRow>
                        ))}
                      </TableBody>
                    </NamedTable>
                  </div>
                  {slow.count > slow.items.length && <p className="text-xs text-muted-foreground">{t('ai.slow.showing', { shown: String(slow.items.length), count: String(slow.count) })}</p>}
                </>
              )}
            </CardContent>
          </Card>
        </PagePart>
      </PageLayout>

      {data.generatedAt && <PagePart id="calculated"><p className="text-xs text-muted-foreground">{t('ai.insights.calculated', { date: formatDateCell(data.generatedAt, me.organization?.timezone) })}</p></PagePart>}
    </>
  )
}

/** A margin / returns signal in the current language (`label` is the normalizer's English). */
function signalLabel(t: AdminTranslate, s: InsightSignal): string {
  if (s.kind === 'returns') return t('ai.signals.returnsJumped')
  return s.points ? t('ai.signals.marginFellBy', { points: s.points }) : t('ai.signals.marginFell')
}

/** Rounds a decimal string to `places` (half away from zero) without floats. */
function roundTo(value: string, places: number): string {
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(value.trim())
  if (!match) return value
  const [, sign = '', integer = '0', fraction = ''] = match
  const digits = BigInt(integer + (fraction + '0'.repeat(places + 1)).slice(0, places + 1))
  const rounded = (digits + 5n) / 10n
  const text = rounded.toString().padStart(places + 1, '0')
  const out = places > 0 ? `${text.slice(0, -places)}.${text.slice(-places)}` : text
  return `${sign}${out}`
}

function Change({ change, inverse = false }: { change: string | null; inverse?: boolean }) {
  const direction = changeDirection(change)
  if (direction === null) return <span className="text-muted-foreground">—</span>
  const good = direction === 'flat' ? null : (direction === 'up') !== inverse
  const Icon = direction === 'up' ? ArrowUpRightIcon : direction === 'down' ? ArrowDownRightIcon : MinusIcon
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs font-semibold', good === true && 'text-success-soft-foreground', good === false && 'text-destructive-soft-foreground')}>
      <Icon className="size-3.5" aria-hidden />
      {formatChange(change)}
    </span>
  )
}

function KpiTile({ kpi, label, currency }: { kpi: InsightKpi; label: string; currency: string | null }) {
  const { t, money: formatMoney } = useI18n()
  const format = (v: string | null) => (v === null ? '—' : kpi.kind === 'money' ? formatMoney(v, currency ?? undefined) : kpi.kind === 'percent' ? formatRate(v) : formatQuantity(v))
  const change = kpi.change ?? (kpi.kind === 'percent' ? null : percentChange(kpi.value, kpi.previous))
  return (
    <li>
      <Card size="sm" className="h-full" data-testid={`insight-kpi-${kpi.key}`}>
        <CardContent className="flex h-full flex-col gap-1.5">
          <h3 className="text-xs font-bold tracking-[0.08rem] text-heading uppercase">{label}</h3>
          <p className="font-mono text-xl font-bold">{format(kpi.value)}</p>
          <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            {change !== null && <Change change={change} inverse={kpi.inverse} />}
            <span>{kpi.previous !== null ? t(change !== null ? 'ai.kpi.vs' : 'ai.kpi.previous', { value: format(kpi.previous) }) : t('ai.kpi.noPrevious')}</span>
          </p>
        </CardContent>
      </Card>
    </li>
  )
}
