import { Fragment, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useBackTo } from '@/lib/use-url-filters'
import { ArrowLeftIcon, BanknoteIcon, CheckIcon, PencilIcon, RefreshCwIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { DownloadButton } from '@/features/hr/components/download-button'
import { HrPage } from '@/features/hr/components/hr-shell'
import { PAYMENT_METHODS, useHrSettingsQuery, type PaymentMethod } from '@/features/hr/api'
import { todayIso } from '@/features/hr/helpers'
import {
  advicePath,
  payslipPath,
  salarySheetPath,
  useEditLineMutation,
  usePayRunMutation,
  usePayrollRunQuery,
  useRunActionMutation,
  type LineEdit,
  type PayInput,
  type PayrollLine,
  type PayrollRunDetail,
} from '@/features/hr/payroll-api'
import { isMoney, RUN_STATUS_VARIANT, unpaidParts, useMoney, useMonthLabel, warningText } from '@/features/hr/payroll-helpers'
import { useIdempotencyKey } from '@/features/returns/api'
import { errorMessage } from '@/i18n/api-errors'
import { fieldErrorMap } from '@/lib/forms'
import { compareDecimal, isZeroDecimal, sumDecimals } from '@/lib/money'
import { useI18n, useT } from '@/i18n/use-i18n'

const OWN = '__own'

/** Draft only: additions, other deductions (each with a note), TDS and advance recovery; the server recomputes the line. */
function LineEditor({ runId, line, colSpan, onDone }: { runId: string; line: PayrollLine; colSpan: number; onDone: () => void }) {
  const t = useT()
  const edit = useEditLineMutation(runId)
  const [draft, setDraft] = useState({
    additions: line.additions, additions_note: line.additions_note ?? '', other_deductions: line.other_deductions,
    other_deductions_note: line.other_deductions_note ?? '', tds: line.tds, advance_recovery: line.advance_recovery,
  })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    for (const key of ['additions', 'other_deductions', 'tds', 'advance_recovery'] as const) if (!isMoney(draft[key])) local[key] = t('hr.salary.error.amount')
    setErrors(local)
    if (Object.keys(local).length > 0) return
    const next: Required<LineEdit> = {
      additions: draft.additions.trim(), additions_note: draft.additions_note.trim() || null,
      other_deductions: draft.other_deductions.trim(), other_deductions_note: draft.other_deductions_note.trim() || null,
      tds: draft.tds.trim(), advance_recovery: draft.advance_recovery.trim(),
    }
    const input: LineEdit = Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== (line[key as keyof LineEdit] ?? null)))
    if (Object.keys(input).length === 0) return onDone()
    edit.mutate({ lineId: line.id, input }, {
      onSuccess: () => { toast.success(t('hr.payroll.lineSaved', { name: line.employee.name })); onDone() },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <TableRow className="bg-muted/40 hover:bg-muted/40">
      <TableCell colSpan={colSpan}>
        <form onSubmit={submit} noValidate aria-label={t('hr.payroll.editLine', { name: line.employee.name })} className="grid gap-3 py-2 sm:grid-cols-2 lg:grid-cols-4">
          <FormField label={t('hr.payroll.additions')} error={errors.additions}>
            <Input inputMode="decimal" className="font-mono" value={draft.additions} onChange={(e) => set({ additions: e.target.value })} />
          </FormField>
          <FormField label={t('hr.payroll.additionsNote')} error={errors.additions_note}>
            <Input maxLength={255} value={draft.additions_note} onChange={(e) => set({ additions_note: e.target.value })} />
          </FormField>
          <FormField label={t('hr.payroll.otherDeductions')} error={errors.other_deductions}>
            <Input inputMode="decimal" className="font-mono" value={draft.other_deductions} onChange={(e) => set({ other_deductions: e.target.value })} />
          </FormField>
          <FormField label={t('hr.payroll.otherDeductionsNote')} error={errors.other_deductions_note}>
            <Input maxLength={255} value={draft.other_deductions_note} onChange={(e) => set({ other_deductions_note: e.target.value })} />
          </FormField>
          <FormField label={t('hr.payroll.tds')} error={errors.tds}>
            <Input inputMode="decimal" className="font-mono" value={draft.tds} onChange={(e) => set({ tds: e.target.value })} />
          </FormField>
          <FormField label={t('hr.payroll.advanceRecovery')} error={errors.advance_recovery} hint={t('hr.payroll.advanceRecoveryHint')}>
            <Input inputMode="decimal" className="font-mono" value={draft.advance_recovery} onChange={(e) => set({ advance_recovery: e.target.value })} />
          </FormField>
          <div className="flex items-end gap-2 lg:col-span-2">
            <Button type="submit" size="sm" disabled={edit.isPending}>{t('common.save')}</Button>
            <Button type="button" size="sm" variant="outline" onClick={onDone} disabled={edit.isPending}>{t('common.cancel')}</Button>
          </div>
          {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2 lg:col-span-4">{errors.form}</p>}
        </form>
      </TableCell>
    </TableRow>
  )
}

/** Pay selected lines (or all) of an approved run: date, an optional method for everyone, a reference. */
function PayDialog({ run, open, onClose }: { run: PayrollRunDetail; open: boolean; onClose: () => void }) {
  const t = useT()
  const money = useMoney()
  const pay = usePayRunMutation(run.id)
  const idempotency = useIdempotencyKey()
  const unpaid = run.lines.filter((l) => compareDecimal(l.remaining, '0') > 0)
  const [all, setAll] = useState(true)
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [paidOn, setPaidOn] = useState(todayIso)
  const [method, setMethod] = useState<PaymentMethod | typeof OWN>(OWN)
  const [reference, setReference] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  // UX-HR-02: what Pay sends, before it is sent (a preview; the server still checks every amount).
  const paying = all ? unpaid.map((l) => l.remaining) : unpaid.filter((l) => selected[l.id] !== undefined).map((l) => (selected[l.id] ?? '').trim())
  const payingTotal = paying.every((v) => isMoney(v)) ? money(sumDecimals(paying)) : '—'

  const toggle = (line: PayrollLine, on: boolean) =>
    setSelected((s) => {
      const next = { ...s }
      if (on) next[line.id] = line.remaining
      else delete next[line.id]
      return next
    })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!paidOn) local.paid_on = t('hr.form.error.required')
    const chosen = unpaid.filter((l) => selected[l.id] !== undefined)
    if (!all && chosen.length === 0) local.lines = t('hr.payroll.pay.chooseLines')
    for (const l of chosen) {
      const amount = (selected[l.id] ?? '').trim()
      if (!isMoney(amount) || isZeroDecimal(amount) || compareDecimal(amount, l.remaining) > 0) local[`amount-${l.id}`] = t('hr.payroll.pay.error.amount', { max: money(l.remaining) })
    }
    setErrors(local)
    if (Object.keys(local).length > 0) return
    const common = { paid_on: paidOn, ...(method === OWN ? {} : { method }) }
    const ref = reference.trim() || undefined
    const input: PayInput = all
      ? { ...common, all: true, ...(ref ? { reference: ref } : {}) }
      : {
          ...common,
          lines: chosen.map((l) => {
            const amount = (selected[l.id] ?? '').trim()
            return { line_id: l.id, ...(compareDecimal(amount, l.remaining) === 0 ? {} : { amount }), ...(ref ? { reference: ref } : {}) }
          }),
        }
    pay.mutate({ input, idempotencyKey: idempotency.keyFor(input) }, {
      onSuccess: (updated) => { idempotency.settle(); toast.success(t('hr.payroll.pay.done', { number: updated.number })); onClose() },
      onError: (err) => { idempotency.settle(err); setErrors(fieldErrorMap(err)) },
    })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !pay.isPending) onClose() }}>
      {/* UX-HR-02: a stray click outside keeps the chosen lines; Cancel, × and Esc still close. */}
      <DialogContent className="sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('hr.payroll.pay.title', { number: run.number })}</DialogTitle>
          <DialogDescription>{t('hr.payroll.pay.hint')}</DialogDescription>
        </DialogHeader>
        <form id="pay-run-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label={t('hr.payroll.pay.date')} error={errors.paid_on}>
              <Input type="date" max={todayIso()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            </FormField>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('hr.payroll.pay.method')}</span>
              <Select value={method} onValueChange={(v) => setMethod(v as PaymentMethod)}>
                <SelectTrigger className="w-full" aria-label={t('hr.payroll.pay.method')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={OWN}>{t('hr.payroll.pay.ownMethod')}</SelectItem>
                  {PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{t(`hr.payment.${m}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <FormField label={t('hr.payroll.pay.reference')} error={errors.reference}>
              <Input maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
            </FormField>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="pay-all" checked={all} onCheckedChange={(on) => setAll(on === true)} />
            <Label htmlFor="pay-all" className="font-normal">{t('hr.payroll.pay.all', { count: unpaid.length })}</Label>
          </div>
          {!all && (
            <div className="max-h-72 overflow-y-auto rounded-md border">
              <Table>
                <TableBody>
                  {unpaid.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="w-8">
                        <Checkbox aria-label={t('hr.payroll.pay.select', { name: l.employee.name })} checked={selected[l.id] !== undefined} onCheckedChange={(on) => toggle(l, on === true)} />
                      </TableCell>
                      <TableCell>
                        <span className="font-medium">{l.employee.name}</span>
                        <div className="text-xs text-muted-foreground">{t(`hr.payment.${l.payment_method}`)}{l.account_masked ? ` · ${l.account_masked}` : ''}</div>
                      </TableCell>
                      <TableCell className="w-40">
                        <Input
                          inputMode="decimal"
                          className="font-mono"
                          aria-label={t('hr.payroll.pay.amountOf', { name: l.employee.name })}
                          aria-invalid={errors[`amount-${l.id}`] ? true : undefined}
                          disabled={selected[l.id] === undefined}
                          value={selected[l.id] ?? l.remaining}
                          onChange={(e) => setSelected((s) => ({ ...s, [l.id]: e.target.value }))}
                        />
                        {errors[`amount-${l.id}`] && <p className="mt-1 text-xs text-destructive">{errors[`amount-${l.id}`]}</p>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {errors.lines && <p className="text-sm text-destructive">{errors.lines}</p>}
          {paying.length > 0 && <p role="status" className="text-sm font-medium" data-testid="pay-preview">{t('hr.payroll.pay.preview', { count: paying.length, amount: payingTotal })}</p>}
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pay.isPending}>{t('common.cancel')}</Button>
          <Button type="submit" form="pay-run-form" disabled={pay.isPending || unpaid.length === 0}>{t('hr.payroll.pay.submit')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Amount({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-mono text-lg font-semibold">{value}</dd>
    </div>
  )
}

/** "TDS ৳500.00 · PF ৳750.00" — the non-zero parts of a line's deductions. */
function deductionParts(line: PayrollLine, t: ReturnType<typeof useT>, money: (v: string) => string): string {
  const parts: [string, string][] = [
    [t('hr.payroll.tdsShort'), line.tds],
    [t('hr.payroll.pfShort'), line.pf_employee],
    [t('hr.payroll.advanceShort'), line.advance_recovery],
    [t('hr.payroll.otherShort'), line.other_deductions],
  ]
  return parts.filter(([, v]) => !isZeroDecimal(v)).map(([label, v]) => `${label} ${money(v)}`).join(' · ')
}

/** One payroll run: totals, per-employee lines with warnings, draft edits, approve / cancel / pay and the documents. */
export function PayrollRunPage() {
  const { runId = '' } = useParams()
  const backTo = useBackTo('/hr/payroll')
  const t = useT()
  const { date, number } = useI18n()
  const can = useCan()
  const me = useAuth()
  const money = useMoney()
  const monthLabel = useMonthLabel()
  const { data: run, error, isPending, refetch } = usePayrollRunQuery(runId)
  const action = useRunActionMutation(runId)
  const [editing, setEditing] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'approve' | 'cancel' | null>(null)
  const [paying, setPaying] = useState(false)

  const draft = run?.status === 'draft'
  const nothingPaid = run ? isZeroDecimal(run.totals.paid) : false
  // The preparer may not approve their own run (SELF_APPROVAL); an approved run is cancelled with payroll.manage and payroll.approve.
  // Only when the organization asks for a second approver (payroll_second_approver). Without access to the
  // settings (GET /hr/settings needs hr.view) Approve stays and the server's SELF_APPROVAL message is shown.
  const settings = useHrSettingsQuery(can('hr.view') && can('payroll.approve'))
  const ownRun = run?.prepared_by?.id === me.user.id && settings.data?.payroll_second_approver === true
  const canCancel = run ? can('payroll.manage') && (draft || (run.status === 'approved' && nothingPaid && can('payroll.approve'))) : false
  const documents = run ? run.status === 'approved' || run.status === 'paid' : false
  const warned = run?.lines.filter((l) => l.warnings.length > 0).length ?? 0
  const hasMethod = (m: PaymentMethod) => run?.lines.some((l) => l.payment_method === m) ?? false
  const COLS = 10

  const runAction = (name: 'recalculate' | 'approve' | 'cancel') =>
    action.mutate(name, {
      onSuccess: (updated) => toast.success(t(`hr.payroll.done.${name}`, { number: updated.number })),
      onError: (err) => toast.error(errorMessage(err)),
      onSettled: () => setConfirm(null),
    })

  return (
    <HrPage
      title={run ? t('hr.payroll.runTitle', { number: run.number }) : t('hr.payroll.title')}
      description={run ? `${run.branch.name} · ${monthLabel(run.period)}${run.kind === 'bonus' ? ` · ${run.festival_name ?? ''} (${number(run.bonus_percent ?? '0')}%)` : ''}` : undefined}
      actions={
        <>
          <Button variant="ghost" asChild><Link to={backTo}><ArrowLeftIcon data-icon="inline-start" /> {t('hr.payroll.back')}</Link></Button>
          {run && <DownloadButton path={salarySheetPath(run.id)} filename={`${run.number}-salary-sheet.pdf`} label={t('hr.payroll.salarySheet')} />}
          {run && documents && can('payroll.pay') && hasMethod('bank') && <DownloadButton path={advicePath(run.id, 'bank')} filename={`${run.number}-bank-advice.csv`} label={t('hr.payroll.bankAdvice')} />}
          {run && documents && can('payroll.pay') && hasMethod('mobile') && <DownloadButton path={advicePath(run.id, 'mobile')} filename={`${run.number}-bkash-advice.csv`} label={t('hr.payroll.mobileAdvice')} />}
        </>
      }
    >
      {isPending ? (
        <LoadingState rows={5} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={RUN_STATUS_VARIANT[run.status]}>{t(`hr.payroll.status.${run.status}`)}</Badge>
            <span className="text-sm text-muted-foreground">{t(`hr.payroll.kind.${run.kind}`)}</span>
            {run.prepared_by && <span className="text-sm text-muted-foreground">· {t('hr.payroll.preparedBy', { name: run.prepared_by.name ?? '—' })}</span>}
            {run.approved_by && run.approved_at && <span className="text-sm text-muted-foreground">· {t('hr.payroll.approvedBy', { name: run.approved_by.name ?? '—', date: date(run.approved_at) })}</span>}
            <div className="ml-auto flex flex-wrap gap-2">
              {draft && can('payroll.manage') && (
                <Button variant="outline" disabled={action.isPending} onClick={() => runAction('recalculate')}><RefreshCwIcon data-icon="inline-start" /> {t('hr.payroll.recalculate')}</Button>
              )}
              {draft && can('payroll.approve') && !ownRun && (
                <Button disabled={action.isPending || run.lines.length === 0} onClick={() => setConfirm('approve')}><CheckIcon data-icon="inline-start" /> {t('hr.payroll.approve')}</Button>
              )}
              {draft && can('payroll.approve') && ownRun && <span className="self-center text-sm text-muted-foreground">{t('hr.payroll.ownRun')}</span>}
              {run.status === 'approved' && can('payroll.pay') && (
                <Button onClick={() => setPaying(true)}><BanknoteIcon data-icon="inline-start" /> {t('hr.payroll.pay.open')}</Button>
              )}
              {canCancel && (
                <Button variant="outline" disabled={action.isPending} onClick={() => setConfirm('cancel')}><XIcon data-icon="inline-start" /> {t('hr.payroll.cancel')}</Button>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[2fr_3fr]">
            <Card>
              <CardHeader><CardTitle>{t('hr.payroll.totals')}</CardTitle></CardHeader>
              <CardContent>
                <dl className="grid grid-cols-2 gap-4">
                  <Amount label={t('hr.payroll.grossEarned')} value={money(run.totals.gross)} />
                  <Amount label={t('hr.payroll.deductions')} value={money(run.totals.deductions)} />
                  <Amount label={t('hr.payroll.net')} value={money(run.totals.net)} />
                  <Amount label={t('hr.payroll.paid')} value={money(run.totals.paid)} />
                </dl>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>{t('hr.payroll.byMethod')}</CardTitle></CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('hr.payroll.method')}</TableHead>
                      <TableHead className="text-right">{t('hr.payroll.employees')}</TableHead>
                      <TableHead className="text-right">{t('hr.payroll.net')}</TableHead>
                      <TableHead className="text-right">{t('hr.payroll.paid')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {run.totals_by_method.map((m) => (
                      <TableRow key={m.method}>
                        <TableCell>{t(`hr.payment.${m.method}`)}</TableCell>
                        <TableCell className="text-right font-mono">{m.employees}</TableCell>
                        <TableCell className="text-right font-mono">{money(m.net)}</TableCell>
                        <TableCell className="text-right font-mono">{money(m.paid)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          {warned > 0 && (
            <p role="status" className="flex items-center gap-2 text-sm text-warning-soft-foreground">
              <TriangleAlertIcon className="size-4" /> {t('hr.payroll.warnedLines', { count: warned })}
            </p>
          )}

          {run.lines.length === 0 ? (
            <EmptyState title={t('hr.payroll.noLines')} />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('hr.col.employee')}</TableHead>
                    <TableHead className="text-right">{t('hr.payroll.days')}</TableHead>
                    <TableHead className="text-right">{t('hr.payroll.unpaidDays')}</TableHead>
                    <TableHead className="text-right">{t('hr.payroll.grossEarned')}</TableHead>
                    <TableHead className="text-right">{t('hr.payroll.overtime')}</TableHead>
                    <TableHead className="text-right">{t('hr.payroll.bonus')}</TableHead>
                    <TableHead className="text-right">{t('hr.payroll.commission')}</TableHead>
                    <TableHead className="text-right">{t('hr.payroll.deductions')}</TableHead>
                    <TableHead className="text-right">{t('hr.payroll.net')}</TableHead>
                    <TableHead className="text-right">{t('hr.payroll.paid')}</TableHead>
                    <TableHead><span className="sr-only">{t('hr.actions')}</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {run.lines.map((l) => (
                    <Fragment key={l.id}>
                      <TableRow>
                        <TableCell>
                          <span className="font-medium">{l.employee.name}</span>
                          <div className="text-xs text-muted-foreground"><span className="font-mono">{l.employee.code}</span>{l.employee.designation ? ` · ${l.employee.designation}` : ''} · {t(`hr.payment.${l.payment_method}`)}</div>
                          {l.warnings.length > 0 && (
                            <ul className="mt-1 flex flex-col gap-0.5" aria-label={t('hr.payroll.warningsOf', { name: l.employee.name })}>
                              {l.warnings.map((w, i) => (
                                <li key={i} className="flex items-center gap-1 text-xs text-warning-soft-foreground"><TriangleAlertIcon className="size-3" /> {warningText(t, w, money)}</li>
                              ))}
                            </ul>
                          )}
                          {(l.additions_note || l.other_deductions_note) && (
                            <div className="mt-1 text-xs text-muted-foreground">{[l.additions_note && `+ ${l.additions_note}`, l.other_deductions_note && `− ${l.other_deductions_note}`].filter(Boolean).join(' · ')}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono">{l.employment_days}/{l.days_in_month}</TableCell>
                        <TableCell className="text-right font-mono">
                          {isZeroDecimal(l.unpaid_days) ? '—' : l.unpaid_days}
                          {!isZeroDecimal(l.unpaid_days) && <div className="text-xs text-muted-foreground">{unpaidParts(t, l.unpaid_breakdown)}</div>}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {money(l.gross_earned)}
                          {!isZeroDecimal(l.absence_deduction) && <div className="text-xs text-muted-foreground">{t('hr.payroll.absenceShort')} −{money(l.absence_deduction)}</div>}
                          {!isZeroDecimal(l.additions) && <div className="text-xs text-muted-foreground">{t('hr.payroll.additionsShort')} +{money(l.additions)}</div>}
                        </TableCell>
                        <TableCell className="text-right font-mono">{isZeroDecimal(l.overtime_pay) ? '—' : money(l.overtime_pay)}</TableCell>
                        <TableCell className="text-right font-mono">{isZeroDecimal(l.bonus) ? '—' : money(l.bonus)}</TableCell>
                        <TableCell className="text-right font-mono">
                          {isZeroDecimal(l.commission ?? '0') ? '—' : money(l.commission)}
                          {!isZeroDecimal(l.commission ?? '0') && l.commission_percent && <div className="text-xs text-muted-foreground">{t('hr.payroll.commissionOn', { percent: l.commission_percent, sales: money(l.commission_sales) })}</div>}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {money(l.total_deductions)}
                          <div className="text-xs text-muted-foreground">{deductionParts(l, t, money)}</div>
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold">{money(l.net_pay)}</TableCell>
                        <TableCell className="text-right font-mono">{money(l.paid_amount)}</TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          {draft && can('payroll.manage') && (
                            <Button variant="ghost" size="icon-sm" aria-label={t('hr.payroll.editLine', { name: l.employee.name })} onClick={() => setEditing(editing === l.id ? null : l.id)}><PencilIcon /></Button>
                          )}
                          {documents && <DownloadButton iconOnly path={payslipPath(run.id, l.id)} filename={`${run.number}-${l.employee.code}-payslip.pdf`} label={t('hr.payroll.payslipOf', { name: l.employee.name })} />}
                        </TableCell>
                      </TableRow>
                      {draft && editing === l.id && <LineEditor runId={run.id} line={l} colSpan={COLS} onDone={() => setEditing(null)} />}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          <ConfirmDialog
            open={confirm === 'approve'}
            onOpenChange={(o) => !o && setConfirm(null)}
            title={t('hr.payroll.approveTitle', { number: run.number })}
            description={
              <span className="flex flex-col gap-1">
                <span>{t('hr.payroll.approveHint')}</span>
                <span className="font-mono">{t('hr.payroll.approveTotals', { employees: run.lines.length, gross: money(run.totals.gross), deductions: money(run.totals.deductions), net: money(run.totals.net) })}</span>
                {warned > 0 && <span>{t('hr.payroll.warnedLines', { count: warned })}</span>}
              </span>
            }
            confirmLabel={t('hr.payroll.approve')}
            destructive={false}
            pending={action.isPending}
            onConfirm={() => runAction('approve')}
          />
          <ConfirmDialog
            open={confirm === 'cancel'}
            onOpenChange={(o) => !o && setConfirm(null)}
            title={t('hr.payroll.cancelTitle', { number: run.number })}
            description={draft ? t('hr.payroll.cancelDraftHint') : t('hr.payroll.cancelApprovedHint')}
            confirmLabel={t('hr.payroll.cancel')}
            pending={action.isPending}
            onConfirm={() => runAction('cancel')}
          />
          {run.status === 'approved' && can('payroll.pay') && paying && <PayDialog run={run} open={paying} onClose={() => setPaying(false)} />}
        </>
      )}
    </HrPage>
  )
}
