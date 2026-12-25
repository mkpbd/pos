import { useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { HrPage } from '@/features/hr/components/hr-shell'
import { todayIso } from '@/features/hr/helpers'
import { useMyRosterQuery, type MyRosterDay, type RosterDefaults } from '@/features/hr/roster-api'
import { addDaysIso } from '@/features/hr/roster-helpers'
import { ApiError } from '@/lib/api/client'
import { useI18n, useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

function Duty({ day, defaults }: { day: MyRosterDay; defaults: RosterDefaults }) {
  const t = useT()
  if (!day.employed) return <span className="text-muted-foreground">–</span>
  if (day.kind === 'shift' && day.shift) {
    return (
      <span className="font-medium">
        {day.shift.name} · {day.shift.starts_at}–{day.shift.ends_at}
        {day.shift.crosses_midnight && <span className="text-xs text-muted-foreground"> ({t('hr.shifts.nextDay')})</span>}
      </span>
    )
  }
  if (day.kind === 'off') return <Badge variant="secondary">{t('hr.roster.off')}</Badge>
  if (day.day === 'holiday') return <Badge variant="secondary">{day.holiday ?? t('hr.roster.holiday')}</Badge>
  if (day.day === 'weekly_off') return <Badge variant="secondary">{t('hr.roster.weeklyOff')}</Badge>
  return <span className="text-muted-foreground">{t('hr.myRoster.usual', { start: defaults.work_starts_at, hours: defaults.work_hours_per_day })}</span>
}

/** HR3a: the signed-in user's own duty, two weeks at a time (their linked employee; no permission needed). */
export function MyRosterPage() {
  const t = useT()
  const { date } = useI18n()
  const [from, setFrom] = useState(todayIso)
  const roster = useMyRosterQuery(from)
  const today = todayIso()
  const notLinked = roster.error instanceof ApiError && roster.error.code === 'NOT_LINKED_EMPLOYEE'

  return (
    <HrPage title={t('hr.myRoster.title')} description={t('hr.myRoster.description')}>
      <PagePart id="week">
        <PageItems className="flex items-center gap-1" role="group" aria-label={t('hr.roster.week')}>
          <PageItem id="previous"><Button variant="outline" size="icon" aria-label={t('hr.myRoster.previous')} onClick={() => setFrom(addDaysIso(from, -14))}><ChevronLeftIcon /></Button></PageItem>
          <PageItem id="next"><Button variant="outline" size="icon" aria-label={t('hr.myRoster.next')} onClick={() => setFrom(addDaysIso(from, 14))}><ChevronRightIcon /></Button></PageItem>
          {from !== today && <PageItem id="today">{(words) => <Button variant="ghost" size="sm" onClick={() => setFrom(today)}>{words(t('hr.myRoster.today'))}</Button>}</PageItem>}
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {roster.isPending ? (
          <LoadingState rows={6} />
        ) : notLinked ? (
          <EmptyState title={t('hr.myRoster.notLinked')} />
        ) : roster.error ? (
          <ErrorState error={roster.error} onRetry={() => roster.refetch()} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead column="day">{t('hr.myRoster.day')}</TableHead>
                  <TableHead column="duty">{t('hr.myRoster.duty')}</TableHead>
                  <TableHead column="note">{t('hr.myRoster.note')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {roster.data.days.map((d) => (
                  <TableRow key={d.date} className={cn(d.date === today && 'bg-primary/5')} aria-current={d.date === today ? 'date' : undefined}>
                    <TableCell column="day" className="whitespace-nowrap">{date(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</TableCell>
                    <TableCell column="duty"><Duty day={d} defaults={roster.data.defaults} /></TableCell>
                    <TableCell column="note" className="text-sm text-muted-foreground">{d.note}</TableCell>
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
