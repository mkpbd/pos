import { useEffect, useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { AlertTriangleIcon, ArrowLeftIcon, CheckCircle2Icon, EyeOffIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useReportRegistryQuery, useReportRunQuery, type ReportColumn, type ReportDefinition, type ReportRun } from '@/features/reports/api'
import { CHARTED_REPORTS, visibleColumns } from '@/features/reports/columns'
import { PnlStatement } from '@/features/reports/components/pnl-statement'
import { ReportTrendChart } from '@/features/reports/components/report-chart'
import { ReportFilters } from '@/features/reports/components/report-filters'
import { ReportTable } from '@/features/reports/components/report-table'
import { formatDateCell, formatQuantity } from '@/features/reports/format'
import { localizeColumns, localizeDefinition } from '@/features/reports/labels'
import { DEFAULT_PER_PAGE, missingDefaults, pageValues, paramsProblem, paramValues, PER_PAGE_OPTIONS, runQuery, sortValue, withChanges } from '@/features/reports/params'
import { toStatement } from '@/features/reports/statement'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { translate, useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { cn } from '@/lib/utils'

function runErrorMessage(error: unknown): { title: string; message: string } {
  if (error instanceof ApiError) {
    if (error.code === 'RANGE_TOO_LARGE') return { title: translate('reports.run.tooLong'), message: errorMessage(error) || translate('reports.run.tooLongHint') }
    if (error.code === 'VALIDATION_FAILED') {
      const messages = Object.values(error.fieldErrors).flat()
      return { title: translate('reports.run.checkFilters'), message: messages.join(' ') || errorMessage(error) }
    }
    if (error.status === 403) return { title: translate('reports.run.notAllowed'), message: translate('reports.run.notAllowedHint') }
  }
  return { title: translate('reports.run.failed'), message: error instanceof Error ? errorMessage(error) : translate('common.error.unexpected') }
}

/** /reports/:reportKey — any registry report, rendered from its definition. */
export function ReportPage() {
  const { reportKey = '' } = useParams()
  const i18n = useI18n()
  const { t } = i18n
  const registry = useReportRegistryQuery()
  const found = registry.data?.find((d) => d.key === reportKey)
  // Translated once per definition and language, so the view's memoised query stays put.
  const definition = useMemo(() => (found ? localizeDefinition(i18n, found) : undefined), [found, i18n])

  if (registry.isPending) return <PagePart id="table"><LoadingState rows={4} label={t('reports.loadingOne')} /></PagePart>
  if (registry.error) return <PagePart id="table"><ErrorState error={registry.error} onRetry={() => registry.refetch()} /></PagePart>

  if (!definition) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        <PagePart id="table"><EmptyState title={t('reports.notFound')} description={t('reports.notFoundHint')} action={<Button asChild variant="outline"><Link to="/reports">{t('reports.all')}</Link></Button>} /></PagePart>
      </div>
    )
  }
  return <ReportView key={definition.key} definition={definition} />
}

function BackLink() {
  const t = useT()
  return (
    <PagePart id="back">
      <PageItem id="link">
        {(words) => (
          <Link to="/reports" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            <ArrowLeftIcon className="size-4" aria-hidden /> {words(t('reports.all'))}
          </Link>
        )}
      </PageItem>
    </PagePart>
  )
}

