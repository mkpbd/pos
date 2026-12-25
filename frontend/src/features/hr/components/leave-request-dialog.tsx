import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { isOpenForDesign } from '@/components/common/page-window-designs'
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
      <PagePart id="form">
      <PageFields as="form" id="leave-request-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {forStaff && (
          <FormField name="employee_id" label={t('hr.col.employee')} error={errors.employee_id} className="sm:col-span-2">
            {(label) => (
              <Select value={employeeId} onValueChange={setEmployeeId}>
                <SelectTrigger className="w-full" aria-label={label}><SelectValue placeholder={t('hr.clock.chooseEmployee')} /></SelectTrigger>
                <SelectContent>{(staff.data?.items ?? []).map((x) => <SelectItem key={x.id} value={x.id}>{x.name} ({x.code})</SelectItem>)}</SelectContent>
              </Select>
            )}
          </FormField>
        )}
        <FormField name="leave_type_id" label={t('hr.leave.type')} error={errors.leave_type_id} className="sm:col-span-2">
          {(label) => (
            <Select value={typeId} onValueChange={setTypeId}>
              <SelectTrigger className="w-full" aria-label={label}><SelectValue placeholder={types.isPending ? t('common.loadingEllipsis') : t('hr.leave.chooseType')} /></SelectTrigger>
              <SelectContent>{(types.data ?? []).filter((x) => x.is_active).map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </FormField>
        <FormField name="starts_on" label={t('hr.leave.from')} error={errors.starts_on}>
          <Input type="date" value={from} onChange={(e) => { const v = e.target.value || from; setFrom(v); if (to < v) setTo(v) }} />
        </FormField>
        <FormField name="ends_on" label={t('hr.leave.to')} error={errors.ends_on}>
          <Input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value || to)} />
        </FormField>
        {/* The count of days says what was chosen: it shows whatever the design does with the tick box. */}
        <PageItem id="half_day" stays>
          {(words) => (
            <div className="flex flex-col gap-1 sm:col-span-2">
              <div className="flex items-center gap-2">
                <Checkbox id="leave-half-day" checked={halfDay} disabled={from !== to} onCheckedChange={(v) => setHalfDay(v === true)} />
                <Label htmlFor="leave-half-day" className="font-normal">{words(t('hr.leave.halfDay'))}</Label>
              </div>
              {errors.half_day && <p className="text-sm text-destructive">{errors.half_day}</p>}
              <p className="text-sm text-muted-foreground" data-testid="leave-day-count">{halfDay ? t('hr.leave.halfDayCount') : t('hr.leave.calendarDays', { count: days })}</p>
            </div>
          )}
        </PageItem>
        <FormField name="reason" label={t('hr.leave.reason')} error={errors.reason} className="sm:col-span-2">
          <Textarea rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </PageFields>
      {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
      </PagePart>
      <DialogFooter>
        <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onDone} disabled={request.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
        <PageItem id="submit">
          {(words) => (
            <Button type="submit" form="leave-request-form" disabled={request.isPending}>
              {request.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {words(t('hr.leave.submit'))}
            </Button>
          )}
        </PageItem>
      </DialogFooter>
    </>
  )
}

/** `window`: which window it is on its page, so it can have a design of its own there (features/app-designs/windows.ts). */
export function LeaveRequestDialog({ window, open, forStaff = false, onClose }: { window?: string; open: boolean; forStaff?: boolean; onClose: () => void }) {
  return (
    <Dialog window={window} open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-lg">{(open || isOpenForDesign(window)) && <LeaveRequestForm forStaff={forStaff} onDone={onClose} />}</DialogContent>
    </Dialog>
  )
}
