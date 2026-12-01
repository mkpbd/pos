import type { ReactNode } from 'react'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useLeaveBalancesQuery, type LeaveRequest, type LeaveStatus } from '@/features/hr/api'
import { useI18n, useT } from '@/i18n/use-i18n'

const LEAVE_VARIANT: Record<LeaveStatus, 'warning' | 'success' | 'destructive' | 'outline'> = { pending: 'warning', approved: 'success', rejected: 'destructive', cancelled: 'outline' }

export function LeaveStatusBadge({ status }: { status: LeaveStatus }) {
  const t = useT()
  return <Badge variant={LEAVE_VARIANT[status]}>{t(`hr.leave.status.${status}`)}</Badge>
}

/** Per leave type: entitled (fixed or earned so far), carried forward, taken, pending, remaining. */
export function LeaveBalancesTable({ employeeId, year }: { employeeId: string; year: number }) {
  const t = useT()
  const balances = useLeaveBalancesQuery(employeeId, year)
  if (balances.isPending) return <LoadingState rows={2} />
  if (balances.error) return <ErrorState error={balances.error} onRetry={() => balances.refetch()} />
  if (balances.data.length === 0) return <EmptyState title={t('hr.balance.empty')} />
  const unlimited = t('hr.balance.noLimit')
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table aria-label={t('hr.balance.title', { year })}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('hr.balance.type')}</TableHead>
            <TableHead className="text-right">{t('hr.balance.entitled')}</TableHead>
            <TableHead className="hidden text-right sm:table-cell">{t('hr.balance.carried')}</TableHead>
            <TableHead className="text-right">{t('hr.balance.taken')}</TableHead>
            <TableHead className="text-right">{t('hr.balance.pending')}</TableHead>
            <TableHead className="text-right">{t('hr.balance.remaining')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {balances.data.map((b) => (
            <TableRow key={b.leave_type.id}>
              <TableCell>{b.leave_type.name}{!b.leave_type.paid && <span className="ml-1 text-xs text-muted-foreground">({t('hr.leave.unpaid')})</span>}</TableCell>
              <TableCell className="text-right font-mono">{b.limited ? (b.entitled ?? '0') : unlimited}</TableCell>
              <TableCell className="hidden text-right font-mono sm:table-cell">{b.carried_forward ?? '—'}</TableCell>
              <TableCell className="text-right font-mono">{b.taken}</TableCell>
              <TableCell className="text-right font-mono">{b.pending}</TableCell>
              <TableCell className="text-right font-mono font-medium">{b.remaining ?? unlimited}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function LeaveRequestsTable({ requests, showEmployee = true, actions }: { requests: LeaveRequest[]; showEmployee?: boolean; actions?: (r: LeaveRequest) => ReactNode }) {
  const t = useT()
  const { date } = useI18n()
  if (requests.length === 0) return <EmptyState title={t('hr.leave.none')} />
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {showEmployee && <TableHead>{t('hr.col.employee')}</TableHead>}
            <TableHead>{t('hr.leave.type')}</TableHead>
            <TableHead>{t('hr.leave.dates')}</TableHead>
            <TableHead className="text-right">{t('hr.leave.days')}</TableHead>
            <TableHead>{t('hr.col.status')}</TableHead>
            {actions && <TableHead><span className="sr-only">{t('hr.actions')}</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {requests.map((r) => (
            <TableRow key={r.id}>
              {showEmployee && (
                <TableCell>
                  <div className="font-medium">{r.employee?.name ?? '—'}</div>
                  <div className="font-mono text-xs text-muted-foreground">{r.employee?.code}</div>
                </TableCell>
              )}
              <TableCell className="text-sm">
                {r.leave_type?.name ?? '—'}
                {r.reason && <div className="text-xs text-muted-foreground">{r.reason}</div>}
              </TableCell>
              <TableCell className="text-sm whitespace-nowrap">
                {r.starts_on === r.ends_on ? date(r.starts_on) : `${date(r.starts_on)} – ${date(r.ends_on)}`}
                {r.half_day && <div className="text-xs text-muted-foreground">{t('hr.leave.halfDay')}</div>}
              </TableCell>
              <TableCell className="text-right font-mono">{r.days}</TableCell>
              <TableCell className="text-sm">
                <LeaveStatusBadge status={r.status} />
                {r.decided_by && <div className="text-xs text-muted-foreground">{t('hr.leave.decidedBy', { name: r.decided_by.name ?? '—' })}{r.decision_note ? `: ${r.decision_note}` : ''}</div>}
              </TableCell>
              {actions && <TableCell className="text-right whitespace-nowrap">{actions(r)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