function ReportView({ definition }: { definition: ReportDefinition }) {
  const me = useAuth()
  const can = useCan()
  const i18n = useI18n()
  const { t } = i18n
  const timeZone = me.organization?.timezone
  const [search, setSearch] = useSearchParams()

  // Complete the address with the defaults, so the link always says what is shown.
  useEffect(() => {
    if (missingDefaults(definition, search, timeZone)) {
      // Only fills gaps: paging and everything else in the address stay as they are.
      const next = new URLSearchParams(search)
      for (const [k, v] of Object.entries(paramValues(definition, search, timeZone))) if (!next.get(k)) next.set(k, v)
      setSearch(next, { replace: true })
    }
  }, [definition, search, setSearch, timeZone])

  const values = paramValues(definition, search, timeZone)
  const problem = paramsProblem(definition, values)
  const query = useMemo(() => runQuery(definition, search, timeZone), [definition, search, timeZone])
  const run = useReportRunQuery(definition.key, query, problem === null)
  const visible = visibleColumns(definition, run.data, can('products.view_cost'))
  const columns = localizeColumns(i18n, definition.key, visible.columns, values.group_by)
  const hiddenCost = localizeColumns(i18n, definition.key, visible.hiddenCost, values.group_by)
  const statement = definition.layout === 'statement' && run.data ? toStatement(run.data) : null
  const currency = run.data?.currency ?? me.organization?.base_currency ?? null
  const isEmpty = statement ? statement.lines.length === 0 : (run.data?.rows.length ?? 0) === 0
  const { per_page } = pageValues(search)
  const pagination = run.data?.pagination ?? null

  const update = (changes: Record<string, string | null>) => setSearch(withChanges(search, changes), { replace: true })
  // UX-RD-03: an empty report offers the way back to its defaults (as opened from the catalogue).
  const defaults = paramValues(definition, new URLSearchParams(), timeZone)
  const filtersChanged = definition.params.some((p) => (values[p.key] ?? '') !== (defaults[p.key] ?? ''))
  const resetFilters = () => setSearch(new URLSearchParams(), { replace: true })
  const exportQuery = Object.fromEntries(Object.entries(query).filter(([k]) => k !== 'page' && k !== 'per_page'))

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <BackLink />
      <PageHeader
        title={definition.title}
        description={definition.description ?? undefined}
        actions={
          <PageItem id="export">
            <ExportMenu
              list="report"
              pathParams={{ key: definition.key }}
              query={exportQuery}
              title={definition.title}
              disabled={problem !== null || !run.data || isEmpty || run.isFetching}
            />
          </PageItem>
        }
      />
      <PagePart id="filters"><ReportFilters definition={definition} values={values} onChange={update} /></PagePart>

      {problem ? (
        <PagePart id="table"><p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{problem}</p></PagePart>
      ) : run.isPending ? (
        <PagePart id="table"><LoadingState rows={6} label={t('reports.loadingNamed', { title: definition.title })} /></PagePart>
      ) : run.error ? (
        <PagePart id="table"><RunError error={run.error} onRetry={() => run.refetch()} /></PagePart>
      ) : (
        <PageLayout className={run.isFetching ? 'opacity-60 transition-opacity' : 'transition-opacity'} aria-busy={run.isFetching}>
          <PageLayout className="flex flex-col gap-4">
            <RunNotes run={run.data} currency={currency} hiddenCost={hiddenCost} timeZone={timeZone} />
            <PagePart id="check"><BalanceCheck run={run.data} currency={currency} /><SalaryTwice run={run.data} /></PagePart>
            {isEmpty ? (
              <PagePart id="table"><EmptyState title={t('reports.empty')} description={t('reports.emptyHint')} action={filtersChanged ? <Button variant="outline" onClick={resetFilters}>{t('reports.resetFilters')}</Button> : undefined} /></PagePart>
            ) : statement ? (
              <PagePart id="table"><PnlStatement title={definition.title} statement={statement} currency={currency} /></PagePart>
            ) : (
              <>
                <PagePart id="aging"><AgingSummary aging={run.data.meta.aging} currency={currency} /></PagePart>
                {CHARTED_REPORTS.has(definition.key) && <PagePart id="chart"><ReportTrendChart definition={definition} columns={columns} rows={run.data.rows} partial={(pagination?.last_page ?? 1) > 1} /></PagePart>}
                <PagePart id="table">
                  <ReportTable
                    title={definition.title}
                    columns={columns}
                    rows={run.data.rows}
                    totals={definition.has_totals || run.data.totals ? run.data.totals : null}
                    sort={sortValue(definition, search)}
                    onSort={(sort) => update({ sort })}
                    timeZone={timeZone}
                    note={currency ? t('reports.amountsIn', { currency }) : undefined}
                  />
                </PagePart>
                {pagination && pagination.total > 0 && (
                  <PagePart id="pagination">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <PageItem id="per_page">
                        {(words) => (
                          <div className="flex items-center gap-2 text-sm">
                            <Label htmlFor="report-per-page" className="font-normal text-muted-foreground">{words(t('reports.perPage'))}</Label>
                            <Select value={String(per_page)} onValueChange={(v) => update({ per_page: Number(v) === DEFAULT_PER_PAGE ? null : v })}>
                              <SelectTrigger id="report-per-page" size="sm" className="w-20"><SelectValue /></SelectTrigger>
                              <SelectContent>{PER_PAGE_OPTIONS.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                        )}
                      </PageItem>
                      <div className="sm:ml-auto sm:min-w-80">
                        <PaginationBar pagination={pagination} onPageChange={(page) => update({ page: page === 1 ? null : String(page) })} />
                      </div>
                    </div>
                  </PagePart>
                )}
              </>
            )}
          </PageLayout>
        </PageLayout>
      )}
    </div>
  )
}

