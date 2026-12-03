import { useState } from 'react'
import { Link } from 'react-router'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { useSupplierPerformanceQuery, type PerformanceMetrics } from '@/features/supplier-performance/api'
import { PerformanceFilters, type FilterValues } from '@/features/supplier-performance/components/performance-filters'
import { ScoreBadge } from '@/features/supplier-performance/components/score-badge'
import { defaultPerformanceRange, formatDays, formatMonth, formatPriceChange, formatRate } from '@/features/supplier-performance/performance'
import { rejectionReasonLabel } from '@/features/purchasing/quality'
import { useI18n } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'

function Kpi({ label, value, help, testId }: { label: string; value: string; help: string; testId?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <dt className="text-xs text-muted-foreground" title={help}>{label}</dt>
      <dd className="mt-1 font-mono text-xl font-semibold" data-testid={testId}>{value}</dd>
    </div>
  )
}

function KpiCards({ metrics, currency }: { metrics: PerformanceMetrics; currency?: string }) {
  const { t, money } = useI18n()
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label={t('supplierPerformance.kpis')}>
      <div className="rounded-lg border p-3">
        <dt className="text-xs text-muted-foreground" title={t('supplierPerformance.help.score')}>{t('supplierPerformance.col.score')}</dt>
        <dd className="mt-1"><ScoreBadge score={metrics.score} /></dd>
      </div>
      <Kpi label={t('supplierPerformance.kpi.onTime')} value={formatRate(metrics.on_time_rate)} help={t('supplierPerformance.help.on_time_rate')} testId="kpi-on-time" />
      <Kpi label={t('supplierPerformance.kpi.fill')} value={formatRate(metrics.fill_rate)} help={t('supplierPerformance.help.fill_rate')} testId="kpi-fill" />
      <Kpi label={t('supplierPerformance.kpi.lead')} value={formatDays(metrics.avg_lead_days)} help={t('supplierPerformance.help.avg_lead_days')} />
      <Kpi label={t('supplierPerformance.kpi.returns')} value={formatRate(metrics.return_rate)} help={t('supplierPerformance.help.return_rate')} />
      <Kpi label={t('supplierPerformance.kpi.quality')} value={formatRate(metrics.quality_rate)} help={t('supplierPerformance.help.quality_rate')} testId="kpi-quality" />
      <Kpi label={t('supplierPerformance.kpi.price')} value={formatPriceChange(metrics.price_change_pct)} help={t('supplierPerformance.help.price_change_pct')} />
      <Kpi label={t('supplierPerformance.kpi.quote')} value={`${formatRate(metrics.quote_response_rate)}${metrics.quotes_won ? t('supplierPerformance.kpi.won', { count: metrics.quotes_won }) : ''}`} help={t('supplierPerformance.help.quote_response_rate')} />
      <Kpi label={t('supplierPerformance.kpi.spend', { count: metrics.orders })} value={money(metrics.spend, currency)} help={t('supplierPerformance.help.spend')} testId="kpi-spend" />
    </dl>
  )
}

