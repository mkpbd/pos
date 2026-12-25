import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { pageFrom, useListState, useUrlFilters } from '@/lib/use-url-filters'
import { PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { isOpenForDesign } from '@/components/common/page-window-designs'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { RUN_KINDS, RUN_STATUSES, usePayrollRunsQuery, usePrepareRunMutation, type RunKind, type RunStatus } from '@/features/hr/payroll-api'
import { RUN_STATUS_VARIANT, thisPeriod, useMoney, useMonthLabel } from '@/features/hr/payroll-helpers'
import { fieldErrorMap } from '@/lib/forms'
import { useSessionStore } from '@/stores/session-store'
import { useT } from '@/i18n/use-i18n'

const ALL = '__all'
const PERCENT = /^\d{1,4}(\.\d{1,2})?$/

function NewRunDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const navigate = useNavigate()
  const prepare = usePrepareRunMutation()
  const activeBranch = useSessionStore((s) => s.activeBranchId)
  const [branchId, setBranchId] = useState(activeBranch ?? '')
  const [kind, setKind] = useState<RunKind>('salary')
  const [period, setPeriod] = useState(thisPeriod)
  const [festival, setFestival] = useState('')
  const [percent, setPercent] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!branchId) local.branch_id = t('hr.form.error.required')
    if (!/^\d{4}-\d{2}$/.test(period)) local.period = t('hr.form.error.required')
    if (kind === 'bonus' && !festival.trim()) local.festival_name = t('hr.form.error.required')
    if (kind === 'bonus' && percent.trim() !== '' && (!PERCENT.test(percent.trim()) || Number(percent) > 1000)) local.bonus_percent = t('hr.payroll.error.percent')
    setErrors(local)
    if (Object.keys(local).length > 0) return
    const input = kind === 'bonus'
      ? { branch_id: branchId, kind, period, festival_name: festival.trim(), ...(percent.trim() ? { bonus_percent: percent.trim() } : {}) }
      : { branch_id: branchId, kind, period }
    prepare.mutate(input, {
      onSuccess: ({ run, skipped }) => {
        toast.success(t('hr.payroll.prepared', { number: run.number }))
        if (skipped.length > 0) toast.message(t('hr.payroll.skipped', { count: skipped.length, names: skipped.map((x) => x.name).join(', ') }))
        onClose()
        navigate(`/hr/payroll/${run.id}`)
      },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <Dialog window="window.hr.payroll-run" open={open} onOpenChange={(o) => { if (!o && !prepare.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('hr.payroll.new')}</DialogTitle>
          <DialogDescription>{t('hr.payroll.newHint')}</DialogDescription>
        </DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="new-run-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <PageItem id="branch_id" stays={!!errors.branch_id}>
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">{words(t('hr.field.branch'))}</span>
                <BranchSelect value={branchId} onChange={setBranchId} label={words(t('hr.field.branch'))} className="w-full" />
                {errors.branch_id && <p className="text-sm text-destructive">{errors.branch_id}</p>}
              </div>
            )}
          </PageItem>
          <PageItem id="kind">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">{words(t('hr.payroll.kind'))}</span>
                <Select value={kind} onValueChange={(v) => setKind(v as RunKind)}>
                  <SelectTrigger className="w-full" aria-label={words(t('hr.payroll.kind'))}><SelectValue /></SelectTrigger>
                  <SelectContent>{RUN_KINDS.map((k) => <SelectItem key={k} value={k}>{t(`hr.payroll.kind.${k}`)}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
          </PageItem>
          <FormField name="period" label={t('hr.payroll.period')} error={errors.period}>
            <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          </FormField>
          {kind === 'bonus' && (
            <>
              <FormField name="festival_name" label={t('hr.payroll.festival')} error={errors.festival_name} hint={t('hr.payroll.festivalHint')}>
                <Input maxLength={100} value={festival} onChange={(e) => setFestival(e.target.value)} />
              </FormField>
              <FormField name="bonus_percent" label={t('hr.payroll.bonusPercent')} error={errors.bonus_percent} hint={t('hr.payroll.bonusPercentHint')}>
                <Input inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} />
              </FormField>
            </>
          )}
          {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onClose} disabled={prepare.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">{(words) => <Button type="submit" form="new-run-form" disabled={prepare.isPending}>{words(t('hr.payroll.prepare'))}</Button>}</PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** HR → Payroll (payroll.view): the runs of the user's branches; a new run (payroll.manage). */
export function PayrollRunsPage() {
  const t = useT()
  const can = useCan()
  const money = useMoney()
  const monthLabel = useMonthLabel()
  // HR-02: the filters live in the URL, so Back from a run shows the same list.
  const [url, setUrl] = useUrlFilters({ branch: '', period: '', kind: ALL, status: ALL, page: '1' })
  const { branch: branchId, period } = url
  const kind = ((RUN_KINDS as readonly string[]).includes(url.kind) ? url.kind : ALL) as RunKind | typeof ALL
  const status = ((RUN_STATUSES as readonly string[]).includes(url.status) ? url.status : ALL) as RunStatus | typeof ALL
  const page = pageFrom(url.page)
  const listState = useListState()
  const [creating, setCreating] = useState(false)
  // UX-HR-05: an empty list under narrowed filters says so and offers the way back to every run.
  const filtered = branchId !== '' || period !== '' || kind !== ALL || status !== ALL
  const clearFilters = () => setUrl({ branch: '', period: '', kind: ALL, status: ALL, page: '1' })
  const { data, error, isPending, refetch } = usePayrollRunsQuery({
    page,
    branch_id: branchId || undefined,
    period: period || undefined,
    kind: kind === ALL ? undefined : kind,
    status: status === ALL ? undefined : status,
  })
  const filter = (key: 'branch' | 'period' | 'kind' | 'status') => (value: string) => setUrl({ [key]: value, page: '1' })

  return (
    <HrPage
      title={t('hr.payroll.title')}
      description={t('hr.payroll.description')}
      actions={can('payroll.manage') && <PageItem id="create">{(words) => <Button onClick={() => setCreating(true)}><PlusIcon data-icon="inline-start" /> {words(t('hr.payroll.new'))}</Button>}</PageItem>}
    >
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="branch"><BranchSelect all value={branchId} onChange={filter('branch')} label={t('hr.filter.branch')} /></PageItem>
          <PageItem id="period"><Input type="month" aria-label={t('hr.payroll.filter.period')} className="w-44" value={period} onChange={(e) => filter('period')(e.target.value)} /></PageItem>
          <PageItem id="kind">
            <Select value={kind} onValueChange={filter('kind')}>
              <SelectTrigger className="w-40" aria-label={t('hr.payroll.filter.kind')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('hr.payroll.filter.allKinds')}</SelectItem>
                {RUN_KINDS.map((k) => <SelectItem key={k} value={k}>{t(`hr.payroll.kind.${k}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="status">
            <Select value={status} onValueChange={filter('status')}>
              <SelectTrigger className="w-40" aria-label={t('hr.filter.status')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('hr.filter.allStatuses')}</SelectItem>
                {RUN_STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`hr.payroll.status.${s}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={4} label={t('hr.payroll.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filtered
            ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={clearFilters}>{t('purchasing.filter.clear')}</Button>} />
            : <EmptyState title={t('hr.payroll.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="run">{t('hr.payroll.run')}</TableHead>
                    <TableHead column="period">{t('hr.payroll.period')}</TableHead>
                    <TableHead column="branch" className="hidden md:table-cell">{t('hr.col.branch')}</TableHead>
                    <TableHead column="employees" className="hidden text-right sm:table-cell">{t('hr.payroll.employees')}</TableHead>
                    <TableHead column="net" className="text-right">{t('hr.payroll.net')}</TableHead>
                    <TableHead column="paid" className="hidden text-right lg:table-cell">{t('hr.payroll.paid')}</TableHead>
                    <TableHead column="status">{t('hr.col.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell column="run">
                        <Link to={`/hr/payroll/${r.id}`} state={listState} className="font-mono font-medium hover:underline">{r.number}</Link>
                        <div className="text-xs text-muted-foreground">{r.kind === 'bonus' ? `${t('hr.payroll.kind.bonus')} · ${r.festival_name ?? ''}` : t('hr.payroll.kind.salary')}</div>
                      </TableCell>
                      <TableCell column="period" className="text-sm">{monthLabel(r.period)}</TableCell>
                      <TableCell column="branch" className="hidden text-sm md:table-cell">{r.branch.name}</TableCell>
                      <TableCell column="employees" className="hidden text-right font-mono sm:table-cell">{r.employees}</TableCell>
                      <TableCell column="net" className="text-right font-mono">{money(r.totals.net)}</TableCell>
                      <TableCell column="paid" className="hidden text-right font-mono lg:table-cell">{money(r.totals.paid)}</TableCell>
                      <TableCell column="status"><Badge variant={RUN_STATUS_VARIANT[r.status]}>{t(`hr.payroll.status.${r.status}`)}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={(p) => setUrl({ page: String(p) })} /></PagePart>
          </>
        )}
      </PagePart>
      {can('payroll.manage') && (creating || isOpenForDesign('window.hr.payroll-run')) && <NewRunDialog open={creating} onClose={() => setCreating(false)} />}
    </HrPage>
  )
}
