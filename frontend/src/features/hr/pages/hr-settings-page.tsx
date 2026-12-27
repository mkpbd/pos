import { useState } from 'react'
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { HrPage } from '@/features/hr/components/hr-shell'
import {
  useDeleteLeaveTypeMutation,
  useHrSettingsQuery,
  useLeaveTypesQuery,
  useSaveBranchOffDaysMutation,
  useSaveHrSettingsMutation,
  useSaveLeaveTypeMutation,
  type HrSettings,
  type LeaveType,
  type PayrollSettings,
} from '@/features/hr/api'
import { errorMessage } from '@/i18n/api-errors'
import { fieldErrorMap } from '@/lib/forms'
import { useT } from '@/i18n/use-i18n'
import type { AdminMessageKey } from '@/i18n/types'

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const
const DECIMAL_1 = /^\d{1,3}(\.\d)?$/

function DayChecks({ value, onChange, idPrefix, disabled = false }: { value: number[]; onChange: (days: number[]) => void; idPrefix: string; disabled?: boolean }) {
  const t = useT()
  return (
    <div className="flex flex-wrap gap-3">
      {WEEKDAYS.map((d) => (
        <div key={d} className="flex items-center gap-1.5">
          <Checkbox
            id={`${idPrefix}-${d}`}
            disabled={disabled}
            checked={value.includes(d)}
            onCheckedChange={(on) => onChange(on === true ? [...value, d].sort((a, b) => a - b) : value.filter((x) => x !== d))}
          />
          <Label htmlFor={`${idPrefix}-${d}`} className="font-normal">{t(`hr.weekday.${d}`)}</Label>
        </div>
      ))}
    </div>
  )
}

