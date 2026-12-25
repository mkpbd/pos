import { useState } from 'react'
import { Loader2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageForm, PageItem, PagePart } from '@/components/common/page-part'
import { isOpenForDesign } from '@/components/common/page-window-designs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { BranchSelect } from '@/features/hr/components/hr-shell'
import { todayIso } from '@/features/hr/helpers'
import {
  EMPLOYMENT_TYPES,
  GENDERS,
  PAYMENT_METHODS,
  useOrgUnitsQuery,
  useSaveEmployeeMutation,
  useUserSearchQuery,
  type EmployeeDetail,
  type EmployeeInput,
  type EmploymentType,
  type Gender,
  type PaymentMethod,
  type Ref,
} from '@/features/hr/api'
import { fieldErrorMap } from '@/lib/forms'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useT } from '@/i18n/use-i18n'
import { useSessionStore } from '@/stores/session-store'

/** Mirrors the backend rules (EmployeeController::validated / SaveEmployee). */
const PHONE = /^\+?[0-9]{5,20}$/
const NID = /^[0-9]{10,17}$/
const BANK_ACCOUNT = /^[0-9A-Za-z-]{4,40}$/
const BD_MOBILE = /^01[3-9]\d{8}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NONE = '__none'
const compactPhone = (v: string) => v.trim().replace(/[\s()-]/g, '')

type Draft = {
  branch_id: string
  user: Ref | null
  name: string
  name_bn: string
  phone: string
  email: string
  nid: string
  date_of_birth: string
  gender: Gender | ''
  address: string
  emergency_contact_name: string
  emergency_contact_phone: string
  department_id: string
  designation_id: string
  employment_type: EmploymentType
  joined_on: string
  confirmed_on: string
  status: 'active' | 'on_leave'
  payment_method: PaymentMethod
  bank_name: string
  bank_account: string
  mobile_wallet: string
  /** HR3c: '' = none; undefined = not shown to this user (payroll.view), so never sent. */
  commission_percent: string | undefined
  notes: string
}

function draftOf(e: EmployeeDetail | undefined, branchId: string): Draft {
  return {
    branch_id: e?.branch.id ?? branchId,
    user: e?.user ?? null,
    name: e?.name ?? '',
    name_bn: e?.name_bn ?? '',
    phone: e?.phone ?? '',
    email: e?.email ?? '',
    nid: e?.nid ?? '',
    date_of_birth: e?.date_of_birth ?? '',
    gender: e?.gender ?? '',
    address: e?.address ?? '',
    emergency_contact_name: e?.emergency_contact.name ?? '',
    emergency_contact_phone: e?.emergency_contact.phone ?? '',
    department_id: e?.department?.id ?? '',
    designation_id: e?.designation?.id ?? '',
    employment_type: e?.employment_type ?? 'permanent',
    joined_on: e?.joined_on ?? todayIso(),
    confirmed_on: e?.confirmed_on ?? '',
    status: e?.status === 'on_leave' ? 'on_leave' : 'active',
    payment_method: e?.payment_method ?? 'cash',
    bank_name: e?.bank_name ?? '',
    bank_account: e?.bank_account ?? '',
    mobile_wallet: e?.mobile_wallet ?? '',
    commission_percent: e === undefined ? '' : e.commission_percent === undefined ? undefined : (e.commission_percent ?? ''),
    notes: e?.notes ?? '',
  }
}

const orNull = (v: string) => (v.trim() === '' ? null : v.trim())

