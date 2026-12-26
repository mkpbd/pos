import { Fragment, useState } from 'react'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { useLateAbsenceQuery, type LateAbsenceRow } from '@/features/hr/api'
import { hhmm, todayIso } from '@/features/hr/helpers'
import { useI18n, useT } from '@/i18n/use-i18n'
import { useSessionStore } from '@/stores/session-store'

const COUNTS: [keyof LateAbsenceRow, string][] = [
  ['late', 'hr.lateReport.late'],
  ['late_minutes', 'hr.lateReport.lateMinutes'],
  ['early_leave', 'hr.lateReport.earlyLeave'],
  ['early_minutes', 'hr.lateReport.earlyMinutes'],
  ['half_day', 'hr.lateReport.halfDay'],
  ['absent', 'hr.lateReport.absent'],
  ['unmarked', 'hr.lateReport.unmarked'],
]

/** HR3b: who came late, left early or was absent this month, judged against the duty roster, with the days. */
export function LateAbsencePage() {
  const t = useT()
  const { date } = useI18n()
  const me = useAuth()
  const active = useSessionStore((s) => s.activeBranchId)
  const [branchId, setBranchId] = useState(active ?? me.branches[0]?.id ?? '')
  const [month, setMonth] = useState(() => todayIso().slice(0, 7))
  const [open, setOpen] = useState<string | null>(null)
  const report = useLateAbsenceQuery(branchId, month)

  return (
    <HrPage title={t('hr.lateReport.title')} description={t('hr.lateReport.description')}>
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
                <Label htmlFor="late-month">{words(t('hr.lateReport.month'))}</Label>
                <Input id="late-month" type="month" className="w-44" max={todayIso().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value || month)} />
              </div>
            )}
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
      {!branchId ? (
        <EmptyState title={t('hr.chooseBranch')} />
      ) : report.isPending ? (
        <LoadingState rows={5} />
      ) : report.error ? (
        <ErrorState error={report.error} onRetry={() => report.refetch()} />
      ) : report.data.length === 0 ? (
        <EmptyState title={t('hr.lateReport.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead column="employee">{t('hr.col.employee')}</TableHead>
                {COUNTS.map(([key, label]) => <TableHead key={key} column={key} className="text-right">{t(label as 'hr.lateReport.late')}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.data.map((r) => {
                const shown = open === r.employee_id
                return (
                  <Fragment key={r.employee_id}>
                    <TableRow data-testid={`late-row-${r.code}`}>
                      <TableCell column="employee">
                        <Button variant="ghost" size="sm" className="-ml-2 h-auto px-2 py-1" aria-expanded={shown} aria-label={t(shown ? 'hr.lateReport.hideDays' : 'hr.lateReport.showDays', { name: r.name })} onClick={() => setOpen(shown ? null : r.employee_id)}>
                          {shown ? <ChevronDownIcon data-icon="inline-start" /> : <ChevronRightIcon data-icon="inline-start" />}
                          <span className="text-left">
                            <span className="block font-medium">{r.name}</span>
                            <span className="block font-mono text-xs font-normal text-muted-foreground">{r.code}</span>
                          </span>
                        </Button>
                      </TableCell>
                      {COUNTS.map(([key]) => <TableCell key={key} column={key} className="text-right font-mono">{r[key] as number}</TableCell>)}
                    </TableRow>
                    {shown && (
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableCell colSpan={COUNTS.length + 1} className="p-0">
                          <Table aria-label={r.name}>
                            <TableHeader>
                              <TableRow>
                                <TableHead>{t('hr.sheet.date')}</TableHead>
                                <TableHead>{t('hr.col.status')}</TableHead>
                                <TableHead>{t('hr.lateReport.shift')}</TableHead>
                                <TableHead>{t('hr.sheet.in')}</TableHead>
                                <TableHead>{t('hr.sheet.out')}</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {r.days.map((d) => (
                                <TableRow key={d.date}>
                                  <TableCell className="whitespace-nowrap">{date(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</TableCell>
                                  <TableCell>{d.status === 'unmarked' ? t('hr.attendance.unmarked') : t(`hr.attendance.status.${d.status as 'late'}`)}</TableCell>
                                  <TableCell className="font-mono">{d.shift ?? '–'}</TableCell>
                                  <TableCell className="font-mono">{hhmm(d.clock_in_at)}{d.late_minutes > 0 && <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">{t('hr.sheet.lateBy', { minutes: d.late_minutes })}</span>}</TableCell>
                                  <TableCell className="font-mono">{hhmm(d.clock_out_at)}{d.early_minutes > 0 && <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">{t('hr.sheet.earlyBy', { minutes: d.early_minutes })}</span>}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      </PagePart>
    </HrPage>
  )
}
