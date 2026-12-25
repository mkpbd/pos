import { useState } from 'react'
import { PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCan } from '@/features/auth/use-auth'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { LeaveRequestDialog } from '@/features/hr/components/leave-request-dialog'
import { LeaveBalancesTable, LeaveRequestsTable } from '@/features/hr/components/leave-tables'
import { LEAVE_STATUSES, useDecideLeaveMutation, useLeaveRequestsQuery, useLeaveTypesQuery, useMyClockQuery, type LeaveRequest, type LeaveStatus } from '@/features/hr/api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

type Decision = 'approve' | 'reject' | 'cancel'
const ALL = '__all'

/** Approve / reject / cancel with an optional note. */
function DecisionDialog({ target, onClose }: { target: { request: LeaveRequest; decision: Decision } | null; onClose: () => void }) {
  const t = useT()
  const decide = useDecideLeaveMutation()
  const [note, setNote] = useState('')
  const name = target?.request.employee?.name ?? ''
  const close = () => { setNote(''); onClose() }

  return (
    <Dialog open={target !== null} onOpenChange={(o) => { if (!o && !decide.isPending) close() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{target && t(`hr.decide.title.${target.decision}`, { name })}</DialogTitle>
        </DialogHeader>
        <form
          id="leave-decision-form"
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (!target) return
            decide.mutate({ id: target.request.id, decision: target.decision, note: note.trim() || null }, {
              onSuccess: () => { toast.success(t(`hr.decide.done.${target.decision}`)); close() },
              onError: (err) => toast.error(errorMessage(err)),
            })
          }}
        >
          <Label htmlFor="leave-decision-note">{t('hr.decide.note')}</Label>
          <Input id="leave-decision-note" maxLength={255} placeholder={t('common.optional')} value={note} onChange={(e) => setNote(e.target.value)} />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={decide.isPending}>{t('common.close')}</Button>
          <Button type="submit" form="leave-decision-form" variant={target?.decision === 'approve' ? 'default' : 'destructive'} disabled={decide.isPending}>
            {target && t(`hr.decide.${target.decision}`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** My leave: balances per type, my requests, and a new request (leave.request, linked users). */
export function MyLeavePage() {
  const t = useT()
  const mine = useMyClockQuery()
  const employeeId = mine.data?.employee?.id
  const [year] = useState(() => new Date().getFullYear())
  const [page, setPage] = useState(1)
  const [requesting, setRequesting] = useState(false)
  const [cancelling, setCancelling] = useState<{ request: LeaveRequest; decision: Decision } | null>(null)
  const requests = useLeaveRequestsQuery({ page, employee_id: employeeId }, !!employeeId)

  return (
    <HrPage
      title={t('hr.leave.title')}
      description={t('hr.leave.description')}
      actions={employeeId && <PageItem id="create">{(words) => <Button onClick={() => setRequesting(true)}><PlusIcon data-icon="inline-start" /> {words(t('hr.leave.new'))}</Button>}</PageItem>}
    >
      <PagePart id="table">
        {mine.isPending ? (
          <LoadingState rows={3} />
        ) : mine.error ? (
          <ErrorState error={mine.error} onRetry={() => mine.refetch()} />
        ) : !employeeId ? (
          <EmptyState title={t('hr.leave.notLinked')} />
        ) : (
          <>
            <PagePart id="balances">
              <section className="flex flex-col gap-2">
                <PageItem id="heading"><h2 className="font-medium">{t('hr.balance.title', { year })}</h2></PageItem>
                <LeaveBalancesTable employeeId={employeeId} year={year} />
              </section>
            </PagePart>
            <section className="flex flex-col gap-2">
              <PageItem id="heading">{(words) => <h2 className="font-medium">{words(t('hr.leave.myRequests'))}</h2>}</PageItem>
              {requests.isPending ? (
                <LoadingState rows={2} />
              ) : requests.error ? (
                <ErrorState error={requests.error} onRetry={() => requests.refetch()} />
              ) : (
                <>
                  <LeaveRequestsTable
                    requests={requests.data.items}
                    showEmployee={false}
                    actions={(r) => (r.status === 'pending' || r.status === 'approved') && (
                      <Button variant="ghost" size="sm" onClick={() => setCancelling({ request: r, decision: 'cancel' })}>{t('hr.decide.cancel')}</Button>
                    )}
                  />
                  <PagePart id="pagination"><PaginationBar pagination={requests.data.pagination} onPageChange={setPage} /></PagePart>
                </>
              )}
            </section>
          </>
        )}
      </PagePart>
      <LeaveRequestDialog window="window.hr.leave-request" open={requesting} onClose={() => setRequesting(false)} />
      <DecisionDialog target={cancelling} onClose={() => setCancelling(null)} />
    </HrPage>
  )
}

/** Leave requests of accessible branches (leave.approve / hr.view); deciding needs leave.approve. */
export function LeaveRequestsPage() {
  const t = useT()
  const can = useCan()
  const canDecide = can('leave.approve')
  const types = useLeaveTypesQuery()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<LeaveStatus | typeof ALL>('pending')
  const [typeId, setTypeId] = useState(ALL)
  const [branchId, setBranchId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [target, setTarget] = useState<{ request: LeaveRequest; decision: Decision } | null>(null)
  const [requesting, setRequesting] = useState(false)
  const requests = useLeaveRequestsQuery({
    page,
    status: status === ALL ? undefined : status,
    leave_type_id: typeId === ALL ? undefined : typeId,
    branch_id: branchId || undefined,
    from: from || undefined,
    to: to || undefined,
  })
  const reset = <T,>(setter: (v: T) => void) => (v: T) => { setter(v); setPage(1) }

  return (
    <HrPage
      title={t('hr.requests.title')}
      description={t('hr.requests.description')}
      actions={canDecide && can('hr.view') && <PageItem id="create">{(words) => <Button variant="outline" onClick={() => setRequesting(true)}><PlusIcon data-icon="inline-start" /> {words(t('hr.leave.forStaff'))}</Button>}</PageItem>}
    >
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="status">
            <Select value={status} onValueChange={reset((v: string) => setStatus(v as LeaveStatus))}>
              <SelectTrigger className="w-40" aria-label={t('hr.filter.status')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('hr.filter.allStatuses')}</SelectItem>
                {LEAVE_STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`hr.leave.status.${s}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="leave_type">
            <Select value={typeId} onValueChange={reset(setTypeId)}>
              <SelectTrigger className="w-44" aria-label={t('hr.filter.leaveType')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('hr.filter.allLeaveTypes')}</SelectItem>
                {(types.data ?? []).map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="branch"><BranchSelect all value={branchId} onChange={reset(setBranchId)} label={t('hr.filter.branch')} /></PageItem>
          <PageItem id="from">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="leave-from">{words(t('hr.leave.from'))}</Label>
                <Input id="leave-from" type="date" className="w-40" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(1) }} />
              </div>
            )}
          </PageItem>
          <PageItem id="to">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="leave-to">{words(t('hr.leave.to'))}</Label>
                <Input id="leave-to" type="date" className="w-40" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(1) }} />
              </div>
            )}
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {requests.isPending ? (
          <LoadingState rows={4} />
        ) : requests.error ? (
          <ErrorState error={requests.error} onRetry={() => requests.refetch()} />
        ) : (
          <>
            <LeaveRequestsTable
              requests={requests.data.items}
              actions={canDecide ? (r) => {
                const name = r.employee?.name ?? ''
                return (
                  <>
                    {r.status === 'pending' && r.can_approve !== false && <Button variant="ghost" size="sm" aria-label={t('hr.decide.approveFor', { name })} onClick={() => setTarget({ request: r, decision: 'approve' })}>{t('hr.decide.approve')}</Button>}
                    {r.status === 'pending' && <Button variant="ghost" size="sm" aria-label={t('hr.decide.rejectFor', { name })} onClick={() => setTarget({ request: r, decision: 'reject' })}>{t('hr.decide.reject')}</Button>}
                    {(r.status === 'pending' || r.status === 'approved') && <Button variant="ghost" size="sm" aria-label={t('hr.decide.cancelFor', { name })} onClick={() => setTarget({ request: r, decision: 'cancel' })}>{t('hr.decide.cancel')}</Button>}
                  </>
                )
              } : undefined}
            />
            <PagePart id="pagination"><PaginationBar pagination={requests.data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
      <DecisionDialog target={target} onClose={() => setTarget(null)} />
      <LeaveRequestDialog window="window.hr.leave-for-staff" open={requesting} forStaff onClose={() => setRequesting(false)} />
    </HrPage>
  )
}
