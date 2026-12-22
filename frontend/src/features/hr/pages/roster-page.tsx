import { useEffect, useRef, useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon, CopyIcon, Loader2Icon, SaveIcon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { DownloadButton } from '@/features/hr/components/download-button'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { todayIso } from '@/features/hr/helpers'
import { rosterPrintPath, useCopyRosterMutation, useRosterQuery, useSaveRosterMutation, type RosterGrid, type Shift } from '@/features/hr/roster-api'
import { addDaysIso, cellKey, changedCells, employedOn, shiftLabel, weekStart, type DraftCell } from '@/features/hr/roster-helpers'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { useSessionStore } from '@/stores/session-store'

const USUAL = '__usual'
const OFF = '__off'

/** The shift code as a coloured chip (read-only cells and the legend). */
function ShiftChip({ shift }: { shift: Shift }) {
  return (
    <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold" style={shift.color ? { backgroundColor: `${shift.color}22`, color: shift.color } : undefined}>
      {shift.code}
    </span>
  )
}

function CopyDialog({ open, branchId, from, onClose }: { open: boolean; branchId: string; from: string; onClose: () => void }) {
  const t = useT()
  const { date } = useI18n()
  const copy = useCopyRosterMutation()
  const [weeks, setWeeks] = useState('1')
  const [overwrite, setOverwrite] = useState(false)
  const source = { from: addDaysIso(from, -7), to: addDaysIso(from, -1) }
  const short = (d: string) => date(d, { day: 'numeric', month: 'short' })

  const submit = () => copy.mutate(
    { branch_id: branchId, source_from: source.from, source_to: source.to, target_from: from, target_to: addDaysIso(from, 7 * Number(weeks) - 1), overwrite },
    {
      onSuccess: (r) => { toast.success(t('hr.roster.copyDone', { created: r.created, updated: r.updated, skipped: r.skipped })); onClose() },
      onError: (err) => toast.error(errorMessage(err)),
    },
  )

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !copy.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('hr.roster.copyTitle')}</DialogTitle>
          <DialogDescription>{t('hr.roster.copyHint', { from: short(source.from), to: short(source.to) })}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>{t('hr.roster.copyWeeks')}</Label>
            <Select value={weeks} onValueChange={setWeeks}>
              <SelectTrigger className="w-40" aria-label={t('hr.roster.copyWeeks')}><SelectValue /></SelectTrigger>
              <SelectContent>{['1', '2', '3', '4', '8'].map((w) => <SelectItem key={w} value={w}>{t('hr.roster.weeksCount', { count: w })}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <Label className="flex items-center gap-2 font-normal">
            <Checkbox checked={overwrite} onCheckedChange={(v) => setOverwrite(v === true)} />
            {t('hr.roster.copyOverwrite')}
          </Label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={copy.isPending}>{t('common.cancel')}</Button>
          <Button onClick={submit} disabled={copy.isPending}>
            {copy.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <CopyIcon data-icon="inline-start" />} {t('hr.roster.copy')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The week grid: employees × days; managers pick a shift / day off per cell and save the changes together. */
function RosterEditor({ grid, canManage, onUnsaved }: { grid: RosterGrid; canManage: boolean; onUnsaved: (count: number) => void }) {
  const t = useT()
  const { date } = useI18n()
  const save = useSaveRosterMutation()
  const [draft, setDraft] = useState<Record<string, DraftCell>>({})
  const shifts = new Map(grid.shifts.map((s) => [s.id, s]))
  const usable = grid.shifts.filter((s) => s.is_active)
  const changes = changedCells(grid, draft)
  // UX-HR-01: the page needs the count to ask before a week or branch change drops them.
  useEffect(() => onUnsaved(changes.length), [changes.length, onUnsaved])

  const valueOf = (employeeId: string, day: string): DraftCell => {
    const key = cellKey(employeeId, day)
    if (key in draft) return draft[key] ?? null
    const saved = grid.rows.find((r) => r.employee.id === employeeId)?.cells[day]
    return saved ? { kind: saved.kind, shift_id: saved.shift_id } : null
  }
  const setCell = (employeeId: string, day: string, value: string) =>
    setDraft((d) => ({ ...d, [cellKey(employeeId, day)]: value === USUAL ? null : value === OFF ? { kind: 'off', shift_id: null } : { kind: 'shift', shift_id: value } }))

  const submit = () => save.mutate({ branchId: grid.branch_id, cells: changes }, {
    onSuccess: ({ changed }) => toast.success(t('hr.roster.saved', { count: changed })),
    onError: (err) => toast.error(errorMessage(err)),
  })

  if (grid.rows.length === 0) return <EmptyState title={t('hr.roster.empty')} />

  return (
    <div className="flex flex-col gap-3">
      {canManage && usable.length === 0 && <p className="text-sm text-muted-foreground">{t('hr.roster.noShifts')}</p>}
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label={t('hr.roster.title')}>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 z-10 min-w-44 bg-background">{t('hr.roster.employee')}</TableHead>
              {grid.days.map((d) => (
                <TableHead key={d.date} className={cn('min-w-28 text-center', d.day && 'bg-muted/60')} title={d.holiday ?? undefined}>
                  <div>{date(d.date, { weekday: 'short' })}</div>
                  <div className="text-xs font-normal text-muted-foreground">{date(d.date, { day: 'numeric', month: 'short' })}</div>
                  {d.day && <div className="text-[10px] font-normal text-muted-foreground">{d.day === 'holiday' ? (d.holiday ?? t('hr.roster.holiday')) : t('hr.roster.weeklyOff')}</div>}
                </TableHead>
              ))}
              <TableHead className="text-right">{t('hr.roster.total')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {grid.rows.map((row) => (
              <TableRow key={row.employee.id}>
                <TableCell className="sticky left-0 z-10 bg-background">
                  <div className="font-medium">{row.employee.name}</div>
                  <div className="text-xs text-muted-foreground">{row.employee.code}{row.employee.designation ? ` · ${row.employee.designation}` : ''}</div>
                </TableCell>
                {grid.days.map((d) => {
                  const cell = valueOf(row.employee.id, d.date)
                  const label = t('hr.roster.cellLabel', { name: row.employee.name, date: date(d.date, { weekday: 'short', day: 'numeric', month: 'short' }) })
                  const dirty = cellKey(row.employee.id, d.date) in draft && changes.some((c) => c.employee_id === row.employee.id && c.date === d.date)
                  if (!employedOn(row.employee, d.date)) {
                    return <TableCell key={d.date} className="text-center text-muted-foreground" title={t('hr.roster.notEmployed')}>–</TableCell>
                  }
                  const shift = cell?.kind === 'shift' && cell.shift_id ? shifts.get(cell.shift_id) : undefined
                  return (
                    <TableCell key={d.date} className={cn('text-center', d.day && 'bg-muted/30', dirty && 'bg-amber-50 dark:bg-amber-950/40')}>
                      {canManage ? (
                        <Select value={cell === null ? USUAL : cell.kind === 'off' ? OFF : (cell.shift_id ?? USUAL)} onValueChange={(v) => setCell(row.employee.id, d.date, v)}>
                          <SelectTrigger size="sm" className="w-full min-w-24" aria-label={label}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={USUAL}>{t('hr.roster.usual')}</SelectItem>
                            {/* A switched-off shift stays listed only where it is already given. */}
                            {[...usable, ...(shift && !shift.is_active ? [shift] : [])].map((s) => <SelectItem key={s.id} value={s.id}>{shiftLabel(s)}</SelectItem>)}
                            <SelectItem value={OFF}>{t('hr.roster.off')}</SelectItem>
                          </SelectContent>
                        </Select>
                      ) : shift ? (
                        <span title={shiftLabel(shift)}><ShiftChip shift={shift} /></span>
                      ) : cell?.kind === 'off' ? (
                        <span className="text-xs font-medium">{t('hr.roster.offShort')}</span>
                      ) : (
                        <span className="text-xs text-muted-foreground" title={t('hr.roster.usual')}>·</span>
                      )}
                    </TableCell>
                  )
                })}
                <TableCell className="whitespace-nowrap text-right text-sm">{t('hr.roster.totalValue', { shifts: row.totals.shift_days, hours: row.totals.hours })}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {grid.shifts.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1"><ShiftChip shift={s} /> {s.name} {s.starts_at}–{s.ends_at}{s.crosses_midnight ? ` (${t('hr.shifts.nextDay')})` : ''}</span>
        ))}
        <span>{t('hr.roster.legendUsual', { start: grid.defaults.work_starts_at, hours: grid.defaults.work_hours_per_day })}</span>
      </div>
      {canManage && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {changes.length > 0 && <span className="text-sm text-muted-foreground" role="status">{t('hr.roster.unsaved', { count: changes.length })}</span>}
          <Button variant="outline" disabled={changes.length === 0 || save.isPending} onClick={() => setDraft({})}><Undo2Icon data-icon="inline-start" /> {t('hr.roster.discard')}</Button>
          <Button disabled={changes.length === 0 || save.isPending} onClick={submit}>
            {save.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SaveIcon data-icon="inline-start" />} {t('hr.roster.save')}
          </Button>
        </div>
      )}
    </div>
  )
}

/** HR3a: the duty roster of a branch, a week (Saturday – Friday) at a time (attendance.view; changes need attendance.manage). */
export function RosterPage() {
  const t = useT()
  const { date } = useI18n()
  const can = useCan()
  const me = useAuth()
  const active = useSessionStore((s) => s.activeBranchId)
  const [branchId, setBranchId] = useState(active ?? me.branches[0]?.id ?? '')
  const [from, setFrom] = useState(() => weekStart(todayIso()))
  const [copying, setCopying] = useState(false)
  const to = addDaysIso(from, 6)
  const grid = useRosterQuery(branchId, from, to)
  const canManage = can('attendance.manage')
  // UX-HR-01: unsaved cells are not dropped by the week buttons, the branch list or a link without a question.
  const [unsaved, setUnsaved] = useState(0)
  const [pending, setPending] = useState<(() => void) | null>(null)
  const leavingRef = useRef(false)
  const ask = (go: () => void) => { if (unsaved > 0) setPending(() => go); else go() }

  return (
    <HrPage
      title={t('hr.roster.title')}
      description={t('hr.roster.description')}
      actions={branchId && (
        <>
          {canManage && <Button variant="outline" onClick={() => setCopying(true)}><CopyIcon data-icon="inline-start" /> {t('hr.roster.copy')}</Button>}
          <DownloadButton path={rosterPrintPath(branchId, from, to)} filename={`duty-roster-${from}.pdf`} label={t('hr.roster.print')} />
        </>
      )}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label>{t('hr.field.branch')}</Label>
          <BranchSelect value={branchId} onChange={(id) => { if (id !== branchId) ask(() => setBranchId(id)) }} label={t('hr.field.branch')} />
        </div>
        <div className="flex items-center gap-1" role="group" aria-label={t('hr.roster.week')}>
          <Button variant="outline" size="icon" aria-label={t('hr.roster.prevWeek')} onClick={() => ask(() => setFrom(addDaysIso(from, -7)))}><ChevronLeftIcon /></Button>
          <span className="min-w-48 text-center text-sm font-medium" aria-live="polite">
            {date(from, { day: 'numeric', month: 'short' })} – {date(to, { day: 'numeric', month: 'short', year: 'numeric' })}
          </span>
          <Button variant="outline" size="icon" aria-label={t('hr.roster.nextWeek')} onClick={() => ask(() => setFrom(addDaysIso(from, 7)))}><ChevronRightIcon /></Button>
          <Button variant="ghost" size="sm" onClick={() => { const week = weekStart(todayIso()); if (week !== from) ask(() => setFrom(week)) }}>{t('hr.roster.thisWeek')}</Button>
        </div>
      </div>
      {!canManage && <p className="text-sm text-muted-foreground">{t('hr.roster.readOnly')}</p>}
      {!branchId ? (
        <EmptyState title={t('hr.chooseBranch')} />
      ) : grid.isPending ? (
        <LoadingState rows={5} label={t('hr.roster.loading')} />
      ) : grid.error ? (
        <ErrorState error={grid.error} onRetry={() => grid.refetch()} />
      ) : (
        <RosterEditor key={`${grid.data.branch_id}-${grid.data.from}-${grid.dataUpdatedAt}`} grid={grid.data} canManage={canManage} onUnsaved={setUnsaved} />
      )}
      {canManage && branchId && <CopyDialog open={copying} branchId={branchId} from={from} onClose={() => setCopying(false)} />}
      <UnsavedGuard when={unsaved > 0} leavingRef={leavingRef} />
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && setPending(null)}
        title={t('hr.roster.discardTitle', { count: unsaved })}
        description={t('hr.roster.discardText')}
        confirmLabel={t('hr.roster.discard')}
        onConfirm={() => { const go = pending; setPending(null); setUnsaved(0); go?.() }}
      />
    </HrPage>
  )
}
