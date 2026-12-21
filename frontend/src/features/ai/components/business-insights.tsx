import { useId } from 'react'
import { Link } from 'react-router'
import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon, MinusIcon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { aiEnabledFor, useInsightsQuery, type InsightKpi, type InsightPeriod, type InsightSignal, type Insights } from '@/features/ai/api'
import { AiBranchSelect, AiByline, AiOffNotice, NarrativeMissing } from '@/features/ai/components/ai-states'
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
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <span id={`${id}-period`} className="text-sm leading-none font-medium">{t('ai.period')}</span>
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
        <AiBranchSelect id={`${id}-branch`} value={branchId} onChange={(branch) => setFilters({ branch: branch ?? '' })} />
      </div>

      {isPending ? (
        <LoadingState rows={6} label={t('ai.insights.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className={cn('flex flex-col gap-6 transition-opacity', isFetching && 'opacity-60')} aria-busy={isFetching}>
          <InsightsBody data={data} aiOn={data.aiEnabled ?? aiEnabledFor(me)} currency={data.facts.currency ?? me.organization?.base_currency ?? null} />
        </div>
      )}
    </div>
  )
}

function InsightsBody({ data, aiOn, currency }: { data: Insights; aiOn: boolean; currency: string | null }) {
  const me = useAuth()
  const can = useCan()
  const { t, money: formatMoney } = useI18n()
  const { facts } = data
  const money = (v: string | null) => formatMoney(v, currency ?? undefined)
  const current = rangeText(facts.range)
  const previous = rangeText(facts.previousRange)
  const shortage = facts.shortageRisk
  const slow = facts.slowMovers

  return (
    <>
      <section aria-labelledby="insights-summary">
        <h2 id="insights-summary" className="sr-only">{t('ai.insights.summary')}</h2>
        {data.narrative ? (
          <Card data-testid="insights-narrative">
            <CardHeader>
              <CardTitle><h3>{current ? t('ai.insights.summaryFor', { range: current }) : t('ai.insights.summary')}</h3></CardTitle>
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

      <section aria-labelledby="insights-kpis" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="insights-kpis" className="font-heading text-lg font-semibold">{t('ai.insights.kpis')}</h2>
          {current && <p className="text-sm text-muted-foreground">{previous ? t('ai.insights.versus', { current, previous }) : current}</p>}
        </div>
        {facts.kpis.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('ai.insights.noSales')}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-4">
            {facts.kpis.map((kpi) => <KpiTile key={kpi.key} kpi={kpi} currency={currency} />)}
          </ul>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle><h2>{t('ai.anomalies.title')}</h2></CardTitle>
            <CardDescription>{t('ai.anomalies.description')}</CardDescription>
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

        <Card>
          <CardHeader>
            <CardTitle><h2>{t('ai.signals.title')}</h2></CardTitle>
            <CardDescription>{t('ai.signals.description')}</CardDescription>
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
      </div>

      {facts.topMovers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle><h2>{t('ai.movers.title')}</h2></CardTitle>
            <CardDescription>{t('ai.movers.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('ai.movers.title')}>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">{t('ai.col.product')}</TableHead>
                    <TableHead scope="col" className="text-right">{t('ai.col.netSales')}</TableHead>
                    <TableHead scope="col" className="hidden text-right sm:table-cell">{t('ai.col.previous')}</TableHead>
                    <TableHead scope="col" className="text-right">{t('ai.col.change')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {facts.topMovers.map((m) => {
                    const change = m.change_pct ?? percentChange(m.net_sales, m.previous)
                    return (
                      <TableRow key={m.key}>
                        <TableCell className="font-medium">{m.name}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatMoney(m.net_sales)}</TableCell>
                        <TableCell className="hidden text-right font-mono tabular-nums sm:table-cell">{formatMoney(m.previous)}</TableCell>
                        <TableCell className="text-right">
                          {change === null && m.direction === 'up' ? <Badge variant="info">{t('ai.movers.new')}</Badge> : <Change change={change} />}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <div className={cn('grid gap-6', shortage && 'xl:grid-cols-2')}>
        {/* Shortage risk comes from purchasing data: the server leaves it out without purchases.view. */}
        {shortage && (
          <Card>
            <CardHeader>
              <CardTitle><h2>{t('ai.shortage.title')}</h2></CardTitle>
              <CardDescription>{t('ai.shortage.description')}</CardDescription>
              {can('purchases.view') && shortage.items.length > 0 && (
                <CardAction>
                  <Button asChild variant="outline" size="sm"><Link to="/purchasing/reorder">{t('ai.shortage.reorder')} <ArrowRightIcon data-icon="inline-end" /></Link></Button>
                </CardAction>
              )}
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {shortage.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('ai.shortage.empty')}</p>
              ) : (
                <>
                  <div className="overflow-x-auto rounded-md border">
                    <Table aria-label={t('ai.shortage.title')}>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col">{t('ai.col.product')}</TableHead>
                          <TableHead scope="col" className="text-right">{t('ai.col.cover')}</TableHead>
                          <TableHead scope="col" className="text-right">{t('ai.col.leadTime')}</TableHead>
                          <TableHead scope="col" className="hidden text-right sm:table-cell">{t('ai.col.suggestedBuy')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {shortage.items.map((r) => (
                          <TableRow key={r.key}>
                            <TableCell>
                              <div className="font-medium">{r.name}</div>
                              <div className="text-xs text-muted-foreground">{[r.sku, r.store, r.supplier].filter(Boolean).join(' · ')}</div>
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap">{r.days_of_cover !== null ? t('ai.days.short', { days: trimDecimal(roundTo(r.days_of_cover, 1)) }) : '—'}</TableCell>
                            <TableCell className="text-right whitespace-nowrap">{r.lead_time_days !== null ? t('ai.days.short', { days: String(r.lead_time_days) }) : '—'}</TableCell>
                            <TableCell className="hidden text-right font-mono sm:table-cell">{r.suggested_purchase ? formatQuantity(r.suggested_purchase) : '—'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {shortage.count > shortage.items.length && <p className="text-xs text-muted-foreground">{t('ai.shortage.showing', { shown: String(shortage.items.length), count: String(shortage.count) })}</p>}
                </>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle><h2>{t('ai.slow.title')}</h2></CardTitle>
            <CardDescription>{t('ai.slow.description', { days: String(slow.days) })}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {slow.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('ai.slow.empty', { days: String(slow.days) })}</p>
            ) : (
              <>
                <div className="overflow-x-auto rounded-md border">
                  <Table aria-label={t('ai.slow.title')}>
                    <TableHeader>
                      <TableRow>
                        <TableHead scope="col">{t('ai.col.product')}</TableHead>
                        <TableHead scope="col" className="text-right">{t('ai.col.onHand')}</TableHead>
                        {slow.items.some((r) => r.stock_value !== null) && <TableHead scope="col" className="text-right">{t('ai.col.stockValue')}</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {slow.items.map((r) => (
                        <TableRow key={r.key}>
                          <TableCell>
                            <div className="font-medium">{r.name}</div>
                            {r.variants_in_stock !== null && r.variants_in_stock > 1 && <div className="text-xs text-muted-foreground">{t('ai.slow.variants', { count: String(r.variants_in_stock) })}</div>}
                          </TableCell>
                          <TableCell className="text-right font-mono">{formatQuantity(r.on_hand)}</TableCell>
                          {slow.items.some((x) => x.stock_value !== null) && <TableCell className="text-right font-mono tabular-nums">{formatMoney(r.stock_value)}</TableCell>}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {slow.count > slow.items.length && <p className="text-xs text-muted-foreground">{t('ai.slow.showing', { shown: String(slow.items.length), count: String(slow.count) })}</p>}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {data.generatedAt && <p className="text-xs text-muted-foreground">{t('ai.insights.calculated', { date: formatDateCell(data.generatedAt, me.organization?.timezone) })}</p>}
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

function KpiTile({ kpi, currency }: { kpi: InsightKpi; currency: string | null }) {
  const { t, locale, money: formatMoney } = useI18n()
  const format = (v: string | null) => (v === null ? '—' : kpi.kind === 'money' ? formatMoney(v, currency ?? undefined) : kpi.kind === 'percent' ? formatRate(v) : formatQuantity(v))
  const change = kpi.change ?? (kpi.kind === 'percent' ? null : percentChange(kpi.value, kpi.previous))
  return (
    <li>
      <Card size="sm" className="h-full" data-testid={`insight-kpi-${kpi.key}`}>
        <CardContent className="flex h-full flex-col gap-1.5">
          <h3 className="text-xs font-bold tracking-[0.08rem] text-heading uppercase">{locale === 'en' ? kpi.label : enumLabel(t, 'ai.kpi', kpi.key, kpi.label)}</h3>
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
