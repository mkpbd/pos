import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { calendarDays, todayIso } from '@/features/hr/helpers'
import { useEmployeesQuery, useLeaveTypesQuery, useRequestLeaveMutation } from '@/features/hr/api'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { fieldErrorMap } from '@/lib/forms'
import { useT } from '@/i18n/use-i18n'


/**
 * A leave request: for the caller's own linked employee, or (`forStaff`, leave.approve + hr.view)
 * for an employee chosen here. There is no preview endpoint, so the working-day count (without
 * weekly offs and holidays) is the server's answer after sending; before that the calendar days show.
 */
function LeaveRequestForm({ forStaff, onDone }: { forStaff: boolean; onDone: () => void }) {
  const t = useT()
  const types = useLeaveTypesQuery()
  const staff = useEmployeesQuery({ page: 1, per_page: 100, status: 'active' }, forStaff)
  const request = useRequestLeaveMutation()
  const [employeeId, setEmployeeId] = useState('')
  const [typeId, setTypeId] = useState('')
  const [from, setFrom] = useState(todayIso)
  const [to, setTo] = useState(todayIso)
  const [halfDay, setHalfDay] = useState(false)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const days = calendarDays(from, to)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (forStaff && !employeeId) local.employee_id = t('hr.form.error.required')
    if (!typeId) local.leave_type_id = t('hr.leave.error.type')
    if (to < from) local.ends_on = t('hr.leave.error.to')
    if (halfDay && from !== to) local.half_day = t('hr.leave.error.half')
    setErrors(local)
    if (Object.keys(local).length > 0) return
    request.mutate(
      { employee_id: forStaff ? employeeId : undefined, leave_type_id: typeId, starts_on: from, ends_on: to, half_day: halfDay, reason: reason.trim() || null },
      {
        onSuccess: (r) => { toast.success(t('hr.leave.sent', { days: r.days })); onDone() },
        onError: (err) => setErrors(err instanceof ApiError && err.code === 'VALIDATION_FAILED' ? fieldErrorMap(err) : { form: errorMessage(err) }),
      },
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{forStaff ? t('hr.leave.forStaff') : t('hr.leave.new')}</DialogTitle>
        <DialogDescription>{t('hr.leave.countNote')}</DialogDescription>
      </DialogHeader>
      <form id="leave-request-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {forStaff && (
          <FormField label={t('hr.col.employee')} error={errors.employee_id} className="sm:col-span-2">
            <Select value={employeeId} onValueChange={setEmployeeId}>
              <SelectTrigger className="w-full" aria-label={t('hr.col.employee')}><SelectValue placeholder={t('hr.clock.chooseEmployee')} /></SelectTrigger>
              <SelectContent>{(staff.data?.items ?? []).map((x) => <SelectItem key={x.id} value={x.id}>{x.name} ({x.code})</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
        )}
        <FormField label={t('hr.leave.type')} error={errors.leave_type_id} className="sm:col-span-2">
          <Select value={typeId} onValueChange={setTypeId}>
            <SelectTrigger className="w-full" aria-label={t('hr.leave.type')}><SelectValue placeholder={types.isPending ? t('common.loadingEllipsis') : t('hr.leave.chooseType')} /></SelectTrigger>
            <SelectContent>{(types.data ?? []).filter((x) => x.is_active).map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent>
          </Select>
        </FormField>
        <FormField label={t('hr.leave.from')} error={errors.starts_on}>
          <Input type="date" value={from} onChange={(e) => { const v = e.target.value || from; setFrom(v); if (to < v) setTo(v) }} />
        </FormField>
        <FormField label={t('hr.leave.to')} error={errors.ends_on}>
          <Input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value || to)} />
        </FormField>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <div className="flex items-center gap-2">
            <Checkbox id="leave-half-day" checked={halfDay} disabled={from !== to} onCheckedChange={(v) => setHalfDay(v === true)} />
            <Label htmlFor="leave-half-day" className="font-normal">{t('hr.leave.halfDay')}</Label>
          </div>
          {errors.half_day && <p className="text-sm text-destructive">{errors.half_day}</p>}
          <p className="text-sm text-muted-foreground" data-testid="leave-day-count">{halfDay ? t('hr.leave.halfDayCount') : t('hr.leave.calendarDays', { count: days })}</p>
        </div>
        <FormField label={t('hr.leave.reason')} error={errors.reason} className="sm:col-span-2">
          <Textarea rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </form>
      {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={request.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="leave-request-form" disabled={request.isPending}>
          {request.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('hr.leave.submit')}
        </Button>
      </DialogFooter>
    </>
  )
}

export function LeaveRequestDialog({ open, forStaff = false, onClose }: { open: boolean; forStaff?: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-lg">{open && <LeaveRequestForm forStaff={forStaff} onDone={onClose} />}</DialogContent>
    </Dialog>
  )
}
