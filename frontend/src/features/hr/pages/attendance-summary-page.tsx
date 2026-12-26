import { useState } from 'react'
import { DownloadIcon } from 'lucide-react'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { useAttendanceSummaryQuery } from '@/features/hr/api'
import { saveBlob } from '@/lib/api/download'
import { SUMMARY_COLUMNS as COLUMNS, summaryCsv, todayIso } from '@/features/hr/helpers'
import { useT } from '@/i18n/use-i18n'
import { useSessionStore } from '@/stores/session-store'


export function AttendanceSummaryPage() {
  const t = useT()
  const me = useAuth()
  const active = useSessionStore((s) => s.activeBranchId)
  const [branchId, setBranchId] = useState(active ?? me.branches[0]?.id ?? '')
  const [month, setMonth] = useState(() => todayIso().slice(0, 7))
  const summary = useAttendanceSummaryQuery(branchId, month)
  const branch = me.branches.find((b) => b.id === branchId)

  const download = () => {
    if (!summary.data) return
    const header = [t('hr.col.code'), t('hr.col.employee'), ...COLUMNS.map(([, label]) => t(label))]
    saveBlob(new Blob([summaryCsv(summary.data, header)], { type: 'text/csv;charset=utf-8' }), `attendance-${branch?.code ?? 'branch'}-${month}.csv`)
  }

  return (
    <HrPage
      title={t('hr.summary.title')}
      description={t('hr.summary.description')}
      actions={<PageItem id="export">{(words) => <Button variant="outline" onClick={download} disabled={!summary.data?.length}><DownloadIcon data-icon="inline-start" /> {words(t('hr.summary.download'))}</Button>}</PageItem>}
    >
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="branch">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label>{words(t('hr.field.branch'))}</Label>
                <BranchSelect value={branchId} onChange={setBranchId} label={t('hr.field.branch')} />
              </div>
            )}
          </PageItem>
          <PageItem id="month">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="summary-month">{words(t('hr.summary.month'))}</Label>
                <Input id="summary-month" type="month" className="w-44" max={todayIso().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value || month)} />
              </div>
            )}
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
      {!branchId ? (
        <EmptyState title={t('hr.chooseBranch')} />
      ) : summary.isPending ? (
        <LoadingState rows={5} />
      ) : summary.error ? (
        <ErrorState error={summary.error} onRetry={() => summary.refetch()} />
      ) : summary.data.length === 0 ? (
        <EmptyState title={t('hr.summary.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead column="employee">{t('hr.col.employee')}</TableHead>
                {COLUMNS.map(([key, label]) => <TableHead key={key} column={key} className="text-right">{t(label)}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.data.map((r) => (
                <TableRow key={r.employee_id}>
                  <TableCell column="employee">
                    <div className="font-medium">{r.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">{r.code}</div>
                  </TableCell>
                  {COLUMNS.map(([key]) => <TableCell key={key} column={key} className="text-right font-mono">{r[key]}</TableCell>)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      </PagePart>
    </HrPage>
  )
}