/** Supplier page → Performance: KPI cards for the period, a 12-month trend and late or short deliveries. */
export function SupplierPerformanceTab({ supplierId }: { supplierId: string }) {
  const me = useAuth()
  const { t, money, locale } = useI18n()
  const [filters, setFilters] = useState<FilterValues>(() => ({ ...defaultPerformanceRange(me.organization?.timezone), branch_id: '' }))
  const { data, error, isPending, refetch } = useSupplierPerformanceQuery(supplierId, filters)
  const currency = data?.currency ?? me.organization?.base_currency

  return (
    <div className="flex flex-col gap-6">
      <PerformanceFilters value={filters} onChange={setFilters} />
      {isPending ? (
        <LoadingState rows={4} label={t('supplierPerformance.tab.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <>
          <KpiCards metrics={data.metrics} currency={currency} />
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{t('supplierPerformance.trend.title')}</CardTitle>
                <CardDescription>{t('supplierPerformance.trend.description')}</CardDescription>
              </CardHeader>
              <CardContent>
                {data.trend.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('supplierPerformance.trend.empty')}</p>
                ) : (
                  <div className="overflow-x-auto rounded-md border">
                    <Table aria-label={t('supplierPerformance.trend.table')}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('supplierPerformance.trend.month')}</TableHead>
                          <TableHead className="hidden text-right sm:table-cell">{t('supplierPerformance.col.orders')}</TableHead>
                          <TableHead className="text-right">{t('supplierPerformance.col.spend')}</TableHead>
                          <TableHead className="text-right">{t('supplierPerformance.col.on_time_rate')}</TableHead>
                          <TableHead className="text-right">{t('supplierPerformance.col.fill_rate')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.trend.map((m) => (
                          <TableRow key={m.month}>
                            <TableCell className="text-sm">{formatMonth(m.month, locale === 'bn')}</TableCell>
                            <TableCell className="hidden text-right font-mono sm:table-cell">{m.orders ?? '—'}</TableCell>
                            <TableCell className="text-right font-mono">{money(m.spend)}</TableCell>
                            <TableCell className="text-right font-mono">{formatRate(m.on_time_rate)}</TableCell>
                            <TableCell className="text-right font-mono">{formatRate(m.fill_rate)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t('supplierPerformance.problems.title')}</CardTitle>
                <CardDescription>{t('supplierPerformance.problems.description')}</CardDescription>
              </CardHeader>
              <CardContent>
                {data.problem_deliveries.length === 0 ? (
                  <EmptyState title={t('supplierPerformance.problems.empty')} />
                ) : (
                  <div className="overflow-x-auto rounded-md border">
                    <Table aria-label={t('supplierPerformance.problems.title')}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('supplierPerformance.problems.order')}</TableHead>
                          <TableHead className="hidden sm:table-cell">{t('supplierPerformance.problems.expected')}</TableHead>
                          <TableHead>{t('supplierPerformance.problems.received')}</TableHead>
                          <TableHead className="text-right">{t('supplierPerformance.problems.late')}</TableHead>
                          <TableHead className="text-right">{t('supplierPerformance.problems.short')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.problem_deliveries.map((d) => (
                          <TableRow key={d.purchase_order.id}>
                            <TableCell><Link to={`/purchasing/orders/${d.purchase_order.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{d.purchase_order.number}</Link></TableCell>
                            <TableCell className="hidden text-sm sm:table-cell">{d.expected_date ?? '—'}</TableCell>
                            <TableCell className="text-sm">{d.received_date ?? t('supplierPerformance.problems.notYet')}</TableCell>
                            <TableCell className="text-right font-mono">{d.days_late ? t('supplierPerformance.problems.daysLate', { days: String(d.days_late) }) : '—'}</TableCell>
                            <TableCell className="text-right font-mono">{d.short_quantity && !/^0*(\.0*)?$/.test(d.short_quantity) ? trimDecimal(d.short_quantity) : '—'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t('supplierPerformance.rejections.title')}</CardTitle>
              <CardDescription>{t('supplierPerformance.rejections.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              {data.rejections.length === 0 ? (
                <EmptyState title={t('supplierPerformance.rejections.empty')} />
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <Table aria-label={t('supplierPerformance.rejections.title')}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('supplierPerformance.rejections.receipt')}</TableHead>
                        <TableHead className="hidden sm:table-cell">{t('supplierPerformance.rejections.date')}</TableHead>
                        <TableHead>{t('supplierPerformance.rejections.product')}</TableHead>
                        <TableHead className="text-right">{t('supplierPerformance.rejections.rejected')}</TableHead>
                        <TableHead>{t('supplierPerformance.rejections.reason')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.rejections.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell>{r.goods_receipt ? <Link to={`/purchasing/receipts/${r.goods_receipt.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{r.goods_receipt.number}</Link> : '—'}</TableCell>
                          <TableCell className="hidden text-sm sm:table-cell">{r.date ?? '—'}</TableCell>
                          <TableCell className="text-sm">{r.product}</TableCell>
                          <TableCell className="text-right font-mono">{trimDecimal(r.rejected_quantity)}{r.delivered_quantity && <span className="text-xs text-muted-foreground">{t('supplierPerformance.rejections.of', { quantity: trimDecimal(r.delivered_quantity) })}</span>}</TableCell>
                          <TableCell className="text-sm">{rejectionReasonLabel(r.reason)}{r.note && <div className="text-xs text-muted-foreground">{r.note}</div>}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
