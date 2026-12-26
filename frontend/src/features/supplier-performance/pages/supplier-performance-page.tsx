import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowDownIcon, ArrowUpIcon, ArrowUpDownIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { performanceListQuery, useSupplierPerformanceListQuery, type PerformanceSort, type SupplierPerformanceRow } from '@/features/supplier-performance/api'
import { PerformanceFilters, type FilterValues } from '@/features/supplier-performance/components/performance-filters'
import { ScoreBadge } from '@/features/supplier-performance/components/score-badge'
import { defaultPerformanceRange, formatDays, formatPriceChange, formatRate } from '@/features/supplier-performance/performance'
import { useI18n } from '@/i18n/use-i18n'
import type { AdminMessageKey } from '@/i18n/types'
import { cn } from '@/lib/utils'

type Money = (amount: string | null | undefined, currency?: string) => string
type Column = { key: PerformanceSort; className?: string; cell: (row: SupplierPerformanceRow, money: Money, currency?: string) => string }

const COLUMNS: Column[] = [
  { key: 'orders', className: 'hidden md:table-cell', cell: (r) => String(r.orders) },
  { key: 'spend', cell: (r, money, currency) => money(r.spend, currency) },
  { key: 'on_time_rate', cell: (r) => formatRate(r.on_time_rate) },
  { key: 'fill_rate', className: 'hidden sm:table-cell', cell: (r) => formatRate(r.fill_rate) },
  { key: 'avg_lead_days', className: 'hidden lg:table-cell', cell: (r) => formatDays(r.avg_lead_days) },
  { key: 'return_rate', className: 'hidden md:table-cell', cell: (r) => formatRate(r.return_rate) },
  { key: 'quality_rate', className: 'hidden md:table-cell', cell: (r) => formatRate(r.quality_rate) },
  { key: 'price_change_pct', className: 'hidden lg:table-cell', cell: (r) => formatPriceChange(r.price_change_pct) },
  { key: 'quote_response_rate', className: 'hidden xl:table-cell', cell: (r) => formatRate(r.quote_response_rate) },
  { key: 'quotes_won', className: 'hidden xl:table-cell', cell: (r) => String(r.quotes_won) },
]

const SORT_KEYS: PerformanceSort[] = ['score', ...COLUMNS.map((c) => c.key)]
/** Lower is better for these; the first click sorts them ascending. */
const ASCENDING_FIRST: PerformanceSort[] = ['avg_lead_days', 'return_rate', 'price_change_pct']

function parseSort(value: string | null): { key: PerformanceSort; desc: boolean } {
  const desc = value?.startsWith('-') ?? false
  const key = (value ?? '').replace(/^-/, '') as PerformanceSort
  return SORT_KEYS.includes(key) ? { key, desc } : { key: 'score', desc: true }
}

type Sort = { key: PerformanceSort; desc: boolean }

const ariaSort = (sort: Sort, key: PerformanceSort) => (sort.key !== key ? 'none' : sort.desc ? 'descending' : 'ascending')

/** The button of a heading that sorts. The heading itself stands in the row, where a page design can place it. */
function SortButton({ label, by, sort, onSort, help }: {
  label: string
  by: PerformanceSort
  sort: Sort
  onSort: (column: PerformanceSort) => void
  help: string
}) {
  const { t } = useI18n()
  const active = sort.key === by
  const Icon = !active ? ArrowUpDownIcon : sort.desc ? ArrowDownIcon : ArrowUpIcon
  return (
    <button type="button" className="inline-flex items-center gap-1 font-medium hover:text-foreground" title={help} onClick={() => onSort(by)}>
      {label}
      <Icon className={cn('size-3.5', !active && 'text-muted-foreground/60')} aria-hidden />
      <span className="sr-only">{t(active ? (sort.desc ? 'supplierPerformance.sort.desc' : 'supplierPerformance.sort.asc') : 'supplierPerformance.sort.none')}</span>
    </button>
  )
}

/** /purchasing/supplier-performance — every supplier's delivery, price and quote record with a score. */
export function SupplierPerformancePage() {
  const me = useAuth()
  const { t, money } = useI18n()
  const label = (key: PerformanceSort) => t(`supplierPerformance.col.${key}` as AdminMessageKey)
  const help = (key: PerformanceSort) => t(`supplierPerformance.help.${key}` as AdminMessageKey)
  const currency = me.organization?.base_currency
  const [params, setParams] = useSearchParams()
  const fallback = defaultPerformanceRange(me.organization?.timezone)
  const filters: FilterValues = {
    date_from: params.get('date_from') ?? fallback.date_from,
    date_to: params.get('date_to') ?? fallback.date_to,
    branch_id: params.get('branch_id') ?? '',
  }
  const sort = parseSort(params.get('sort'))
  const [page, setPage] = useState(1)
  const query = performanceListQuery(filters, sort)
  const { data, error, isPending, refetch } = useSupplierPerformanceListQuery({ ...query, page })

  const update = (next: Partial<FilterValues> & { sort?: string }) => {
    const merged = { ...filters, sort: params.get('sort') ?? '', ...next }
    const out = new URLSearchParams()
    for (const [k, v] of Object.entries(merged)) if (v) out.set(k, v)
    setParams(out, { replace: true })
    setPage(1)
  }
  const onSort = (column: PerformanceSort) => {
    const desc = sort.key === column ? !sort.desc : !ASCENDING_FIRST.includes(column)
    update({ sort: `${desc ? '-' : ''}${column}` })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('purchasing.title')}
        description={t('supplierPerformance.description')}
        actions={<PageItem id="export"><ExportMenu list="supplierPerformance" title={t('supplierPerformance.export')} query={query} disabled={!data?.items.length} /></PageItem>}
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('purchasing.sections')} />
      <PagePart id="filters"><PerformanceFilters value={filters} onChange={(v) => update(v)} /></PagePart>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('supplierPerformance.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('supplierPerformance.empty')} description={t('supplierPerformance.emptyDescription')} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('supplierPerformance.table')}>
              <TableHeader>
                <TableRow>
                  <TableHead column="supplier">{t('supplierPerformance.col.supplier')}</TableHead>
                  <TableHead column="score" className="text-left" aria-sort={ariaSort(sort, 'score')}>
                    <SortButton label={label('score')} by="score" sort={sort} onSort={onSort} help={help('score')} />
                  </TableHead>
                  {COLUMNS.map((c) => (
                    <TableHead key={c.key} column={c.key} className={cn('text-right', c.className)} aria-sort={ariaSort(sort, c.key)}>
                      <SortButton label={label(c.key)} by={c.key} sort={sort} onSort={onSort} help={help(c.key)} />
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((row) => (
                  <TableRow key={row.supplier.id}>
                    <TableCell column="supplier">
                      <Link to={`/suppliers/${row.supplier.id}?tab=performance`} className="font-medium underline-offset-4 hover:underline">{row.supplier.name}</Link>
                      {row.supplier.code && <div className="font-mono text-xs text-muted-foreground">{row.supplier.code}</div>}
                    </TableCell>
                    <TableCell column="score"><ScoreBadge score={row.score} /></TableCell>
                    {COLUMNS.map((c) => <TableCell key={c.key} column={c.key} className={cn('text-right font-mono', c.className)}>{c.cell(row, money, currency)}</TableCell>)}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>
      {!isPending && !error && data.items.length > 0 && <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>}
    </div>
  )
}
