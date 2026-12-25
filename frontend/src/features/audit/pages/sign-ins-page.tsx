import { useState } from 'react'
import { SearchIcon } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useLoginActivitiesQuery } from '@/features/audit/api'
import { deviceSummary } from '@/features/audit/device'
import { failureReasonLabel } from '@/features/audit/failure-reasons'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { AUDIT_TABS } from '@/features/inventory/sections'
import { useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

type Result = 'all' | 'succeeded' | 'failed'

const RESULTS = [
  { value: 'all', label: 'audit.signIns.all' },
  { value: 'succeeded', label: 'audit.signIns.succeeded' },
  { value: 'failed', label: 'audit.signIns.failed' },
] as const satisfies readonly { value: Result; label: string }[]

/** /audit-log/sign-ins — every sign-in attempt in the organization (GET /login-activities, audit.view). */
export function SignInsPage() {
  const { t, dateTime } = useI18n()
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<Result>('all')
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim(), 300)
  const { data, error, isPending, refetch } = useLoginActivitiesQuery({
    page,
    search: term || undefined,
    succeeded: result === 'all' ? undefined : result === 'succeeded',
  })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('audit.title')} description={t('audit.signIns.description')} />
      <SectionTabs tabs={AUDIT_TABS} label={t('audit.sections')} />

      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="result">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sign-ins-result">{words(t('audit.signIns.result'))}</Label>
                <Select value={result} onValueChange={(v) => { setResult(v as Result); setPage(1) }}>
                  <SelectTrigger id="sign-ins-result" className="w-44"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {RESULTS.map((r) => <SelectItem key={r.value} value={r.value}>{t(r.label)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </PageItem>
          <PageItem id="search">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sign-ins-search">{words(t('audit.signIns.search'))}</Label>
                <div className="relative">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input id="sign-ins-search" type="search" className="w-64 pl-8" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
                </div>
              </div>
            )}
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={6} label={t('audit.signIns.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('audit.signIns.empty')} description={t('audit.emptyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('audit.signIns.table')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="when">{t('audit.col.when')}</TableHead>
                    <TableHead column="who">{t('audit.signIns.who')}</TableHead>
                    <TableHead column="result">{t('audit.signIns.result')}</TableHead>
                    <TableHead column="device" className="hidden md:table-cell">{t('audit.signIns.device')}</TableHead>
                    <TableHead column="ip" className="hidden sm:table-cell">{t('audit.signIns.ip')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell column="when" className="whitespace-nowrap text-sm">{dateTime(a.created_at)}</TableCell>
                      <TableCell column="who" className="text-sm break-all">{a.email ?? '—'}</TableCell>
                      <TableCell column="result">
                        {a.succeeded ? <Badge variant="success">{t('audit.signIns.signedIn')}</Badge> : <Badge variant="destructive">{failureReasonLabel(a.failure_reason)}</Badge>}
                      </TableCell>
                      <TableCell column="device" className="hidden text-sm md:table-cell" title={a.user_agent ?? undefined}>
                        {deviceSummary(a.user_agent)}
                        <span className="text-muted-foreground"> · {a.channel === 'session' ? t('audit.signIns.web') : t('audit.signIns.deviceToken')}</span>
                      </TableCell>
                      <TableCell column="ip" className="hidden font-mono text-xs sm:table-cell">{a.ip_address ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}
