import type { ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon, BanknoteIcon, InfoIcon, MinusIcon, PackageXIcon, ReceiptTextIcon, ShoppingBagIcon, TrendingUpIcon, Undo2Icon, WalletIcon, type LucideIcon } from 'lucide-react'
import { BarChart } from '@/components/common/charts/bar-chart'
import { SERIES_COLORS } from '@/components/common/charts/chart-utils'
import { TrendChart } from '@/components/common/charts/trend-chart'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { useItemWords } from '@/components/common/page-part-context'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useDashboardQuery, type Dashboard, type Kpi, type KpiKey } from '@/features/dashboard/api'
import { formatDay } from '@/features/promotions/report'
import { DateRangeFilter } from '@/features/reports/components/date-range-filter'
import { changeDirection, formatChange, formatDateCell, formatQuantity, longAxisLabel, percentChange, shortAxisLabel } from '@/features/reports/format'
import { presetRange, type DatePreset } from '@/features/reports/params'
import { enumLabel } from '@/i18n/labels'
import { useI18n, useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

const DASHBOARD_PRESETS: readonly DatePreset[] = ['today', 'yesterday', 'this_week', 'last_30_days', 'this_month', 'last_month', 'this_year']
const ALL = '__all__'

/** Label and hint: `dashboard.kpi.<key>` and `dashboard.kpi.<key>.hint`. */
type KpiSpec = { key: KpiKey; icon: LucideIcon; kind: 'money' | 'count'; /** An increase is bad news (returns). */ inverse?: boolean; cost?: boolean }

const KPIS: KpiSpec[] = [
  { key: 'total_sales', icon: BanknoteIcon, kind: 'money' },
  { key: 'today_revenue', icon: WalletIcon, kind: 'money' },
  { key: 'orders_count', icon: ReceiptTextIcon, kind: 'count' },
  { key: 'gross_profit', icon: TrendingUpIcon, kind: 'money', cost: true },
  { key: 'average_ticket', icon: ShoppingBagIcon, kind: 'money' },
  { key: 'returns_amount', icon: Undo2Icon, kind: 'money', inverse: true },
]

const rangeText = (r: { from: string; to: string } | null) => (r ? (r.from === r.to ? formatDay(r.from) : `${formatDay(r.from)} – ${formatDay(r.to)}`) : null)

/** / (for roles with dashboard.view) and /dashboard — the organization's day and period at a glance. */
export function DashboardPage() {
  const me = useAuth()
  const can = useCan()
  const t = useT()
  const timeZone = me.organization?.timezone
  const [search, setSearch] = useSearchParams()
  const fallback = presetRange('last_30_days', timeZone)
  const from = search.get('date_from') || fallback.from
  const to = search.get('date_to') || fallback.to
  const branchId = search.get('branch_id') ?? ''
  const query = { date_from: from, date_to: to, ...(branchId ? { branch_id: branchId } : {}) }
  const { data, error, isPending, isFetching, refetch } = useDashboardQuery(query)

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(search)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setSearch(next, { replace: true })
  }
  const canReports = can('reports.view') || can('reports.financial')
  const branchName = branchId ? me.branches.find((b) => b.id === branchId)?.name : null

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('dashboard.title')}
        description={branchName ? t('dashboard.description.branch', { branch: branchName }) : me.branches.length > 1 ? t('dashboard.description.branches') : t('dashboard.description.glance')}
        actions={canReports ? <PageItem id="reports">{(words) => <Button asChild variant="outline"><Link to="/reports">{words(t('dashboard.allReports'))} <ArrowRightIcon data-icon="inline-end" /></Link></Button>}</PageItem> : undefined}
      />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3" role="group" aria-label={t('dashboard.filters')}>
          <PageItem id="dates">
            <DateRangeFilter key={`${from}|${to}`} idPrefix="dashboard" from={from} to={to} timeZone={timeZone} presets={DASHBOARD_PRESETS} onChange={(r) => update({ date_from: r.from, date_to: r.to })} />
          </PageItem>
          {me.branches.length > 1 && (
            <PageItem id="branch">
              {(words) => (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="dashboard-branch">{words(t('dashboard.branch'))}</Label>
                  <Select value={branchId || ALL} onValueChange={(v) => update({ branch_id: v === ALL ? null : v })}>
                    <SelectTrigger id="dashboard-branch" className="w-48"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>{t('dashboard.allBranches')}</SelectItem>
                      {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </PageItem>
          )}
        </PageItems>
      </PagePart>

      {isPending ? (
        <PagePart id="figures"><LoadingState rows={6} label={t('dashboard.loading')} /></PagePart>
      ) : error ? (
        <PagePart id="figures"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>
      ) : (
        <PageLayout className={cn('flex flex-col gap-6 transition-opacity', isFetching && 'opacity-60')} aria-busy={isFetching}>
          <DashboardBody data={data} currency={data.currency ?? me.organization?.base_currency ?? null} reportQuery={new URLSearchParams(query).toString()} />
        </PageLayout>
      )}
    </div>
  )
}

/** `reportQuery`: the dashboard's period and branch, for links into a report (UX-RD-02). */
function DashboardBody({ data, currency, reportQuery }: { data: Dashboard; currency: string | null; reportQuery: string }) {
  const can = useCan()
  const { t, locale, money: formatMoney } = useI18n()
  const canCost = can('products.view_cost')
  const kpis = KPIS.filter((k) => {
    const kpi = data.kpis[k.key]
    if (!kpi) return false
    return !k.cost || (canCost && kpi.value !== null)
  })
  const previous = rangeText(data.previousRange)
  const money = (v: string) => formatMoney(v, currency ?? undefined)
  const hasSplit = data.trend.some((p) => p.pos !== null || p.online !== null)

  return (
    <>
      <PagePart id="figures">
        <section aria-label={t('dashboard.keyFigures')}>
          <ul className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-3 2xl:grid-cols-6">
            <InDesignOrder>
              {kpis.map((spec) => {
                const today = spec.key === 'today_revenue'
                const previousLabel = today ? t('dashboard.kpi.yesterday') : previous ? t('dashboard.kpi.previousRange', { range: previous }) : t('dashboard.kpi.previous')
                return (
                  <PageItem key={spec.key} id={spec.key}>
                    {(words, help) => (
                      <KpiCard
                        spec={spec}
                        label={words(t(`dashboard.kpi.${spec.key}`))}
                        hint={help(t(`dashboard.kpi.${spec.key}.hint`))}
                        kpi={data.kpis[spec.key] as Kpi}
                        currency={currency}
                        previousLabel={previousLabel}
                        versus={today ? t('dashboard.kpi.vsYesterday') : t('dashboard.kpi.vsPrevious')}
                      />
                    )}
                  </PageItem>
                )
              })}
            </InDesignOrder>
          </ul>
        </section>
      </PagePart>

      <PageLayout className="grid gap-6 lg:grid-cols-3">
        <PagePart id="trend">
          <Card className="lg:col-span-2">
            <CardHeader>
              <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('dashboard.trend.title'))}</h2></CardTitle>}</PageItem>
              {/* Both channels come for every day, so the first text is the usual one: it takes a design's words. */}
              <PageItem id="intro">{(words) => <CardDescription>{hasSplit ? words(t('dashboard.trend.split')) : t('dashboard.trend.plain')}</CardDescription>}</PageItem>
            </CardHeader>
            <CardContent>
              <TrendChart
                title={t('dashboard.trend.chart')}
                variant="area"
                stacked={hasSplit}
                data={data.trend.map((p) => ({ key: p.date, label: shortAxisLabel(p.date), longLabel: longAxisLabel(p.date), values: { pos: p.pos, online: p.online, net_sales: p.net_sales, orders: p.orders } }))}
                series={hasSplit ? [{ key: 'pos', label: t('dashboard.channel.pos') }, { key: 'online', label: t('dashboard.channel.online') }] : [{ key: 'net_sales', label: t('dashboard.netSales') }]}
                total={hasSplit ? { key: 'net_sales', label: t('dashboard.netSales') } : undefined}
                formatValue={money}
                emptyText={t('dashboard.noSales')}
              />
            </CardContent>
          </Card>
        </PagePart>
        <PageLayout className="flex flex-col gap-6">
          <PagePart id="channels">
            <Card>
              <CardHeader>
                <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('dashboard.channel.title'))}</h2></CardTitle>}</PageItem>
              </CardHeader>
              <CardContent>
                <BarChart
                  title={t('dashboard.channel.chart')}
                  categoryHeader={t('dashboard.channel.header')}
                  valueHeader={t('dashboard.netSales')}
                  formatValue={money}
                  data={data.byChannel.map((c, i) => ({
                    key: c.channel,
                    label: locale === 'en' ? c.label : enumLabel(t, 'dashboard.channel', c.channel, c.label),
                    value: c.net_sales,
                    color: c.channel === 'pos' ? SERIES_COLORS[0] : c.channel === 'online' ? SERIES_COLORS[1] : SERIES_COLORS[i % SERIES_COLORS.length],
                    details: c.orders !== null ? [{ label: t('dashboard.orders'), value: c.orders.toLocaleString('en-US') }] : undefined,
                  }))}
                  emptyText={t('dashboard.noSales')}
                />
              </CardContent>
            </Card>
          </PagePart>
          {data.byBranch && data.byBranch.length > 1 && (
            <PagePart id="branches">
              <Card>
                <CardHeader>
                  <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('dashboard.byBranch.title'))}</h2></CardTitle>}</PageItem>
                </CardHeader>
                <CardContent>
                  <BarChart
                    title={t('dashboard.byBranch.chart')}
                    categoryHeader={t('dashboard.branch')}
                    valueHeader={t('dashboard.netSales')}
                    formatValue={money}
                    data={data.byBranch.map((b) => ({ key: b.id, label: b.name, value: b.net_sales, details: b.orders !== null ? [{ label: t('dashboard.orders'), value: b.orders.toLocaleString('en-US') }] : undefined }))}
                  />
                </CardContent>
              </Card>
            </PagePart>
          )}
        </PageLayout>
      </PageLayout>

      <PageLayout className="grid gap-6 lg:grid-cols-3">
        <PagePart id="top_products"><TopProductsCard data={data} money={money} reportQuery={reportQuery} /></PagePart>
        <PagePart id="low_stock"><LowStockCard data={data} /></PagePart>
        <PagePart id="recent"><RecentCard data={data} currency={currency} /></PagePart>
      </PageLayout>
    </>
  )
}

