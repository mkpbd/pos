import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useBackTo } from '@/lib/use-url-filters'
import { ArrowLeftIcon, LogOutIcon, PencilIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCan } from '@/features/auth/use-auth'
import { EmployeeFormDialog } from '@/features/hr/components/employee-form'
import { HrPage } from '@/features/hr/components/hr-shell'
import { SalaryTab } from '@/features/hr/components/salary-tab'
import { useMoney } from '@/features/hr/payroll-helpers'
import { todayIso } from '@/features/hr/helpers'
import { LeaveBalancesTable, LeaveRequestsTable } from '@/features/hr/components/leave-tables'
import { STATUS_VARIANT } from '@/features/hr/helpers'
import { useAttendanceSummaryQuery, useEmployeeQuery, useLeaveCompanyMutation, useLeaveRequestsQuery, useMonthSheetQuery, type EmployeeDetail } from '@/features/hr/api'
import { fieldErrorMap } from '@/lib/forms'
import { useI18n, useT } from '@/i18n/use-i18n'

function LeaveCompanyDialog({ employee, open, onClose }: { employee: EmployeeDetail; open: boolean; onClose: () => void }) {
  const t = useT()
  const leave = useLeaveCompanyMutation()
  const [leftOn, setLeftOn] = useState(todayIso)
  const [status, setStatus] = useState<'resigned' | 'terminated'>('resigned')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!reason.trim()) return setErrors({ reason: t('hr.form.error.required') })
    leave.mutate({ id: employee.id, left_on: leftOn, status, reason: reason.trim() }, {
      onSuccess: () => { toast.success(t('hr.leaveCompany.done', { name: employee.name })); onClose() },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !leave.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('hr.leaveCompany.title', { name: employee.name })}</DialogTitle>
          <DialogDescription>{t('hr.leaveCompany.description')}</DialogDescription>
        </DialogHeader>
        <form id="leave-company-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormField label={t('hr.leaveCompany.lastDay')} error={errors.left_on}>
            <Input type="date" min={employee.joined_on} value={leftOn} onChange={(e) => setLeftOn(e.target.value || leftOn)} />
          </FormField>
          <FormField label={t('hr.leaveCompany.kind')} error={errors.status}>
            <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
              <SelectTrigger className="w-full" aria-label={t('hr.leaveCompany.kind')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="resigned">{t('hr.employeeStatus.resigned')}</SelectItem>
                <SelectItem value="terminated">{t('hr.employeeStatus.terminated')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t('hr.leaveCompany.reason')} error={errors.reason}>
            <Input maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={leave.isPending}>{t('common.cancel')}</Button>
          <Button type="submit" form="leave-company-form" variant="destructive" disabled={leave.isPending}>{t('hr.leaveCompany.submit')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children || '—'}</dd>
    </div>
  )
}

function Details({ e }: { e: EmployeeDetail }) {
  const t = useT()
  const { date } = useI18n()
  const money = useMoney()
  return (
    <div className="flex flex-col gap-4">
      {e.numbers_masked && <p className="text-sm text-muted-foreground">{t('hr.profile.masked')}</p>}
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={t('hr.field.nameBn')}>{e.name_bn}</Field>
        <Field label={t('hr.field.phone')}><span className="font-mono">{e.phone}</span></Field>
        <Field label={t('hr.field.email')}>{e.email}</Field>
        <Field label={t('hr.field.nid')}><span className="font-mono">{e.nid}</span></Field>
        <Field label={t('hr.field.dateOfBirth')}>{e.date_of_birth && date(e.date_of_birth)}</Field>
        <Field label={t('hr.field.gender')}>{e.gender && t(`hr.gender.${e.gender}`)}</Field>
        <Field label={t('hr.field.branch')}>{e.branch.name}</Field>
        <Field label={t('hr.field.department')}>{e.department?.name}</Field>
        <Field label={t('hr.field.designation')}>{e.designation?.name}</Field>
        <Field label={t('hr.field.employmentType')}>{t(`hr.employmentType.${e.employment_type}`)}</Field>
        <Field label={t('hr.field.joinedOn')}>{date(e.joined_on)}</Field>
        <Field label={t('hr.field.confirmedOn')}>{e.confirmed_on && date(e.confirmed_on)}</Field>
        <Field label={t('hr.field.user')}>{e.user?.name ?? t('hr.user.none')}</Field>
        <Field label={t('hr.field.emergencyName')}>{[e.emergency_contact.name, e.emergency_contact.phone].filter(Boolean).join(' · ')}</Field>
        <Field label={t('hr.field.paymentMethod')}>{t(`hr.payment.${e.payment_method}`)}</Field>
        {e.gross_salary !== undefined && <Field label={t('hr.col.grossSalary')}>{e.gross_salary && <span className="font-mono">{money(e.gross_salary)}</span>}</Field>}
        <Field label={t('hr.field.bankName')}>{e.bank_name}</Field>
        <Field label={t('hr.field.bankAccount')}><span className="font-mono">{e.bank_account}</span></Field>
        <Field label={t('hr.field.mobileWallet')}><span className="font-mono">{e.mobile_wallet}</span></Field>
        <Field label={t('hr.field.address')}>{e.address}</Field>
        <Field label={t('hr.field.notes')}>{e.notes}</Field>
      </dl>
      {e.left_on && <p className="text-sm">{t('hr.profile.left', { date: date(e.left_on), reason: e.leaving_reason ?? '—' })}</p>}
    </div>
  )
}