/** Links a sign-in user (users.view): searches the organization's active users. */
function UserPicker({ value, onChange, error }: { value: Ref | null; onChange: (user: Ref | null) => void; error?: string }) {
  const t = useT()
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim())
  const users = useUserSearchQuery(term, value === null && term !== '')

  return (
    <FormField name="user_id" label={t('hr.field.user')} error={error} hint={t('hr.user.hint')} className="sm:col-span-2">
      {value ? (
        <div className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
          <span className="flex-1">{value.name}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}><XIcon data-icon="inline-start" /> {t('hr.user.unlink')}</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <Input placeholder={t('hr.user.placeholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
          {term !== '' && (
            <ul className="rounded-md border text-sm" aria-label={t('hr.user.results')}>
              {(users.data ?? []).length === 0 ? (
                <li className="px-3 py-1.5 text-muted-foreground">{users.isPending ? t('common.loadingEllipsis') : t('hr.user.noResults')}</li>
              ) : (
                users.data?.map((u) => (
                  <li key={u.id}>
                    <button type="button" className="w-full px-3 py-1.5 text-left hover:bg-muted" onClick={() => { onChange({ id: u.id, name: u.name }); setSearch('') }}>
                      {u.name} <span className="text-muted-foreground">{u.email}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}
    </FormField>
  )
}

function EmployeeForm({ employee, onDone }: { employee?: EmployeeDetail; onDone: (saved: EmployeeDetail | null) => void }) {
  const t = useT()
  const can = useCan()
  const me = useAuth()
  const activeBranch = useSessionStore((s) => s.activeBranchId)
  const [draft, setDraft] = useState<Draft>(() => draftOf(employee, activeBranch ?? me.branches[0]?.id ?? ''))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const departments = useOrgUnitsQuery('departments')
  const designations = useOrgUnitsQuery('designations')
  const save = useSaveEmployeeMutation()
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const employed = !employee || employee.status === 'active' || employee.status === 'on_leave'

  const validate = (): Record<string, string> => {
    const e: Record<string, string> = {}
    const required = t('hr.form.error.required')
    if (!draft.branch_id) e.branch_id = required
    if (!draft.name.trim()) e.name = required
    if (!draft.phone.trim()) e.phone = required
    else if (!PHONE.test(compactPhone(draft.phone))) e.phone = t('hr.form.error.phone')
    if (draft.emergency_contact_phone.trim() && !PHONE.test(compactPhone(draft.emergency_contact_phone))) e.emergency_contact_phone = t('hr.form.error.phone')
    if (draft.email.trim() && !EMAIL.test(draft.email.trim())) e.email = t('hr.form.error.email')
    if (draft.nid.trim() && !NID.test(draft.nid.trim())) e.nid = t('hr.form.error.nid')
    if (draft.date_of_birth && draft.date_of_birth >= todayIso()) e.date_of_birth = t('hr.form.error.past')
    if (!draft.joined_on) e.joined_on = required
    if (draft.confirmed_on && draft.joined_on && draft.confirmed_on < draft.joined_on) e.confirmed_on = t('hr.form.error.confirmedBeforeJoined')
    if (draft.bank_account.trim() && !BANK_ACCOUNT.test(draft.bank_account.trim())) e.bank_account = t('hr.form.error.bankAccount')
    const wallet = compactPhone(draft.mobile_wallet).replace(/^\+?88/, '')
    if (draft.mobile_wallet.trim() && !BD_MOBILE.test(wallet)) e.mobile_wallet = t('hr.form.error.wallet')
    if (draft.payment_method === 'bank') {
      if (!draft.bank_name.trim()) e.bank_name = t('hr.form.error.forPayment')
      if (!draft.bank_account.trim()) e.bank_account ??= t('hr.form.error.forPayment')
    }
    if (draft.payment_method === 'mobile' && !draft.mobile_wallet.trim()) e.mobile_wallet = t('hr.form.error.forPayment')
    return e
  }

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault()
    const local = validate()
    setErrors(local)
    if (Object.keys(local).length > 0) return
    const input: Partial<EmployeeInput> = {
      branch_id: draft.branch_id,
      name: draft.name.trim(),
      name_bn: orNull(draft.name_bn),
      phone: draft.phone.trim(),
      email: orNull(draft.email),
      nid: orNull(draft.nid),
      date_of_birth: draft.date_of_birth || null,
      gender: draft.gender || null,
      address: orNull(draft.address),
      emergency_contact_name: orNull(draft.emergency_contact_name),
      emergency_contact_phone: orNull(draft.emergency_contact_phone),
      department_id: draft.department_id || null,
      designation_id: draft.designation_id || null,
      employment_type: draft.employment_type,
      joined_on: draft.joined_on,
      confirmed_on: draft.confirmed_on || null,
      payment_method: draft.payment_method,
      bank_name: orNull(draft.bank_name),
      bank_account: orNull(draft.bank_account),
      mobile_wallet: orNull(draft.mobile_wallet),
      notes: orNull(draft.notes),
    }
    if (draft.commission_percent !== undefined && can('payroll.manage')) input.commission_percent = orNull(draft.commission_percent)
    if (employed) input.status = draft.status
    // Unchanged link: leave it out (the picker needs users.view to change it).
    if (!employee || (draft.user?.id ?? null) !== (employee.user?.id ?? null)) input.user_id = draft.user?.id ?? null
    save.mutate({ id: employee?.id, input }, {
      onSuccess: (saved) => {
        toast.success(t('hr.form.saved', { name: saved.name }))
        onDone(saved)
      },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  const unitSelect = (kind: 'department_id' | 'designation_id', label: string, units: { id: string; name: string }[] | undefined) => (
    <FormField name={kind} label={label} error={errors[kind]}>
      {(named) => (
        <Select value={draft[kind] || NONE} onValueChange={(v) => set({ [kind]: v === NONE ? '' : v })}>
          <SelectTrigger className="w-full" aria-label={named}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t('hr.form.none')}</SelectItem>
            {(units ?? []).map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
    </FormField>
  )
  const text = (key: keyof Draft, label: string, props: React.ComponentProps<typeof Input> = {}, required = false) => (
    <FormField name={key} label={label} error={errors[key]} required={required}>
      <Input value={draft[key] as string} onChange={(e) => set({ [key]: e.target.value })} {...props} />
    </FormField>
  )

  return (
    <>
      <DialogHeader>
        <DialogTitle>{employee ? t('hr.form.editTitle', { name: employee.name }) : t('hr.form.newTitle')}</DialogTitle>
      </DialogHeader>
      {/* U5b: its three blocks are parts of the window, so a design can move a whole block; they are one form. */}
      <PageForm errors={errors} id="employee-form" onSubmit={submit} noValidate className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto px-1">
        <PagePart id="personal">
        <PageItem id="required_note">{(words) => <p className="-mb-2 text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>
        <PageItem id="heading">{(words) => <h3 className="text-sm font-medium">{words(t('hr.form.personal'))}</h3>}</PageItem>
        <PageFields className="grid gap-4 sm:grid-cols-2">
        {text('name', t('hr.field.name'), { maxLength: 150 }, true)}
        {text('name_bn', t('hr.field.nameBn'), { maxLength: 150 })}
        {text('phone', t('hr.field.phone'), { inputMode: 'tel', maxLength: 20 }, true)}
        {text('email', t('hr.field.email'), { type: 'email', maxLength: 150 })}
        {text('nid', t('hr.field.nid'), { inputMode: 'numeric', maxLength: 17 })}
        {text('date_of_birth', t('hr.field.dateOfBirth'), { type: 'date', max: todayIso() })}
        <FormField name="gender" label={t('hr.field.gender')} error={errors.gender}>
          {(label) => (
            <Select value={draft.gender || NONE} onValueChange={(v) => set({ gender: v === NONE ? '' : (v as Gender) })}>
              <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('hr.form.none')}</SelectItem>
                {GENDERS.map((g) => <SelectItem key={g} value={g}>{t(`hr.gender.${g}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </FormField>
        {text('emergency_contact_name', t('hr.field.emergencyName'), { maxLength: 150 })}
        {text('emergency_contact_phone', t('hr.field.emergencyPhone'), { inputMode: 'tel', maxLength: 20 })}
        <FormField name="address" label={t('hr.field.address')} error={errors.address} className="sm:col-span-2">
          <Textarea rows={2} maxLength={1000} value={draft.address} onChange={(e) => set({ address: e.target.value })} />
        </FormField>
        </PageFields>
        </PagePart>

        <PagePart id="job">
        <PageItem id="heading">{(words) => <h3 className="text-sm font-medium">{words(t('hr.form.job'))}</h3>}</PageItem>
        <PageFields className="grid gap-4 sm:grid-cols-2">
        <FormField name="branch_id" label={t('hr.field.branch')} error={errors.branch_id} required>
          {(label) => <BranchSelect value={draft.branch_id} onChange={(v) => set({ branch_id: v })} label={label} className="w-full" required />}
        </FormField>
        <FormField name="employment_type" label={t('hr.field.employmentType')} error={errors.employment_type}>
          {(label) => (
            <Select value={draft.employment_type} onValueChange={(v) => set({ employment_type: v as EmploymentType })}>
              <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
              <SelectContent>{EMPLOYMENT_TYPES.map((x) => <SelectItem key={x} value={x}>{t(`hr.employmentType.${x}`)}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </FormField>
        {unitSelect('department_id', t('hr.field.department'), departments.data)}
        {unitSelect('designation_id', t('hr.field.designation'), designations.data)}
        {text('joined_on', t('hr.field.joinedOn'), { type: 'date' }, true)}
        {text('confirmed_on', t('hr.field.confirmedOn'), { type: 'date', min: draft.joined_on })}
        {employed && (
          <FormField name="status" label={t('hr.field.status')} error={errors.status}>
            {(label) => (
              <Select value={draft.status} onValueChange={(v) => set({ status: v as Draft['status'] })}>
                <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">{t('hr.employeeStatus.active')}</SelectItem>
                  <SelectItem value="on_leave">{t('hr.employeeStatus.on_leave')}</SelectItem>
                </SelectContent>
              </Select>
            )}
          </FormField>
        )}
        {can('users.view') && <UserPicker value={draft.user} onChange={(user) => set({ user })} error={errors.user_id} />}
        </PageFields>
        </PagePart>

        <PagePart id="pay">
        <PageItem id="heading">{(words) => <h3 className="text-sm font-medium">{words(t('hr.form.pay'))}</h3>}</PageItem>
        <PageFields className="grid gap-4 sm:grid-cols-2">
        <FormField name="payment_method" label={t('hr.field.paymentMethod')} error={errors.payment_method}>
          {(label) => (
            <Select value={draft.payment_method} onValueChange={(v) => set({ payment_method: v as PaymentMethod })}>
              <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
              <SelectContent>{PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`hr.payment.${m}`)}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </FormField>
        {text('mobile_wallet', t('hr.field.mobileWallet'), { inputMode: 'tel', maxLength: 20 })}
        {text('bank_name', t('hr.field.bankName'), { maxLength: 100 })}
        {text('bank_account', t('hr.field.bankAccount'), { maxLength: 40 })}
        {draft.commission_percent !== undefined && can('payroll.manage') && (
          <FormField name="commission_percent" label={t('hr.field.commissionPercent')} error={errors.commission_percent} hint={t('hr.field.commissionPercent.hint')}>
            <Input inputMode="decimal" maxLength={6} value={draft.commission_percent} onChange={(e) => set({ commission_percent: e.target.value })} />
          </FormField>
        )}
        <FormField name="notes" label={t('hr.field.notes')} error={errors.notes} className="sm:col-span-2">
          <Textarea rows={2} maxLength={2000} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
        </FormField>
        </PageFields>
        {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        </PagePart>
      </PageForm>
      <DialogFooter>
        <PageItem id="cancel">{(words) => <Button variant="outline" onClick={() => onDone(null)} disabled={save.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
        <PageItem id="submit">
          {(words) => (
            <Button type="submit" form="employee-form" disabled={save.isPending}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {words(t('common.save'))}
            </Button>
          )}
        </PageItem>
      </DialogFooter>
    </>
  )
}

/** Create (no `employee`) or edit an employee; mounted per opening so each starts fresh. */
export function EmployeeFormDialog({ open, employee, onClose }: { open: boolean; employee?: EmployeeDetail; onClose: (saved: EmployeeDetail | null) => void }) {
  return (
    <Dialog window="window.hr.employee" open={open} onOpenChange={(o) => { if (!o) onClose(null) }}>
      {/* UX-HR-03: a stray click outside keeps the typed employee; Cancel, × and Esc still close. */}
      <DialogContent className="sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>{(open || isOpenForDesign('window.hr.employee')) && <EmployeeForm employee={employee} onDone={onClose} />}</DialogContent>
    </Dialog>
  )
}
