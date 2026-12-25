import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useBackTo } from '@/lib/use-url-filters'
import { ArrowLeftIcon, LogOutIcon, PencilIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { InDesignOrder, PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { isOpenForDesign } from '@/components/common/page-window-designs'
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
    <Dialog window="window.hr.leave-company" open={open} onOpenChange={(o) => { if (!o && !leave.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('hr.leaveCompany.title', { name: employee.name })}</DialogTitle>
          <DialogDescription>{t('hr.leaveCompany.description')}</DialogDescription>
        </DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="leave-company-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormField name="left_on" label={t('hr.leaveCompany.lastDay')} error={errors.left_on}>
            <Input type="date" min={employee.joined_on} value={leftOn} onChange={(e) => setLeftOn(e.target.value || leftOn)} />
          </FormField>
          <FormField name="status" label={t('hr.leaveCompany.kind')} error={errors.status}>
            {(label) => (
              <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
                <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="resigned">{t('hr.employeeStatus.resigned')}</SelectItem>
                  <SelectItem value="terminated">{t('hr.employeeStatus.terminated')}</SelectItem>
                </SelectContent>
              </Select>
            )}
          </FormField>
          <FormField name="reason" label={t('hr.leaveCompany.reason')} error={errors.reason}>
            <Input maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onClose} disabled={leave.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">{(words) => <Button type="submit" form="leave-company-form" variant="destructive" disabled={leave.isPending}>{words(t('hr.leaveCompany.submit'))}</Button>}</PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A label and its value. The `<div>` around them is the item's own: a page design sets its width there. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children || '—'}</dd>
    </>
  )
}

function Details({ e }: { e: EmployeeDetail }) {
  const t = useT()
  const { date } = useI18n()
  const money = useMoney()
  return (
    <div className="flex flex-col gap-4">
      {e.numbers_masked && <PageItem id="note">{(words) => <p className="text-sm text-muted-foreground">{words(t('hr.profile.masked'))}</p>}</PageItem>}
      <PageFields as="dl" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <PageItem id="name_bn">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.nameBn'))}>{e.name_bn}</Field></div>}</PageItem>
        <PageItem id="phone">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.phone'))}><span className="font-mono">{e.phone}</span></Field></div>}</PageItem>
        <PageItem id="email">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.email'))}>{e.email}</Field></div>}</PageItem>
        <PageItem id="nid">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.nid'))}><span className="font-mono">{e.nid}</span></Field></div>}</PageItem>
        <PageItem id="date_of_birth">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.dateOfBirth'))}>{e.date_of_birth && date(e.date_of_birth)}</Field></div>}</PageItem>
        <PageItem id="gender">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.gender'))}>{e.gender && t(`hr.gender.${e.gender}`)}</Field></div>}</PageItem>
        <PageItem id="branch">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.branch'))}>{e.branch.name}</Field></div>}</PageItem>
        <PageItem id="department">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.department'))}>{e.department?.name}</Field></div>}</PageItem>
        <PageItem id="designation">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.designation'))}>{e.designation?.name}</Field></div>}</PageItem>
        <PageItem id="employment_type">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.employmentType'))}>{t(`hr.employmentType.${e.employment_type}`)}</Field></div>}</PageItem>
        <PageItem id="joined_on">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.joinedOn'))}>{date(e.joined_on)}</Field></div>}</PageItem>
        <PageItem id="confirmed_on">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.confirmedOn'))}>{e.confirmed_on && date(e.confirmed_on)}</Field></div>}</PageItem>
        <PageItem id="user">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.user'))}>{e.user?.name ?? t('hr.user.none')}</Field></div>}</PageItem>
        <PageItem id="emergency_contact">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.emergencyName'))}>{[e.emergency_contact.name, e.emergency_contact.phone].filter(Boolean).join(' · ')}</Field></div>}</PageItem>
        <PageItem id="payment_method">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.paymentMethod'))}>{t(`hr.payment.${e.payment_method}`)}</Field></div>}</PageItem>
        {e.gross_salary !== undefined && (
          <PageItem id="gross_salary">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.col.grossSalary'))}>{e.gross_salary && <span className="font-mono">{money(e.gross_salary)}</span>}</Field></div>}</PageItem>
        )}
        <PageItem id="bank_name">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.bankName'))}>{e.bank_name}</Field></div>}</PageItem>
        <PageItem id="bank_account">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.bankAccount'))}><span className="font-mono">{e.bank_account}</span></Field></div>}</PageItem>
        <PageItem id="mobile_wallet">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.mobileWallet'))}><span className="font-mono">{e.mobile_wallet}</span></Field></div>}</PageItem>
        <PageItem id="address">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.address'))}>{e.address}</Field></div>}</PageItem>
        <PageItem id="notes">{(words) => <div className="flex flex-col gap-0.5"><Field label={words(t('hr.field.notes'))}>{e.notes}</Field></div>}</PageItem>
      </PageFields>
      {e.left_on && <PageItem id="left"><p className="text-sm">{t('hr.profile.left', { date: date(e.left_on), reason: e.leaving_reason ?? '—' })}</p></PageItem>}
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
  const counts: [id: string, label: string, value: string | number][] = [
    ['present', t('hr.summary.present'), row.present], ['late', t('hr.summary.late'), row.late], ['half_day', t('hr.summary.halfDay'), row.half_day], ['absent', t('hr.summary.absent'), row.absent],
    ['leave_paid', t('hr.summary.paidLeave'), row.leave_paid], ['leave_unpaid', t('hr.summary.unpaidLeave'), row.leave_unpaid], ['holidays', t('hr.summary.holidays'), row.holidays], ['weekly_off', t('hr.summary.weeklyOff'), row.weekly_off],
    ['worked_hours', t('hr.summary.workedHours'), row.worked_hours], ['overtime_hours', t('hr.summary.overtimeHours'), row.overtime_hours],
  ]
  return (
    <div className="flex flex-col gap-4">
      <PageItem id="month"><p className="text-sm text-muted-foreground">{t('hr.profile.thisMonth', { month })}</p></PageItem>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <InDesignOrder>
          {counts.map(([id, label, value]) => (
            <PageItem key={id} id={id}>{(words) => <div className="flex flex-col gap-0.5"><Field label={words(label)}><span className="font-mono">{value}</span></Field></div>}</PageItem>
          ))}
        </InDesignOrder>
      </dl>
      <PageItem id="days">
        <div className="flex flex-wrap gap-1" aria-label={t('hr.profile.dayStrip')}>
          {Object.entries(days).map(([day, letter]) => (
            <span key={day} title={day} className="flex size-8 flex-col items-center justify-center rounded border text-[10px] leading-tight">
              <span className="text-muted-foreground">{day.slice(8)}</span>
              <span className="font-medium">{letter ?? ''}</span>
            </span>
          ))}
        </div>
      </PageItem>
    </div>
  )
}

function EmployeeLeave({ e }: { e: EmployeeDetail }) {
  const t = useT()
  const [year] = useState(() => new Date().getFullYear())
  const requests = useLeaveRequestsQuery({ page: 1, employee_id: e.id })
  return (
    <PageLayout className="flex flex-col gap-6">
      <PagePart id="balances">
        <section className="flex flex-col gap-2">
          <PageItem id="heading"><h2 className="font-medium">{t('hr.balance.title', { year })}</h2></PageItem>
          <LeaveBalancesTable employeeId={e.id} year={year} />
        </section>
      </PagePart>
      <PagePart id="table">
        <section className="flex flex-col gap-2">
          <PageItem id="heading">{(words) => <h2 className="font-medium">{words(t('hr.profile.requests'))}</h2>}</PageItem>
          {requests.isPending ? <LoadingState rows={2} /> : requests.error ? <ErrorState error={requests.error} /> : <LeaveRequestsTable requests={requests.data.items} showEmployee={false} />}
        </section>
      </PagePart>
    </PageLayout>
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
          <PageItem id="back">{(words) => <Button variant="ghost" asChild><Link to={backTo}><ArrowLeftIcon data-icon="inline-start" /> {words(t('hr.profile.back'))}</Link></Button>}</PageItem>
          {e && can('hr.manage') && <PageItem id="edit">{(words) => <Button variant="outline" onClick={() => setEditing(true)}><PencilIcon data-icon="inline-start" /> {words(t('hr.profile.edit'))}</Button>}</PageItem>}
          {e && employed && can('hr.manage') && <PageItem id="leave_company">{(words) => <Button variant="outline" onClick={() => setLeaving(true)}><LogOutIcon data-icon="inline-start" /> {words(t('hr.leaveCompany.open'))}</Button>}</PageItem>}
        </>
      }
    >
      {isPending ? (
        <PagePart id="details"><LoadingState rows={4} /></PagePart>
      ) : error ? (
        <PagePart id="details"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>
      ) : (
        <>
          <PagePart id="status">
            <PageItems className="flex flex-wrap items-center gap-2">
              <PageItem id="status"><Badge variant={STATUS_VARIANT[e.status]}>{t(`hr.employeeStatus.${e.status}`)}</Badge></PageItem>
              <PageItem id="branch"><span className="text-sm text-muted-foreground">{e.branch.name}</span></PageItem>
            </PageItems>
          </PagePart>
          {/* On the page builder's canvas of the salary window the tab it is opened from is the one that shows. */}
          <Tabs defaultValue={isOpenForDesign('window.hr.salary') ? 'salary' : 'details'}>
            <PagePart id="profile_tabs">
              <TabsList>
                <InDesignOrder>
                  <PageItem id="details">{(words) => <TabsTrigger value="details">{words(t('hr.profile.details'))}</TabsTrigger>}</PageItem>
                  {can('attendance.view') && <PageItem id="attendance">{(words) => <TabsTrigger value="attendance">{words(t('hr.profile.attendance'))}</TabsTrigger>}</PageItem>}
                  <PageItem id="leave">{(words) => <TabsTrigger value="leave">{words(t('hr.profile.leave'))}</TabsTrigger>}</PageItem>
                  {can('payroll.view') && <PageItem id="salary">{(words) => <TabsTrigger value="salary">{words(t('hr.profile.salary'))}</TabsTrigger>}</PageItem>}
                </InDesignOrder>
              </TabsList>
            </PagePart>
            <TabsContent value="details" className="pt-4"><PagePart id="details"><Details e={e} /></PagePart></TabsContent>
            {can('attendance.view') && <TabsContent value="attendance" className="pt-4"><PagePart id="attendance"><MonthAttendance e={e} /></PagePart></TabsContent>}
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