function KpiCard({ spec, label, hint, kpi, currency, previousLabel, versus }: { spec: KpiSpec; label: string; hint: ReactNode; kpi: Kpi; currency: string | null; previousLabel: string; versus: string }) {
  const { t, money: formatMoney } = useI18n()
  const format = (v: string | null) => (spec.kind === 'money' ? formatMoney(v, currency ?? undefined) : v === null ? '—' : formatQuantity(v))
  const figure = spec.kind === 'money' ? formatMoney(kpi.value) : format(kpi.value)
  const change = kpi.change ?? percentChange(kpi.value, kpi.previous)
  const direction = changeDirection(change)
  const good = direction === 'flat' || direction === null ? null : (direction === 'up') !== !!spec.inverse
  const Icon = direction === 'up' ? ArrowUpRightIcon : direction === 'down' ? ArrowDownRightIcon : MinusIcon
  const previous = kpi.previous !== null ? t('dashboard.kpi.then', { figure: format(kpi.previous), label: previousLabel }) : null

  return (
    <li>
      <Card size="sm" className="h-full" data-testid={`kpi-${spec.key}`}>
        <CardContent className="flex h-full flex-col gap-1.5">
          <div className="flex items-start justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1">
              <h3 className="text-xs font-bold tracking-[0.08rem] text-heading uppercase" title={typeof hint === 'string' ? hint : undefined}>{label}</h3>
              {/* UX-RD-04: the definition by tap or keyboard, not only on mouse hover. */}
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className="rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label={t('dashboard.kpi.about', { figure: label })}>
                    <InfoIcon className="size-3.5" aria-hidden />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-64 text-sm" data-testid={`kpi-hint-${spec.key}`}>{hint}</PopoverContent>
              </Popover>
            </span>
            <spec.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </div>
          <p className="flex flex-wrap items-baseline gap-x-1.5 text-foreground" aria-label={format(kpi.value)}>
            {spec.kind === 'money' && currency && kpi.value !== null && <span className="text-xs font-medium text-muted-foreground" aria-hidden>{currency}</span>}{' '}
            <span className="font-mono text-xl font-bold whitespace-nowrap" aria-hidden>{figure}</span>
          </p>
          {change !== null ? (
            <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              <span className={cn('inline-flex items-center gap-0.5 font-semibold', good === true && 'text-success-soft-foreground', good === false && 'text-destructive-soft-foreground')}>
                <Icon className="size-3.5" aria-hidden />
                {formatChange(change)}
              </span>
              <span>{versus}</span>
              {previous && <span className="sr-only">({previous})</span>}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">{previous ?? t('dashboard.kpi.noEarlier')}</p>
          )}
        </CardContent>
      </Card>
    </li>
  )
}