/** This month: the counts (summary) and the day strip (month sheet) of this employee. */
function MonthAttendance({ e }: { e: EmployeeDetail }) {
  const t = useT()
  const month = todayIso().slice(0, 7)
  const summary = useAttendanceSummaryQuery(e.branch.id, month)
  const sheet = useMonthSheetQuery(e.branch.id, month)
  if (summary.isPending || sheet.isPending) return <LoadingState rows={2} />
  if (summary.error) return <ErrorState error={summary.error} onRetry={() => summary.refetch()} />
  const row = summary.data.find((r) => r.employee_id === e.id)
  const days = sheet.data?.employees.find((x) => x.id === e.id)?.days ?? {}
  if (!row) return <EmptyState title={t('hr.profile.noAttendance')} />
  const counts: [string, string | number][] = [
    [t('hr.summary.present'), row.present], [t('hr.summary.late'), row.late], [t('hr.summary.halfDay'), row.half_day], [t('hr.summary.absent'), row.absent],
    [t('hr.summary.paidLeave'), row.leave_paid], [t('hr.summary.unpaidLeave'), row.leave_unpaid], [t('hr.summary.holidays'), row.holidays], [t('hr.summary.weeklyOff'), row.weekly_off],
    [t('hr.summary.workedHours'), row.worked_hours], [t('hr.summary.overtimeHours'), row.overtime_hours],
  ]
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('hr.profile.thisMonth', { month })}</p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {counts.map(([label, value]) => <Field key={label} label={label}><span className="font-mono">{value}</span></Field>)}
      </dl>
      <div className="flex flex-wrap gap-1" aria-label={t('hr.profile.dayStrip')}>
        {Object.entries(days).map(([day, letter]) => (
          <span key={day} title={day} className="flex size-8 flex-col items-center justify-center rounded border text-[10px] leading-tight">
            <span className="text-muted-foreground">{day.slice(8)}</span>
            <span className="font-medium">{letter ?? ''}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

function EmployeeLeave({ e }: { e: EmployeeDetail }) {
  const t = useT()
  const [year] = useState(() => new Date().getFullYear())
  const requests = useLeaveRequestsQuery({ page: 1, employee_id: e.id })
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h2 className="font-medium">{t('hr.balance.title', { year })}</h2>
        <LeaveBalancesTable employeeId={e.id} year={year} />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-medium">{t('hr.profile.requests')}</h2>
        {requests.isPending ? <LoadingState rows={2} /> : requests.error ? <ErrorState error={requests.error} /> : <LeaveRequestsTable requests={requests.data.items} showEmployee={false} />}
      </section>
    </div>
  )
}

export function EmployeePage() {
  const { employeeId = '' } = useParams()
  const backTo = useBackTo('/hr/employees')
  const t = useT()
  const can = useCan()
  const { data: e, error, isPending, refetch } = useEmployeeQuery(employeeId)
  const [editing, setEditing] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const employed = e?.status === 'active' || e?.status === 'on_leave'

  return (
    <HrPage
      title={e?.name ?? t('hr.employees.title')}
      description={e ? `${e.code}${e.designation?.name ? ` · ${e.designation.name}` : ''}` : undefined}
      actions={
        <>
          <Button variant="ghost" asChild><Link to={backTo}><ArrowLeftIcon data-icon="inline-start" /> {t('hr.profile.back')}</Link></Button>
          {e && can('hr.manage') && <Button variant="outline" onClick={() => setEditing(true)}><PencilIcon data-icon="inline-start" /> {t('hr.profile.edit')}</Button>}
          {e && employed && can('hr.manage') && <Button variant="outline" onClick={() => setLeaving(true)}><LogOutIcon data-icon="inline-start" /> {t('hr.leaveCompany.open')}</Button>}
        </>
      }
    >
      {isPending ? (
        <LoadingState rows={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={STATUS_VARIANT[e.status]}>{t(`hr.employeeStatus.${e.status}`)}</Badge>
            <span className="text-sm text-muted-foreground">{e.branch.name}</span>
          </div>
          <Tabs defaultValue="details">
            <TabsList>
              <TabsTrigger value="details">{t('hr.profile.details')}</TabsTrigger>
              {can('attendance.view') && <TabsTrigger value="attendance">{t('hr.profile.attendance')}</TabsTrigger>}
              <TabsTrigger value="leave">{t('hr.profile.leave')}</TabsTrigger>
              {can('payroll.view') && <TabsTrigger value="salary">{t('hr.profile.salary')}</TabsTrigger>}
            </TabsList>
            <TabsContent value="details" className="pt-4"><Details e={e} /></TabsContent>
            {can('attendance.view') && <TabsContent value="attendance" className="pt-4"><MonthAttendance e={e} /></TabsContent>}
            <TabsContent value="leave" className="pt-4"><EmployeeLeave e={e} /></TabsContent>
            {can('payroll.view') && <TabsContent value="salary" className="pt-4"><SalaryTab employeeId={e.id} /></TabsContent>}
          </Tabs>
          <EmployeeFormDialog open={editing} employee={e} onClose={() => setEditing(false)} />
          {employed && <LeaveCompanyDialog employee={e} open={leaving} onClose={() => setLeaving(false)} />}
        </>
      )}
    </HrPage>
  )
}
