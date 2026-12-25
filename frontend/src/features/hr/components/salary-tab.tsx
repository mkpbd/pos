import { useState } from 'react'
import { PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { todayIso } from '@/features/hr/helpers'
import { useSalaryQuery, useSaveSalaryMutation, type SalaryAmounts, type SalaryStructure } from '@/features/hr/payroll-api'
import { isMoney, SALARY_PARTS, useMoney } from '@/features/hr/payroll-helpers'
import { fieldErrorMap } from '@/lib/forms'
import { sumDecimals } from '@/lib/money'
import { useI18n, useT } from '@/i18n/use-i18n'

type Draft = SalaryAmounts & { effective_from: string; tds_monthly: string; pf_enabled: boolean; notes: string }

function SalaryDialog({ employeeId, current, open, onClose }: { employeeId: string; current: SalaryStructure | null; open: boolean; onClose: () => void }) {
  const t = useT()
  const money = useMoney()
  const save = useSaveSalaryMutation(employeeId)
  const blank = (): Draft => ({
    effective_from: todayIso().slice(0, 8) + '01',
    basic: current?.basic ?? '', house_rent: current?.house_rent ?? '0', medical: current?.medical ?? '0', conveyance: current?.conveyance ?? '0',
    other_allowance: current?.other_allowance ?? '0', tds_monthly: current?.tds_monthly ?? '0', pf_enabled: current?.pf_enabled ?? false, notes: '',
  })
  const [draft, setDraft] = useState<Draft>(blank)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const amounts = SALARY_PARTS.map(([key]) => draft[key])
  const gross = amounts.every(isMoney) ? sumDecimals(amounts) : null
  const close = () => { setDraft(blank()); setErrors({}); onClose() }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!draft.effective_from) local.effective_from = t('hr.form.error.required')
    for (const key of [...SALARY_PARTS.map(([k]) => k), 'tds_monthly'] as const) if (!isMoney(draft[key])) local[key] = t('hr.salary.error.amount')
    setErrors(local)
    if (Object.keys(local).length > 0) return
    save.mutate({
      effective_from: draft.effective_from,
      basic: draft.basic.trim(), house_rent: draft.house_rent.trim(), medical: draft.medical.trim(), conveyance: draft.conveyance.trim(), other_allowance: draft.other_allowance.trim(),
      tds_monthly: draft.tds_monthly.trim(), pf_enabled: draft.pf_enabled, notes: draft.notes.trim() || null,
    }, {
      onSuccess: () => { toast.success(t('hr.salary.saved')); close() },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <Dialog window="window.hr.salary" open={open} onOpenChange={(o) => { if (!o && !save.isPending) close() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('hr.salary.new')}</DialogTitle>
          <DialogDescription>{t('hr.salary.newHint')}</DialogDescription>
        </DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="salary-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormField name="effective_from" label={t('hr.salary.effectiveFrom')} error={errors.effective_from} className="sm:col-span-2">
            <Input type="date" value={draft.effective_from} onChange={(e) => set({ effective_from: e.target.value })} />
          </FormField>
          {SALARY_PARTS.map(([key, label]) => (
            <FormField key={key} name={key} label={t(label)} error={errors[key]}>
              <Input inputMode="decimal" className="font-mono" value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} />
            </FormField>
          ))}
          <PageItem id="gross">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">{words(t('hr.salary.gross'))}</span>
                <output aria-label={words(t('hr.salary.gross'))} className="font-mono text-lg font-semibold">{gross === null ? '—' : money(gross)}</output>
              </div>
            )}
          </PageItem>
          <FormField name="tds_monthly" label={t('hr.salary.tds')} error={errors.tds_monthly} hint={t('hr.salary.tdsHint')}>
            <Input inputMode="decimal" className="font-mono" value={draft.tds_monthly} onChange={(e) => set({ tds_monthly: e.target.value })} />
          </FormField>
          <PageItem id="pf_enabled">
            {(words) => (
              <div className="flex items-center gap-2 self-end pb-2">
                <Switch id="salary-pf" checked={draft.pf_enabled} onCheckedChange={(pf_enabled) => set({ pf_enabled })} />
                <Label htmlFor="salary-pf" className="font-normal">{words(t('hr.salary.pf'))}</Label>
              </div>
            )}
          </PageItem>
          <FormField name="notes" label={t('hr.field.notes')} error={errors.notes} className="sm:col-span-2">
            <Input maxLength={255} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
          </FormField>
          {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={close} disabled={save.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">{(words) => <Button type="submit" form="salary-form" disabled={save.isPending}>{words(t('common.save'))}</Button>}</PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Employee profile → Salary (payroll.view): the structure in force, its history, and a new one from a date (payroll.manage). */
export function SalaryTab({ employeeId }: { employeeId: string }) {
  const t = useT()
  const { date } = useI18n()
  const money = useMoney()
  const can = useCan()
  const salary = useSalaryQuery(employeeId)
  const [adding, setAdding] = useState(false)

  if (salary.isPending) return <PagePart id="salary"><LoadingState rows={3} /></PagePart>
  if (salary.error) return <PagePart id="salary"><ErrorState error={salary.error} onRetry={() => salary.refetch()} /></PagePart>
  const { current, history, locked_through: locked } = salary.data

  return (
    <PageLayout className="flex flex-col gap-6">
      <PagePart id="salary">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PageItem id="heading"><h2 className="font-medium">{current ? t('hr.salary.current', { date: date(current.effective_from) }) : t('hr.salary.title')}</h2></PageItem>
          {can('payroll.manage') && <PageItem id="create">{(words) => <Button variant="outline" onClick={() => setAdding(true)}><PlusIcon data-icon="inline-start" /> {words(t('hr.salary.new'))}</Button>}</PageItem>}
        </div>
        {locked && <PageItem id="note"><p className="text-sm text-muted-foreground">{t('hr.salary.lockedThrough', { date: date(locked) })}</p></PageItem>}
        {current ? (
          <PageFields as="dl" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {SALARY_PARTS.map(([key, label]) => (
              <PageItem key={key} id={key}>{(words) => <div className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">{words(t(label))}</dt><dd className="font-mono text-sm">{money(current[key])}</dd></div>}</PageItem>
            ))}
            <PageItem id="gross">{(words) => <div className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">{words(t('hr.salary.gross'))}</dt><dd className="font-mono text-sm font-semibold">{money(current.gross)}</dd></div>}</PageItem>
            <PageItem id="tds_monthly">{(words) => <div className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">{words(t('hr.salary.tds'))}</dt><dd className="font-mono text-sm">{money(current.tds_monthly)}</dd></div>}</PageItem>
            <PageItem id="pf_enabled">{(words) => <div className="flex flex-col gap-0.5"><dt className="text-xs text-muted-foreground">{words(t('hr.salary.pfShort'))}</dt><dd className="text-sm">{current.pf_enabled ? t('hr.salary.pfOn') : t('hr.salary.pfOff')}</dd></div>}</PageItem>
          </PageFields>
        ) : (
          <EmptyState title={t('hr.salary.none')} />
        )}
      </PagePart>
      {history.length > 0 && (
        <PagePart id="salary_history">
          <section className="flex flex-col gap-2">
            <PageItem id="heading">{(words) => <h3 className="text-sm font-medium">{words(t('hr.salary.history'))}</h3>}</PageItem>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="effective_from">{t('hr.salary.effectiveFrom')}</TableHead>
                    <TableHead column="basic" className="text-right">{t('hr.salary.basic')}</TableHead>
                    <TableHead column="gross" className="text-right">{t('hr.salary.gross')}</TableHead>
                    <TableHead column="tds_monthly" className="hidden text-right sm:table-cell">{t('hr.salary.tds')}</TableHead>
                    <TableHead column="set_by" className="hidden md:table-cell">{t('hr.salary.setBy')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell column="effective_from">{date(s.effective_from)}{s.notes && <div className="text-xs text-muted-foreground">{s.notes}</div>}</TableCell>
                      <TableCell column="basic" className="text-right font-mono">{money(s.basic)}</TableCell>
                      <TableCell column="gross" className="text-right font-mono">{money(s.gross)}</TableCell>
                      <TableCell column="tds_monthly" className="hidden text-right font-mono sm:table-cell">{money(s.tds_monthly)}</TableCell>
                      <TableCell column="set_by" className="hidden text-sm md:table-cell">{s.created_by?.name ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </section>
        </PagePart>
      )}
      {can('payroll.manage') && <SalaryDialog key={current?.id ?? 'none'} employeeId={employeeId} current={current} open={adding} onClose={() => setAdding(false)} />}
    </PageLayout>
  )
}