function TopProductsCard({ data, money, reportQuery }: { data: Dashboard; money: (v: string) => string; reportQuery: string }) {
  const can = useCan()
  const t = useT()
  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('dashboard.top.title'))}</h2></CardTitle>}</PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('dashboard.top.description'))}</CardDescription>}</PageItem>
        {(can('reports.view') || can('reports.financial')) && (
          <PageItem id="full_report">
            {(words) => <CardAction><Button asChild variant="link" size="sm" className="px-0"><Link to={`/reports/sales_by_product?${reportQuery}`}>{words(t('dashboard.top.fullReport'))}</Link></Button></CardAction>}
          </PageItem>
        )}
      </CardHeader>
      <CardContent>
        <BarChart
          title={t('dashboard.top.chart')}
          categoryHeader={t('dashboard.top.product')}
          valueHeader={t('dashboard.netSales')}
          formatValue={money}
          data={data.topProducts.map((p) => ({ key: p.key, label: p.name, value: p.net_sales, details: [{ label: t('dashboard.top.quantity'), value: formatQuantity(p.quantity) }, ...(p.orders !== null ? [{ label: t('dashboard.orders'), value: p.orders.toLocaleString('en-US') }] : []), ...(p.sku ? [{ label: 'SKU', value: p.sku }] : [])] }))}
          emptyText={t('dashboard.top.empty')}
        />
      </CardContent>
    </Card>
  )
}