function GeneralCard({ settings }: { settings: HrSettings }) {
  const t = useT()
  const save = useSaveHrSettingsMutation()
  const [draft, setDraft] = useState({
    weekly_off_days: settings.weekly_off_days,
    work_starts_at: settings.work_starts_at,
    work_hours_per_day: settings.work_hours_per_day,
    late_after_minutes: String(settings.late_after_minutes),
    half_day_after_minutes: String(settings.half_day_after_minutes),
    earned_leave_days_per: String(settings.earned_leave_days_per),
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    const int = (key: 'late_after_minutes' | 'half_day_after_minutes' | 'earned_leave_days_per', min: number, max: number) => {
      const n = Number(draft[key])
      if (!/^\d+$/.test(draft[key].trim()) || n < min || n > max) local[key] = t('hr.settings.error.range', { min, max })
    }
    int('late_after_minutes', 0, 600)
    int('half_day_after_minutes', 0, 1440)
    int('earned_leave_days_per', 1, 366)
    const hours = Number(draft.work_hours_per_day)
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(draft.work_hours_per_day.trim()) || hours <= 0 || hours > 24) local.work_hours_per_day = t('hr.settings.error.hours')
    if (draft.weekly_off_days.length > 6) local.weekly_off_days = t('hr.settings.error.offDays')
    setErrors(local)
    if (Object.keys(local).length > 0) return
    save.mutate({
      weekly_off_days: draft.weekly_off_days,
      work_starts_at: draft.work_starts_at,
      work_hours_per_day: draft.work_hours_per_day.trim(),
      late_after_minutes: Number(draft.late_after_minutes),
      half_day_after_minutes: Number(draft.half_day_after_minutes),
      earned_leave_days_per: Number(draft.earned_leave_days_per),
    }, {
      onSuccess: () => toast.success(t('hr.settings.saved')),
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <Card>
      <CardHead title={t('hr.settings.general')} />
      <CardContent>
        <PageFields as="form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <PageItem id="weekly_off_days" stays={!!errors.weekly_off_days}>
            {(words) => (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="text-sm font-medium">{words(t('hr.settings.weeklyOff'))}</span>
                <DayChecks idPrefix="org-off" value={draft.weekly_off_days} onChange={(weekly_off_days) => set({ weekly_off_days })} />
                {errors.weekly_off_days && <p className="text-sm text-destructive">{errors.weekly_off_days}</p>}
              </div>
            )}
          </PageItem>
          <FormField name="work_starts_at" label={t('hr.settings.workStarts')} error={errors.work_starts_at}>
            <Input type="time" value={draft.work_starts_at} onChange={(e) => set({ work_starts_at: e.target.value || draft.work_starts_at })} />
          </FormField>
          <FormField name="work_hours_per_day" label={t('hr.settings.workHours')} error={errors.work_hours_per_day}>
            <Input inputMode="decimal" value={draft.work_hours_per_day} onChange={(e) => set({ work_hours_per_day: e.target.value })} />
          </FormField>
          <FormField name="late_after_minutes" label={t('hr.settings.lateAfter')} error={errors.late_after_minutes}>
            <Input inputMode="numeric" value={draft.late_after_minutes} onChange={(e) => set({ late_after_minutes: e.target.value })} />
          </FormField>
          <FormField name="half_day_after_minutes" label={t('hr.settings.halfDayAfter')} error={errors.half_day_after_minutes}>
            <Input inputMode="numeric" value={draft.half_day_after_minutes} onChange={(e) => set({ half_day_after_minutes: e.target.value })} />
          </FormField>
          <FormField name="earned_leave_days_per" label={t('hr.settings.earnedPer')} error={errors.earned_leave_days_per}>
            <Input inputMode="numeric" value={draft.earned_leave_days_per} onChange={(e) => set({ earned_leave_days_per: e.target.value })} />
          </FormField>
          {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
          <PageItem id="save">{(words) => <Button type="submit" className="justify-self-start sm:col-span-2" disabled={save.isPending}>{words(t('hr.settings.save'))}</Button>}</PageItem>
        </PageFields>
      </CardContent>
    </Card>
  )
}

function BranchRow({ branch, orgDays }: { branch: HrSettings['branches'][number]; orgDays: number[] }) {
  const t = useT()
  const save = useSaveBranchOffDaysMutation()
  const [own, setOwn] = useState(branch.weekly_off_days !== null)
  const [days, setDays] = useState(branch.weekly_off_days ?? orgDays)
  const changed = own !== (branch.weekly_off_days !== null) || (own && JSON.stringify(days) !== JSON.stringify(branch.weekly_off_days))

  return (
    <TableRow>
      <TableCell className="font-medium">{branch.name}</TableCell>
      <TableCell>
        <PageItem id="own_days">
          {(words) => (
            <div className="flex items-center gap-2">
              <Switch id={`own-${branch.id}`} checked={own} onCheckedChange={setOwn} />
              <Label htmlFor={`own-${branch.id}`} className="font-normal">{words(t('hr.settings.ownDays'))}</Label>
            </div>
          )}
        </PageItem>
      </TableCell>
      <TableCell><DayChecks idPrefix={`off-${branch.id}`} disabled={!own} value={own ? days : orgDays} onChange={setDays} /></TableCell>
      <TableCell>
        <Button
          size="sm"
          variant="outline"
          disabled={!changed || save.isPending || (own && days.length > 6)}
          aria-label={t('hr.settings.saveBranch', { name: branch.name })}
          onClick={() => save.mutate({ branchId: branch.id, days: own ? days : null }, {
            onSuccess: () => toast.success(t('hr.settings.branchSaved', { name: branch.name })),
            onError: (err) => toast.error(errorMessage(err)),
          })}
        >
          {t('common.save')}
        </Button>
      </TableCell>
    </TableRow>
  )
}

type TypeDraft = { name: string; code: string; paid: boolean; days_per_year: string; accrual: 'fixed' | 'earned'; carry_forward_max: string; requires_document: boolean; is_active: boolean }

function LeaveTypeDialog({ type, onClose }: { type: LeaveType | null | undefined; onClose: () => void }) {
  const t = useT()
  const save = useSaveLeaveTypeMutation()
  const [draft, setDraft] = useState<TypeDraft>({
    name: type?.name ?? '', code: type?.code ?? '', paid: type?.paid ?? true, days_per_year: type?.days_per_year ?? '', accrual: type?.accrual ?? 'fixed',
    carry_forward_max: type?.carry_forward_max ?? '', requires_document: type?.requires_document ?? false, is_active: type?.is_active ?? true,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<TypeDraft>) => setDraft((d) => ({ ...d, ...patch }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!draft.name.trim()) local.name = t('hr.form.error.required')
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(draft.code.trim())) local.code = t('hr.settings.error.code')
    for (const key of ['days_per_year', 'carry_forward_max'] as const) {
      const v = draft[key].trim()
      if (v !== '' && (!DECIMAL_1.test(v) || Number(v) > 366)) local[key] = t('hr.settings.error.days')
    }
    setErrors(local)
    if (Object.keys(local).length > 0) return
    const input = {
      ...draft,
      name: draft.name.trim(),
      code: draft.code.trim(),
      days_per_year: draft.days_per_year.trim() || null,
      carry_forward_max: draft.carry_forward_max.trim() || null,
    }
    save.mutate({ id: type?.id, input }, {
      onSuccess: (saved) => { toast.success(t('hr.settings.typeSaved', { name: saved.name })); onClose() },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <>
      <DialogHeader><DialogTitle>{type ? t('hr.settings.editType', { name: type.name }) : t('hr.settings.newType')}</DialogTitle></DialogHeader>
      <PagePart id="form">
      <PageFields as="form" id="leave-type-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <FormField name="name" label={t('hr.settings.typeName')} error={errors.name}><Input maxLength={100} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></FormField>
        <FormField name="code" label={t('hr.settings.typeCode')} error={errors.code}><Input maxLength={20} className="font-mono" value={draft.code} onChange={(e) => set({ code: e.target.value })} /></FormField>
        <FormField name="accrual" label={t('hr.settings.accrual')} error={errors.accrual}>
          {(label) => (
            <Select value={draft.accrual} onValueChange={(v) => set({ accrual: v as TypeDraft['accrual'] })}>
              <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="fixed">{t('hr.settings.accrual.fixed')}</SelectItem>
                <SelectItem value="earned">{t('hr.settings.accrual.earned')}</SelectItem>
              </SelectContent>
            </Select>
          )}
        </FormField>
        <FormField name="days_per_year" label={t('hr.settings.daysPerYear')} error={errors.days_per_year} hint={t('hr.settings.blankNoLimit')}>
          <Input inputMode="decimal" disabled={draft.accrual === 'earned'} value={draft.days_per_year} onChange={(e) => set({ days_per_year: e.target.value })} />
        </FormField>
        <FormField name="carry_forward_max" label={t('hr.settings.carryForward')} error={errors.carry_forward_max}>
          <Input inputMode="decimal" value={draft.carry_forward_max} onChange={(e) => set({ carry_forward_max: e.target.value })} />
        </FormField>
        <PageFields className="flex flex-col gap-2 sm:col-span-2">
          {([['paid', 'hr.settings.paid'], ['requires_document', 'hr.settings.requiresDocument'], ['is_active', 'hr.settings.active']] as const).map(([key, label]) => (
            <PageItem key={key} id={key} stays={!!errors[key]}>
              {(words) => (
                <div className="flex items-center gap-2">
                  <Switch id={`lt-${key}`} checked={draft[key]} onCheckedChange={(v) => set({ [key]: v })} />
                  <Label htmlFor={`lt-${key}`} className="font-normal">{words(t(label))}</Label>
                  {errors[key] && <p className="text-sm text-destructive">{errors[key]}</p>}
                </div>
              )}
            </PageItem>
          ))}
        </PageFields>
        {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
      </PageFields>
      </PagePart>
      <DialogFooter>
        <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onClose} disabled={save.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
        <PageItem id="submit">{(words) => <Button type="submit" form="leave-type-form" disabled={save.isPending}>{words(t('common.save'))}</Button>}</PageItem>
      </DialogFooter>
    </>
  )
}

function LeaveTypesCard() {
  const t = useT()
  const types = useLeaveTypesQuery()
  const remove = useDeleteLeaveTypeMutation()
  const [editing, setEditing] = useState<LeaveType | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<LeaveType | null>(null)
  const noLimit = t('hr.balance.noLimit')

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <PageItem id="heading">{(words) => <CardTitle>{words(t('hr.settings.leaveTypes'))}</CardTitle>}</PageItem>
        <PageItem id="create">{(words) => <Button variant="outline" size="sm" onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('hr.settings.newType'))}</Button>}</PageItem>
      </CardHeader>
      <CardContent>
        {types.isPending ? <LoadingState rows={3} /> : types.error ? <ErrorState error={types.error} onRetry={() => types.refetch()} /> : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead column="name">{t('hr.settings.typeName')}</TableHead>
                  <TableHead column="days_per_year" className="text-right">{t('hr.settings.daysPerYear')}</TableHead>
                  <TableHead column="carry_forward_max" className="hidden text-right sm:table-cell">{t('hr.settings.carryForward')}</TableHead>
                  <TableHead column="status">{t('hr.col.status')}</TableHead>
                  <TableHead column="actions"><span className="sr-only">{t('hr.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {types.data.map((x) => (
                  <TableRow key={x.id}>
                    <TableCell column="name">
                      <span className="font-medium">{x.name}</span> <span className="font-mono text-xs text-muted-foreground">{x.code}</span>
                      <div className="text-xs text-muted-foreground">{x.paid ? t('hr.settings.paid') : t('hr.leave.unpaid')}{x.accrual === 'earned' ? ` · ${t('hr.settings.accrual.earned')}` : ''}</div>
                    </TableCell>
                    <TableCell column="days_per_year" className="text-right font-mono">{x.accrual === 'earned' ? '—' : (x.days_per_year ?? noLimit)}</TableCell>
                    <TableCell column="carry_forward_max" className="hidden text-right font-mono sm:table-cell">{x.carry_forward_max ?? '—'}</TableCell>
                    <TableCell column="status"><Badge variant={x.is_active ? 'success' : 'outline'}>{x.is_active ? t('hr.settings.active') : t('hr.settings.inactive')}</Badge></TableCell>
                    <TableCell column="actions" className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon-sm" aria-label={t('hr.settings.editType', { name: x.name })} onClick={() => setEditing(x)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('hr.settings.deleteType', { name: x.name })} onClick={() => setDeleting(x)}><Trash2Icon /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
      <Dialog window="window.hr.leave-type" open={editing !== undefined} onOpenChange={(o) => { if (!o) setEditing(undefined) }}>
        {/* Without a type too: on the page builder's canvas the window stands open. */}
        <DialogContent><LeaveTypeDialog key={editing === undefined ? 'closed' : (editing?.id ?? 'new')} type={editing} onClose={() => setEditing(undefined)} /></DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('hr.settings.deleteType', { name: deleting?.name ?? '' })}
        description={t('hr.settings.deleteTypeHint')}
        confirmLabel={t('hr.holidays.deleteConfirm')}
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id, {
          onSuccess: () => toast.success(t('hr.settings.typeDeleted', { name: deleting.name })),
          onError: (err) => toast.error(errorMessage(err)),
          onSettled: () => setDeleting(null),
        })}
      />
    </Card>
  )
}

type PayrollSwitch = 'festival_bonus_prorate' | 'payroll_second_approver'
type PayrollDraft = Omit<Record<keyof PayrollSettings, string>, PayrollSwitch> & Record<PayrollSwitch, boolean>
type PayrollChoice = 'absence_basis' | 'unmarked_as' | 'round_net_to'
type PayrollNumber = Exclude<keyof PayrollDraft, PayrollChoice | PayrollSwitch>
const PAYROLL_DECIMAL = /^\d{1,4}(\.\d{1,2})?$/
const PAYROLL_CHOICES: Record<PayrollChoice, [string, AdminMessageKey][]> = {
  absence_basis: [['gross', 'hr.settings.payroll.absence_basis.gross'], ['basic', 'hr.settings.payroll.absence_basis.basic']],
  unmarked_as: [['present', 'hr.settings.payroll.unmarked_as.present'], ['absent', 'hr.settings.payroll.unmarked_as.absent']],
  round_net_to: [['1', 'hr.settings.payroll.round_net_to.taka'], ['0.01', 'hr.settings.payroll.round_net_to.paisa']],
}
/** Each number: its allowed range (whole numbers have no decimals). */
const PAYROLL_NUMBERS: [PayrollNumber, number, number, boolean][] = [
  ['half_day_counts', 0, 1, false],
  ['late_days_per_absence', 0, 31, true],
  ['overtime_multiplier', 0, 10, false],
  ['overtime_hours_basis', 1, 744, true],
  ['pf_employee_percent', 0, 100, false],
  ['pf_employer_percent', 0, 100, false],
  ['festival_bonus_percent', 0, 1000, false],
  ['festival_bonus_min_service_months', 0, 120, true],
]

/** What a page design calls it, where the setting's own name is longer than such an id may be. */
const DESIGN_ID: Partial<Record<PayrollNumber, string>> = { festival_bonus_min_service_months: 'festival_bonus_min_months' }

/** HR2 (payroll.manage): how a month's salary, overtime, provident fund and festival bonus are worked out. */
function PayrollCard({ settings }: { settings: PayrollSettings }) {
  const t = useT()
  const save = useSaveHrSettingsMutation()
  const [draft, setDraft] = useState<PayrollDraft>({
    absence_basis: settings.absence_basis,
    half_day_counts: String(settings.half_day_counts),
    late_days_per_absence: String(settings.late_days_per_absence),
    unmarked_as: settings.unmarked_as,
    overtime_multiplier: String(settings.overtime_multiplier),
    overtime_hours_basis: String(settings.overtime_hours_basis),
    pf_employee_percent: String(settings.pf_employee_percent),
    pf_employer_percent: String(settings.pf_employer_percent),
    round_net_to: String(settings.round_net_to),
    festival_bonus_percent: String(settings.festival_bonus_percent),
    festival_bonus_min_service_months: String(settings.festival_bonus_min_service_months),
    festival_bonus_prorate: settings.festival_bonus_prorate,
    payroll_second_approver: settings.payroll_second_approver ?? false,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<PayrollDraft>) => setDraft((d) => ({ ...d, ...patch }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    for (const [key, min, max, whole] of PAYROLL_NUMBERS) {
      const v = draft[key].trim()
      const n = Number(v)
      if (!(whole ? /^\d+$/ : PAYROLL_DECIMAL).test(v) || n < min || n > max) local[key] = whole ? t('hr.settings.error.range', { min, max }) : t('hr.settings.payroll.error.decimal', { min, max })
    }
    setErrors(local)
    if (Object.keys(local).length > 0) return
    save.mutate({
      absence_basis: draft.absence_basis as PayrollSettings['absence_basis'],
      half_day_counts: draft.half_day_counts.trim(),
      late_days_per_absence: Number(draft.late_days_per_absence),
      unmarked_as: draft.unmarked_as as PayrollSettings['unmarked_as'],
      overtime_multiplier: draft.overtime_multiplier.trim(),
      overtime_hours_basis: Number(draft.overtime_hours_basis),
      pf_employee_percent: draft.pf_employee_percent.trim(),
      pf_employer_percent: draft.pf_employer_percent.trim(),
      round_net_to: draft.round_net_to as PayrollSettings['round_net_to'],
      festival_bonus_percent: draft.festival_bonus_percent.trim(),
      festival_bonus_min_service_months: Number(draft.festival_bonus_min_service_months),
      festival_bonus_prorate: draft.festival_bonus_prorate,
      payroll_second_approver: draft.payroll_second_approver,
    }, {
      onSuccess: () => toast.success(t('hr.settings.payroll.saved')),
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  const choice = (key: PayrollChoice) => (
    <FormField name={key} label={t(`hr.settings.payroll.${key}`)} error={errors[key]} hint={t(`hr.settings.payroll.${key}.hint`)}>
      <Select value={draft[key]} onValueChange={(v) => set({ [key]: v })}>
        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{PAYROLL_CHOICES[key].map(([value, label]) => <SelectItem key={value} value={value}>{t(label)}</SelectItem>)}</SelectContent>
      </Select>
    </FormField>
  )
  const field = (key: PayrollNumber) => (
    <FormField name={DESIGN_ID[key] ?? key} label={t(`hr.settings.payroll.${key}`)} error={errors[key]} hint={t(`hr.settings.payroll.${key}.hint`)}>
      <Input inputMode="decimal" className="font-mono" value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </FormField>
  )

  return (
    <Card>
      <CardHead title={t('hr.settings.payroll.title')} />
      <CardContent>
        <PageFields as="form" onSubmit={submit} noValidate aria-label={t('hr.settings.payroll.title')} className="grid gap-4 sm:grid-cols-2">
          {choice('absence_basis')}
          {field('half_day_counts')}
          {field('late_days_per_absence')}
          {choice('unmarked_as')}
          {field('overtime_multiplier')}
          {field('overtime_hours_basis')}
          {field('pf_employee_percent')}
          {field('pf_employer_percent')}
          {choice('round_net_to')}
          {field('festival_bonus_percent')}
          {field('festival_bonus_min_service_months')}
          <PageItem id="festival_bonus_prorate">
            {(words) => (
              <div className="flex items-center gap-2 self-center">
                <Switch id="payroll-prorate" checked={draft.festival_bonus_prorate} onCheckedChange={(festival_bonus_prorate) => set({ festival_bonus_prorate })} />
                <Label htmlFor="payroll-prorate" className="font-normal">{words(t('hr.settings.payroll.festival_bonus_prorate'))}</Label>
                {errors.festival_bonus_prorate && <p role="alert" className="text-sm text-destructive">{errors.festival_bonus_prorate}</p>}
              </div>
            )}
          </PageItem>
          <PageItem id="payroll_second_approver">
            {(words, help) => (
              <div className="flex items-start gap-2 sm:col-span-2">
                <Switch id="payroll-second-approver" aria-describedby="payroll-second-approver-hint" checked={draft.payroll_second_approver} onCheckedChange={(payroll_second_approver) => set({ payroll_second_approver })} />
                <div className="flex flex-col gap-0.5">
                  <Label htmlFor="payroll-second-approver" className="font-normal">{words(t('hr.settings.payroll.payroll_second_approver'))}</Label>
                  <p id="payroll-second-approver-hint" className="text-xs text-muted-foreground">{help(t('hr.settings.payroll.payroll_second_approver.hint'))}</p>
                  {errors.payroll_second_approver && <p role="alert" className="text-sm text-destructive">{errors.payroll_second_approver}</p>}
                </div>
              </div>
            )}
          </PageItem>
          {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
          <PageItem id="save">{(words) => <Button type="submit" className="justify-self-start sm:col-span-2" disabled={save.isPending}>{words(t('hr.settings.payroll.save'))}</Button>}</PageItem>
        </PageFields>
      </CardContent>
    </Card>
  )
}

/** HR settings (hr.manage): work rules, weekly off per branch, leave types; HR2 payroll rules (payroll.manage). */
export function HrSettingsPage() {
  const t = useT()
  const can = useCan()
  const settings = useHrSettingsQuery()

  return (
    <HrPage title={t('hr.settings.title')} description={t('hr.settings.description')}>
      {/* It also says that the settings load, or that they could not. */}
      <PagePart id="general">
        {settings.isPending ? (
          <LoadingState rows={4} />
        ) : settings.error ? (
          <ErrorState error={settings.error} onRetry={() => settings.refetch()} />
        ) : (
          <GeneralCard key={settings.dataUpdatedAt} settings={settings.data} />
        )}
      </PagePart>
      {settings.isSuccess && (
        <>
          <PagePart id="branches">
            <Card>
              <CardHeader><PageItem id="heading">{(words) => <CardTitle>{words(t('hr.settings.branches'))}</CardTitle>}</PageItem></CardHeader>
              <CardContent>
                <PageItem id="intro">{(words) => <p className="mb-3 text-sm text-muted-foreground">{words(t('hr.settings.branchesHint'))}</p>}</PageItem>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableBody>
                      {settings.data.branches.map((b) => <BranchRow key={`${b.id}-${settings.dataUpdatedAt}`} branch={b} orgDays={settings.data.weekly_off_days} />)}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </PagePart>
          <PagePart id="leave_types"><LeaveTypesCard /></PagePart>
          {can('payroll.manage') && settings.data.absence_basis !== undefined && <PagePart id="payroll"><PayrollCard key={`payroll-${settings.dataUpdatedAt}`} settings={settings.data as PayrollSettings} /></PagePart>}
        </>
      )}
    </HrPage>
  )
}
