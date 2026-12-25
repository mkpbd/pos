import { useState } from 'react'
import { Link } from 'react-router'
import { PlusIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { HrPage } from '@/features/hr/components/hr-shell'
import { PAYMENT_METHODS, useEmployeesQuery, type PaymentMethod, type Ref } from '@/features/hr/api'
import { todayIso } from '@/features/hr/helpers'
import {
  ADVANCE_KINDS,
  ADVANCE_STATUSES,
  useAdvanceQuery,
  useAdvancesQuery,
  useCancelAdvanceMutation,
  useGiveAdvanceMutation,
  type Advance,
  type AdvanceKind,
  type AdvanceStatus,
} from '@/features/hr/payroll-api'
import { ADVANCE_GIVE_PERMISSIONS, installmentPlan, isMoney, shiftPeriod, thisPeriod, useMoney, useMonthLabel } from '@/features/hr/payroll-helpers'
import { useIdempotencyKey } from '@/features/returns/api'
import { errorMessage } from '@/i18n/api-errors'
import { fieldErrorMap } from '@/lib/forms'
import { compareDecimal, isZeroDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useI18n, useT } from '@/i18n/use-i18n'

const ALL = '__all'
const STATUS_VARIANT: Record<AdvanceStatus, 'warning' | 'success' | 'outline'> = { open: 'warning', settled: 'success', cancelled: 'outline' }

/** An employee picked by searching the staff list (needs hr.view, as the list does). */
function EmployeePicker({ value, onChange, error }: { value: Ref | null; onChange: (employee: Ref | null) => void; error?: string }) {
  const t = useT()
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim())
  const employees = useEmployeesQuery({ page: 1, per_page: 10, status: 'active', search: term }, value === null && term !== '')

  return (
    <FormField label={t('hr.col.employee')} error={error} className="sm:col-span-2" required>
      {value ? (
        <div className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
          <span className="flex-1">{value.name}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}><XIcon data-icon="inline-start" /> {t('hr.advance.change')}</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <Input placeholder={t('hr.employees.searchPlaceholder')} aria-label={t('hr.col.employee')} aria-required value={search} onChange={(e) => setSearch(e.target.value)} />
          {term !== '' && (
            <ul className="rounded-md border text-sm" aria-label={t('hr.advance.matches')}>
              {(employees.data?.items ?? []).length === 0 ? (
                <li className="px-3 py-1.5 text-muted-foreground">{employees.isPending ? t('common.loadingEllipsis') : t('hr.employees.empty')}</li>
              ) : (
                employees.data?.items.map((e) => (
                  <li key={e.id}>
                    <button type="button" className="w-full px-3 py-1.5 text-left hover:bg-muted" onClick={() => { onChange({ id: e.id, name: e.name }); setSearch('') }}>
                      {e.name} <span className="font-mono text-muted-foreground">{e.code}</span>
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

function GiveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const give = useGiveAdvanceMutation()
  const idempotency = useIdempotencyKey()
  const [employee, setEmployee] = useState<Ref | null>(null)
  const [draft, setDraft] = useState({ kind: 'advance' as AdvanceKind, amount: '', given_on: todayIso(), method: 'cash' as PaymentMethod, installment_amount: '', start_period: thisPeriod(), reference: '', reason: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }))
  const money = useMoney()
  const monthLabel = useMonthLabel()
  // UX-HR-04: the repayment schedule these figures make, before the advance is given.
  const plan = /^\d{4}-\d{2}$/.test(draft.start_period) ? installmentPlan(draft.amount, draft.installment_amount) : null
  const planText = plan && (plan.count === 1
    ? t('hr.advance.planOnce', { month: monthLabel(draft.start_period) })
    : t(compareDecimal(plan.last, draft.installment_amount.trim()) === 0 ? 'hr.advance.plan' : 'hr.advance.planLast', {
        count: plan.count,
        from: monthLabel(draft.start_period),
        to: monthLabel(shiftPeriod(draft.start_period, plan.count - 1)),
        last: money(plan.last),
      }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!employee) local.employee_id = t('hr.advance.error.employee')
    if (!isMoney(draft.amount) || isZeroDecimal(draft.amount)) local.amount = t('hr.salary.error.amount')
    if (!isMoney(draft.installment_amount) || isZeroDecimal(draft.installment_amount)) local.installment_amount = t('hr.salary.error.amount')
    else if (isMoney(draft.amount) && compareDecimal(draft.installment_amount.trim(), draft.amount.trim()) > 0) local.installment_amount = t('hr.advance.error.installment')
    if (!draft.given_on) local.given_on = t('hr.form.error.required')
    if (!/^\d{4}-\d{2}$/.test(draft.start_period)) local.start_period = t('hr.form.error.required')
    setErrors(local)
    if (Object.keys(local).length > 0 || !employee) return
    const input = { ...draft, employee_id: employee.id, amount: draft.amount.trim(), installment_amount: draft.installment_amount.trim(), reference: draft.reference.trim() || null, reason: draft.reason.trim() || null }
    give.mutate({ input, idempotencyKey: idempotency.keyFor(input) }, {
      onSuccess: (advance) => { idempotency.settle(); toast.success(t('hr.advance.given', { number: advance.number })); onClose() },
      onError: (err) => { idempotency.settle(err); setErrors(fieldErrorMap(err)) },
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !give.isPending) onClose() }}>
      {/* UX-HR-04: a stray click outside keeps the typed advance; Cancel, × and Esc still close. */}
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('hr.advance.give')}</DialogTitle>
          <DialogDescription>{t('hr.advance.giveHint')}</DialogDescription>
        </DialogHeader>
        <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>
        <form id="give-advance-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <EmployeePicker value={employee} onChange={setEmployee} error={errors.employee_id} />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{t('hr.advance.kind')}</span>
            <Select value={draft.kind} onValueChange={(v) => set({ kind: v as AdvanceKind })}>
              <SelectTrigger className="w-full" aria-label={t('hr.advance.kind')}><SelectValue /></SelectTrigger>
              <SelectContent>{ADVANCE_KINDS.map((k) => <SelectItem key={k} value={k}>{t(`hr.advance.kind.${k}`)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <FormField label={t('hr.advance.amount')} error={errors.amount} required>
            <Input inputMode="decimal" className="font-mono" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} />
          </FormField>
          <FormField label={t('hr.advance.givenOn')} error={errors.given_on} required>
            <Input type="date" max={todayIso()} value={draft.given_on} onChange={(e) => set({ given_on: e.target.value })} />
          </FormField>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{t('hr.advance.method')}</span>
            <Select value={draft.method} onValueChange={(v) => set({ method: v as PaymentMethod })}>
              <SelectTrigger className="w-full" aria-label={t('hr.advance.method')}><SelectValue /></SelectTrigger>
              <SelectContent>{PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`hr.payment.${m}`)}</SelectItem>)}</SelectContent>
            </Select>
            {errors.method && <p className="text-sm text-destructive">{errors.method}</p>}
          </div>
          <FormField label={t('hr.advance.installment')} error={errors.installment_amount} hint={t('hr.advance.installmentHint')} required>
            <Input inputMode="decimal" className="font-mono" value={draft.installment_amount} onChange={(e) => set({ installment_amount: e.target.value })} />
          </FormField>
          <FormField label={t('hr.advance.startPeriod')} error={errors.start_period} required>
            <Input type="month" value={draft.start_period} onChange={(e) => set({ start_period: e.target.value })} />
          </FormField>
          <FormField label={t('hr.payroll.pay.reference')} error={errors.reference}>
            <Input maxLength={100} value={draft.reference} onChange={(e) => set({ reference: e.target.value })} />
          </FormField>
          <FormField label={t('hr.advance.reason')} error={errors.reason}>
            <Input maxLength={255} value={draft.reason} onChange={(e) => set({ reason: e.target.value })} />
          </FormField>
          {planText && <p role="status" className="text-sm font-medium sm:col-span-2" data-testid="advance-plan">{planText}</p>}
          {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={give.isPending}>{t('common.cancel')}</Button>
          <Button type="submit" form="give-advance-form" disabled={give.isPending}>{t('hr.advance.giveSubmit')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AdvanceDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useT()
  const { date } = useI18n()
  const can = useCan()
  const money = useMoney()
  const monthLabel = useMonthLabel()
  const advance = useAdvanceQuery(id)
  const cancel = useCancelAdvanceMutation()
  const [confirming, setConfirming] = useState(false)
  const a = advance.data
  const cancellable = a && a.status === 'open' && isZeroDecimal(a.recovered_amount) && ADVANCE_GIVE_PERMISSIONS.every(can)

  return (
    <Dialog open={id !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{a ? t('hr.advance.detailTitle', { number: a.number }) : t('hr.advance.title')}</DialogTitle>
          {a && <DialogDescription>{a.employee?.name ?? '—'} · {t(`hr.advance.kind.${a.kind}`)}</DialogDescription>}
        </DialogHeader>
        {advance.isPending ? <LoadingState rows={3} /> : advance.error ? <ErrorState error={advance.error} onRetry={() => advance.refetch()} /> : a && (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              {([
                [t('hr.advance.amount'), money(a.amount)],
                [t('hr.advance.recovered'), money(a.recovered_amount)],
                [t('hr.advance.remaining'), money(a.remaining)],
                [t('hr.advance.installment'), money(a.installment_amount)],
                [t('hr.advance.startPeriod'), monthLabel(a.start_period)],
                [t('hr.advance.givenOn'), `${date(a.given_on)} · ${t(`hr.payment.${a.method}`)}`],
              ] as const).map(([label, value]) => (
                <div key={label} className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-mono">{value}</dd></div>
              ))}
            </dl>
            {a.reason && <p className="text-sm">{a.reason}</p>}
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">{t('hr.advance.recoveries')}</h3>
              {a.recoveries.length === 0 ? <p className="text-sm text-muted-foreground">{t('hr.advance.noRecoveries')}</p> : (
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('hr.payroll.run')}</TableHead>
                        <TableHead>{t('hr.payroll.period')}</TableHead>
                        <TableHead className="text-right">{t('hr.advance.amount')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {a.recoveries.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell><Link to={`/hr/payroll/${r.run.id}`} className="font-mono hover:underline" onClick={onClose}>{r.run.number}</Link></TableCell>
                          <TableCell>{monthLabel(r.run.period)}{r.reversed && <span className="text-xs text-muted-foreground"> · {t('hr.advance.reversed')}</span>}</TableCell>
                          <TableCell className={`text-right font-mono${r.reversed ? ' line-through text-muted-foreground' : ''}`}>{money(r.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          </div>
        )}
        <DialogFooter>
          {cancellable && <Button variant="destructive" onClick={() => setConfirming(true)}>{t('hr.advance.cancel')}</Button>}
          <Button variant="outline" onClick={onClose}>{t('common.close')}</Button>
        </DialogFooter>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t('hr.advance.cancelTitle', { number: a?.number ?? '' })}
          description={t('hr.advance.cancelHint')}
          confirmLabel={t('hr.advance.cancel')}
          pending={cancel.isPending}
          onConfirm={() => a && cancel.mutate(a.id, {
            onSuccess: () => { toast.success(t('hr.advance.cancelled', { number: a.number })); setConfirming(false) },
            onError: (err) => { toast.error(errorMessage(err)); setConfirming(false) },
          })}
        />
      </DialogContent>
    </Dialog>
  )
}

/** HR → Advances (payroll.view): salary advances and loans, recovered by salary runs in installments. */
export function AdvancesPage() {
  const t = useT()
  const { date } = useI18n()
  const can = useCan()
  const money = useMoney()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<AdvanceStatus | typeof ALL>('open')
  const [giving, setGiving] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const { data, error, isPending, refetch } = useAdvancesQuery({ page, status: status === ALL ? undefined : status })
  const canGive = ADVANCE_GIVE_PERMISSIONS.every(can)

  return (
    <HrPage
      title={t('hr.advance.title')}
      description={t('hr.advance.description')}
      actions={canGive && <PageItem id="create">{(words) => <Button onClick={() => setGiving(true)}><PlusIcon data-icon="inline-start" /> {words(t('hr.advance.give'))}</Button>}</PageItem>}
    >
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="status">
            <Select value={status} onValueChange={(v) => { setStatus(v as AdvanceStatus); setPage(1) }}>
              <SelectTrigger className="w-40" aria-label={t('hr.filter.status')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('hr.filter.allStatuses')}</SelectItem>
                {ADVANCE_STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`hr.advance.status.${s}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={4} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('hr.advance.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('hr.advance.number')}</TableHead>
                    <TableHead column="employee">{t('hr.col.employee')}</TableHead>
                    <TableHead column="given_on" className="hidden md:table-cell">{t('hr.advance.givenOn')}</TableHead>
                    <TableHead column="amount" className="text-right">{t('hr.advance.amount')}</TableHead>
                    <TableHead column="installment" className="hidden text-right sm:table-cell">{t('hr.advance.installment')}</TableHead>
                    <TableHead column="remaining" className="text-right">{t('hr.advance.remaining')}</TableHead>
                    <TableHead column="status">{t('hr.col.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((a: Advance) => (
                    <TableRow key={a.id}>
                      <TableCell column="number">
                        <button type="button" className="font-mono font-medium hover:underline" onClick={() => setOpen(a.id)}>{a.number}</button>
                        <div className="text-xs text-muted-foreground">{t(`hr.advance.kind.${a.kind}`)}</div>
                      </TableCell>
                      <TableCell column="employee" className="text-sm">{a.employee?.name ?? '—'}</TableCell>
                      <TableCell column="given_on" className="hidden text-sm md:table-cell">{date(a.given_on)}</TableCell>
                      <TableCell column="amount" className="text-right font-mono">{money(a.amount)}</TableCell>
                      <TableCell column="installment" className="hidden text-right font-mono sm:table-cell">{money(a.installment_amount)}</TableCell>
                      <TableCell column="remaining" className="text-right font-mono">{money(a.remaining)}</TableCell>
                      <TableCell column="status"><Badge variant={STATUS_VARIANT[a.status]}>{t(`hr.advance.status.${a.status}`)}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
      {canGive && giving && <GiveDialog open={giving} onClose={() => setGiving(false)} />}
      <AdvanceDialog id={open} onClose={() => setOpen(null)} />
    </HrPage>
  )
}