function LowStockCard({ data }: { data: Dashboard }) {
  const can = useCan()
  const t = useT()
  const canReorder = can('purchases.view')
  const { count, items } = data.lowStock
  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('dashboard.lowStock.title'))}</h2></CardTitle>}</PageItem>
        <PageItem id="intro" stays={count > items.length}><CardDescription>{count === 0 ? t('dashboard.lowStock.none') : t('dashboard.lowStock.count', { count })}</CardDescription></PageItem>
        {canReorder && count > 0 && (
          <PageItem id="reorder">
            {(words) => <CardAction><Button asChild variant="link" size="sm" className="px-0"><Link to="/purchasing/reorder">{words(t('dashboard.lowStock.reorder'))}</Link></Button></CardAction>}
          </PageItem>
        )}
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><PackageXIcon className="size-4" aria-hidden /> {t('dashboard.lowStock.empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y" aria-label={t('dashboard.lowStock.items')}>
            {items.map((item) => (
              <li key={item.key} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{item.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[item.sku, item.store].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="shrink-0 text-right">
                  <Badge variant={/^-|^0*(\.0*)?$/.test(item.on_hand) ? 'destructive' : 'warning'} className="font-mono">{t('dashboard.lowStock.onHand', { quantity: formatQuantity(item.on_hand) })}</Badge>
                  {item.reorder_point !== null && <span className="block text-xs text-muted-foreground">{t('dashboard.lowStock.reorderAt', { quantity: formatQuantity(item.reorder_point) })}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canReorder && count > 0 && (
          <PageItem id="open_reorder">
            {(words) => <Button asChild variant="outline" size="sm" className="mt-4 w-full"><Link to="/purchasing/reorder">{words(t('dashboard.lowStock.open'))}</Link></Button>}
          </PageItem>
        )}
      </CardContent>
    </Card>
  )
}

function RecentCard({ data, currency }: { data: Dashboard; currency: string | null }) {
  const me = useAuth()
  const can = useCan()
  const { t, locale, money: formatMoney } = useI18n()
  const words = useItemWords()
  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('dashboard.recent.title'))}</h2></CardTitle>}</PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('dashboard.recent.description'))}</CardDescription>}</PageItem>
      </CardHeader>
      <CardContent>
        {data.recent.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('dashboard.recent.empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y" aria-label={words('heading', t('dashboard.recent.title'))}>
            {data.recent.map((x) => {
              const href = x.kind === 'sale' ? (can('sales.view') && x.id ? `/sales/${x.id}` : null) : can('web_orders.view') && x.id ? `/web-orders/${x.id}` : null
              const label = x.kind === 'sale' ? t('dashboard.recent.sale') : t('dashboard.recent.webOrder')
              const status = x.status ? (locale === 'en' ? x.status.replace(/_/g, ' ') : enumLabel(t, x.kind === 'sale' ? 'sales.status' : 'webOrders.status', x.status, x.status.replace(/_/g, ' '))) : null
              return (
                <li key={x.key} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      {href ? (
                        <Link to={href} className="truncate font-mono text-sm font-medium underline-offset-4 hover:underline" aria-label={`${label} ${x.number}`}>{x.number}</Link>
                      ) : (
                        <span className="truncate font-mono text-sm font-medium">{x.number}</span>
                      )}
                      <Badge variant={x.kind === 'sale' ? 'soft' : 'info'}>{x.kind === 'sale' ? t('dashboard.channel.pos') : t('dashboard.channel.online')}</Badge>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{[x.customer, x.at ? formatDateCell(x.at, me.organization?.timezone) : null, status].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="shrink-0 font-mono text-sm">{formatMoney(x.total, currency ?? undefined)}</span>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