function RunError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { title, message } = runErrorMessage(error)
  return <ErrorState title={title} error={new Error(message)} onRetry={onRetry} />
}

function RunNotes({ run, currency, hiddenCost, timeZone }: { run: ReportRun; currency: string | null; hiddenCost: ReportColumn[]; timeZone?: string }) {
  const t = useT()
  const parts = [currency ? t('reports.amountsIn', { currency }) : null, run.generated_at ? t('reports.generated', { date: formatDateCell(run.generated_at, timeZone) }) : null].filter(Boolean)
  return (
    <PagePart id="notes">
      <PageItems className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        {parts.length > 0 && <PageItem id="figures"><p>{parts.join(' · ')}</p></PageItem>}
        {hiddenCost.length > 0 && (
          <PageItem id="cost_hidden">
            <p className="flex items-center gap-1.5" data-testid="cost-hidden-note">
              <EyeOffIcon className="size-3.5" aria-hidden />
              {t('reports.costHidden', { count: hiddenCost.length, columns: hiddenCost.map((c) => c.label).join(', ') })}
            </p>
          </PageItem>
        )}
      </PageItems>
    </PagePart>
  )
}

const str = (v: unknown) => (typeof v === 'string' ? v : null)

/** OPS1 profit and loss: salaries come from Payroll and look as if they were entered as an expense too. */
function SalaryTwice({ run }: { run: ReportRun }) {
  const t = useT()
  const categories = Array.isArray(run.meta.salary_categories) ? run.meta.salary_categories.filter((name) => typeof name === 'string') : []
  if (categories.length === 0) return null
  return (
    <p role="status" className="flex items-start gap-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      {t('reports.salaryTwice', { categories: categories.join(', ') })}
    </p>
  )
}

/**
 * ACC1 trial balance / balance sheet: the server's `meta.balanced` check, stated with the two
 * figures it compares (debits vs credits, or assets vs liabilities + equity).
 */
function BalanceCheck({ run, currency }: { run: ReportRun; currency: string | null }) {
  const { t, money } = useI18n()
  if (typeof run.meta.balanced !== 'boolean') return null
  const summary = (run.meta.summary ?? {}) as Record<string, unknown>
  const assets = str(summary.total_assets)
  const [left, right] = assets !== null
    ? [t('reports.balance.assets', { amount: money(assets, currency ?? undefined) }), t('reports.balance.liabilitiesEquity', { amount: money(str(summary.total_liabilities_and_equity), currency ?? undefined) })]
    : [t('reports.balance.debits', { amount: money(str(run.totals?.debit), currency ?? undefined) }), t('reports.balance.credits', { amount: money(str(run.totals?.credit), currency ?? undefined) })]
  const ok = run.meta.balanced
  return (
    <p
      role={ok ? 'status' : 'alert'}
      data-testid="balance-check"
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border p-3 text-sm', ok ? 'border-success/30 bg-success/5' : 'border-destructive/30 bg-destructive/5 text-destructive')}
    >
      {ok ? <CheckCircle2Icon className="size-4 text-success" aria-hidden /> : <AlertTriangleIcon className="size-4" aria-hidden />}
      <span className="font-mono">{left}</span>
      <span aria-hidden>{ok ? '=' : '≠'}</span>
      <span className="font-mono">{right}</span>
      <span className="font-medium">{ok ? t('reports.balance.ok') : t('reports.balance.off')}</span>
    </p>
  )
}


/** R1 dead stock: the listed stock by days since it was last received (`meta.aging`; value only with cost permission). */
function AgingSummary({ aging, currency }: { aging: unknown; currency: string | null }) {
  const { t, money } = useI18n()
  if (!Array.isArray(aging) || aging.length === 0) return null
  const buckets = aging as { key: string; items?: number; quantity?: string; value?: string }[]
  return (
    <dl aria-label={t('reports.aging.label')} className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
      {buckets.map((b) => (
        <div key={b.key} className="rounded-md border bg-card p-3" data-testid={`aging-${b.key}`}>
          <dt className="text-muted-foreground">{enumLabel(t, 'reports.aging', b.key, b.key)}</dt>
          <dd className="font-mono font-semibold tabular-nums">{b.value !== undefined ? money(b.value, currency ?? undefined) : formatQuantity(b.quantity ?? '0')}</dd>
          <dd className="text-xs text-muted-foreground">{t('reports.aging.items', { count: b.items ?? 0 })}</dd>
        </div>
      ))}
    </dl>
  )
}
