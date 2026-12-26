import { useState } from 'react'
import { Link } from 'react-router'
import { BoxesIcon, ChevronRightIcon, ContactIcon, LandmarkIcon, ReceiptTextIcon, SearchIcon, ShoppingCartIcon, type LucideIcon } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCan } from '@/features/auth/use-auth'
import { GROUP_LABELS, REPORT_GROUPS, useReportRegistryQuery, type ReportGroup } from '@/features/reports/api'
import { localizeDefinition } from '@/features/reports/labels'
import { useI18n } from '@/i18n/use-i18n'

const GROUP_ICONS: Record<ReportGroup, LucideIcon> = {
  sales: ReceiptTextIcon,
  inventory: BoxesIcon,
  purchasing: ShoppingCartIcon,
  finance: LandmarkIcon,
  customers: ContactIcon,
}

/** /reports — the reports this user may run (from the server's registry), grouped. */
export function ReportsPage() {
  const can = useCan()
  const i18n = useI18n()
  const { t } = i18n
  const { data, error, isPending, refetch } = useReportRegistryQuery()
  // UX-RD-01: find a report by a word of its title or description, in the language shown.
  const [find, setFind] = useState('')
  const term = find.trim().toLocaleLowerCase()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('reports.title')} description={t('reports.description')} />
      {isPending ? (
        <PagePart id="groups"><LoadingState rows={4} label={t('reports.loading')} /></PagePart>
      ) : error ? (
        <PagePart id="groups"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>
      ) : (
        (() => {
          // The server lists only what the user may run; the check here only guards a stale cache.
          const runnable = data.filter((d) => !d.permission || can(d.permission)).map((d) => localizeDefinition(i18n, d))
          if (runnable.length === 0) return <PagePart id="groups"><EmptyState title={t('reports.none')} description={t('reports.noneHint')} /></PagePart>
          const matches = term ? runnable.filter((d) => `${d.title} ${d.description ?? ''}`.toLocaleLowerCase().includes(term)) : runnable
          return (
            <>
              <PagePart id="filters">
                <PageItem id="search">
                  {(words) => (
                    <div className="relative w-full sm:max-w-sm">
                      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                      <Input type="search" className="pl-8" aria-label={words(t('reports.find'))} placeholder={words(t('reports.findPlaceholder'))} value={find} onChange={(e) => setFind(e.target.value)} />
                    </div>
                  )}
                </PageItem>
              </PagePart>
              <PagePart id="groups">
                {matches.length === 0 && (
                  <EmptyState title={t('reports.findNone', { query: find.trim() })} action={<Button variant="outline" onClick={() => setFind('')}>{t('reports.findClear')}</Button>} />
                )}
                <InDesignOrder>
                  {REPORT_GROUPS.map((group) => {
                    const reports = matches.filter((d) => d.group === group)
                    if (reports.length === 0) return null
                    const Icon = GROUP_ICONS[group]
                    return (
                      // A search finds a report in every group, also in one a design leaves out.
                      <PageItem key={group} id={group} stays={term !== ''}>
                        {(words) => (
                          <section aria-labelledby={`reports-${group}`} className="flex flex-col gap-3">
                            <div className="flex items-center gap-2">
                              <span className="flex size-8 items-center justify-center rounded-full bg-primary/12 text-primary-soft-foreground"><Icon className="size-4" aria-hidden /></span>
                              <div>
                                <h2 id={`reports-${group}`} className="text-sm font-bold tracking-[0.1rem] text-heading uppercase">{words(GROUP_LABELS[group].title)}</h2>
                                <p className="text-xs text-muted-foreground">{GROUP_LABELS[group].description}</p>
                              </div>
                            </div>
                            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                              {reports.map((report) => (
                                <li key={report.key}>
                                  <Link
                                    to={`/reports/${report.key}`}
                                    className="group flex h-full items-start justify-between gap-3 rounded-sm bg-card p-4 shadow-card outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <span className="flex min-w-0 flex-col gap-1">
                                      <span className="font-medium text-heading">{report.title}</span>
                                      {report.description && <span className="text-sm text-muted-foreground">{report.description}</span>}
                                    </span>
                                    <ChevronRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          </section>
                        )}
                      </PageItem>
                    )
                  })}
                </InDesignOrder>
              </PagePart>
            </>
          )
        })()
      )}
    </div>
  )
}
