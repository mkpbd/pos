import { useRef, useState } from 'react'
import { CheckCheckIcon, Loader2Icon, UploadIcon } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { ImportPunchesDialog } from '@/features/hr/components/import-punches-dialog'
import { atTime, dutyText, hhmm, todayIso } from '@/features/hr/helpers'
import { useAttendanceSheetQuery, useSaveSheetMutation, type AttendanceSheet, type AttendanceStatus, type SheetRow, type SheetRowInput } from '@/features/hr/api'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useSessionStore } from '@/stores/session-store'

/** Marked on the sheet (leave comes only from an approved request). */
const MARKABLE: AttendanceStatus[] = ['present', 'late', 'half_day', 'absent', 'weekly_off', 'holiday']
const SHORTCUTS: Record<string, AttendanceStatus> = { p: 'present', a: 'absent', l: 'late', h: 'half_day' }
const UNMARKED = '__unmarked'

type Edit = { status: AttendanceStatus | null; in: string; out: string; overtime: string; note: string }

const baseOf = (row: SheetRow): Edit => ({
  status: row.status,
  in: hhmm(row.clock_in_at),
  out: hhmm(row.clock_out_at),
  overtime: String(row.overtime_minutes ?? 0),
  note: row.note ?? '',
})

const same = (a: Edit, b: Edit) => a.status === b.status && a.in === b.in && a.out === b.out && a.overtime === b.overtime && a.note.trim() === b.note.trim()

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (['INPUT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable)
}

/** The rows of one branch and day; remounted (fresh edits) whenever the server's sheet changes. */
function SheetEditor({ sheet, canMark }: { sheet: AttendanceSheet; canMark: boolean }) {
  const t = useT()
  const save = useSaveSheetMutation()
  const base = Object.fromEntries(sheet.rows.map((r) => [r.employee.id, baseOf(r)]))
  const [edits, setEdits] = useState<Record<string, Edit>>(base)
  const [rowErrors, setRowErrors] = useState<string[]>([])
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([])
  const dirty = sheet.rows.filter((r) => !same(edits[r.employee.id] as Edit, base[r.employee.id] as Edit))
  const unmarked = sheet.rows.filter((r) => (edits[r.employee.id] as Edit).status === null)

  const set = (id: string, patch: Partial<Edit>) => setEdits((all) => ({ ...all, [id]: { ...(all[id] as Edit), ...patch } }))

  const onRowKey = (e: React.KeyboardEvent<HTMLTableRowElement>, row: SheetRow, index: number) => {
    if (!canMark || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
    const status = SHORTCUTS[e.key.toLowerCase()]
    if (status && row.status !== 'leave') {
      e.preventDefault()
      set(row.employee.id, { status })
      rowRefs.current[index + 1]?.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      rowRefs.current[index + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
    }
  }

  const submit = () => {
    const rows: SheetRowInput[] = []
    const missingReason: string[] = []
    for (const r of dirty) {
      const edit = edits[r.employee.id] as Edit
      const was = base[r.employee.id] as Edit
      if (edit.status === null) continue
      const input: SheetRowInput = { employee_id: r.employee.id, status: edit.status, note: edit.note.trim() || null }
      // Times are sent only when changed (the server keeps the exact clock times otherwise).
      if (edit.in !== was.in) input.clock_in_at = edit.in ? atTime(sheet.date, edit.in) : null
      if (edit.out !== was.out) input.clock_out_at = edit.out ? atTime(sheet.date, edit.out) : null
      if (edit.overtime.trim() !== '') input.overtime_minutes = Math.max(0, Math.round(Number(edit.overtime)) || 0)
      // HR3b: changing what the clock or a device recorded needs a reason (the server insists too).
      if ((input.clock_in_at !== undefined || input.clock_out_at !== undefined) && (r.source === 'clock' || r.source === 'import') && !input.note) {
        missingReason.push(t('hr.sheet.rowError', { name: r.employee.name, message: t('hr.sheet.reasonNeeded') }))
      }
      rows.push(input)
    }
    if (rows.length === 0) return toast.message(t('hr.sheet.nothingChanged'))
    if (missingReason.length > 0) return setRowErrors(missingReason)
    setRowErrors([])
    save.mutate({ branch_id: sheet.branch_id, date: sheet.date, rows }, {
      onSuccess: ({ changed }) => toast.success(t('hr.sheet.saved', { count: changed })),
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') {
          const messages = Object.entries(err.fieldErrors).map(([key, msgs]) => {
            const index = /^rows\.(\d+)\./.exec(key)?.[1]
            const name = index === undefined ? null : sheet.rows.find((r) => r.employee.id === rows[Number(index)]?.employee_id)?.employee.name
            return name ? t('hr.sheet.rowError', { name, message: msgs[0] ?? '' }) : (msgs[0] ?? err.message)
          })
          setRowErrors(messages)
        } else {
          toast.error(errorMessage(err))
        }
      },
    })
  }

  if (sheet.rows.length === 0) return <EmptyState title={t('hr.sheet.empty')} />

  return (
    <div className="flex flex-col gap-3">
      {canMark && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" disabled={unmarked.length === 0} onClick={() => setEdits((all) => Object.fromEntries(Object.entries(all).map(([id, e]) => [id, e.status === null ? { ...e, status: 'present' as const } : e])))}>
            <CheckCheckIcon data-icon="inline-start" /> {t('hr.sheet.markAll')}
          </Button>
          <span className="text-xs text-muted-foreground">{t('hr.sheet.shortcuts')}</span>
          <div className="ml-auto flex items-center gap-2">
            {dirty.length > 0 && <span className="text-sm text-muted-foreground">{t('hr.sheet.unsaved', { count: dirty.length })}</span>}
            <Button onClick={submit} disabled={save.isPending || dirty.length === 0}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('hr.sheet.save')}
            </Button>
          </div>
        </div>
      )}
      {rowErrors.length > 0 && (
        <ul role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {rowErrors.map((m) => <li key={m}>{m}</li>)}
        </ul>
      )}
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('hr.col.employee')}</TableHead>
              <TableHead>{t('hr.col.status')}</TableHead>
              <TableHead>{t('hr.sheet.duty')}</TableHead>
              <TableHead>{t('hr.sheet.in')}</TableHead>
              <TableHead>{t('hr.sheet.out')}</TableHead>
              <TableHead>{t('hr.sheet.overtime')}</TableHead>
              <TableHead>{t('hr.sheet.note')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sheet.rows.map((row, index) => {
              const edit = edits[row.employee.id] as Edit
              const name = row.employee.name
              const leave = row.status === 'leave'
              const locked = !canMark || leave
              return (
                <TableRow
                  key={row.employee.id}
                  ref={(el) => { rowRefs.current[index] = el }}
                  tabIndex={canMark ? 0 : undefined}
                  aria-label={name}
                  data-testid={`sheet-row-${row.employee.code}`}
                  onKeyDown={(e) => onRowKey(e, row, index)}
                  className="focus-visible:bg-muted focus-visible:outline-none"
                >
                  <TableCell>
                    <div className="font-medium">{name}</div>
                    <div className="font-mono text-xs text-muted-foreground">{row.employee.code}{row.employee.designation ? ` · ${row.employee.designation}` : ''}</div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      {leave ? (
                        <Badge variant="info" title={t('hr.sheet.leaveLocked')}>{t('hr.attendance.status.leave')}</Badge>
                      ) : (
                        <Select value={edit.status ?? UNMARKED} disabled={locked} onValueChange={(v) => set(row.employee.id, { status: v === UNMARKED ? null : (v as AttendanceStatus) })}>
                          <SelectTrigger className="w-36" aria-label={t('hr.sheet.statusOf', { name })}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {edit.status === null && <SelectItem value={UNMARKED}>{t('hr.attendance.unmarked')}</SelectItem>}
                            {MARKABLE.map((s) => <SelectItem key={s} value={s}>{t(`hr.attendance.status.${s}`)}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      )}
                      {!row.marked && row.default_status && <span className="text-xs text-muted-foreground">{t('hr.sheet.defaulted')}</span>}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {row.duty.kind === 'shift' && row.duty.shift ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="rounded px-1.5 py-0.5 text-xs font-semibold" style={row.duty.shift.color ? { backgroundColor: `${row.duty.shift.color}22`, color: row.duty.shift.color } : undefined}>{row.duty.shift.code}</span>
                        {row.duty.shift.starts_at}–{row.duty.shift.ends_at}{row.duty.shift.crosses_midnight ? <span className="text-xs text-muted-foreground"> ({t('hr.shifts.nextDay')})</span> : null}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{dutyText(t, row.duty)}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Input type="time" className="w-28" disabled={locked} aria-label={t('hr.sheet.inOf', { name })} value={edit.in} onChange={(e) => set(row.employee.id, { in: e.target.value })} />
                    {row.late_minutes > 0 && <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-400">{t('hr.sheet.lateBy', { minutes: row.late_minutes })}</span>}
                  </TableCell>
                  <TableCell>
                    <Input type="time" className="w-28" disabled={locked} aria-label={t('hr.sheet.outOf', { name })} value={edit.out} onChange={(e) => set(row.employee.id, { out: e.target.value })} />
                    {row.early_minutes > 0 && <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-400">{t('hr.sheet.earlyBy', { minutes: row.early_minutes })}</span>}
                  </TableCell>
                  <TableCell>
                    <Input type="number" min={0} max={1440} className="w-24" disabled={locked} aria-label={t('hr.sheet.overtimeOf', { name })} value={edit.overtime} onChange={(e) => set(row.employee.id, { overtime: e.target.value })} />
                    {row.suggested_overtime_minutes > 0 && (
                      <button type="button" disabled={locked} className="mt-0.5 block text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => set(row.employee.id, { overtime: String(row.suggested_overtime_minutes) })}>
                        {t('hr.sheet.suggested', { minutes: row.suggested_overtime_minutes })}
                      </button>
                    )}
                  </TableCell>
                  <TableCell>
                    <Input className="min-w-32" maxLength={255} disabled={!canMark} aria-label={t('hr.sheet.noteOf', { name })} value={edit.note} onChange={(e) => set(row.employee.id, { note: e.target.value })} />
                    {row.corrected_at && <span className="mt-0.5 block text-xs text-muted-foreground">{t('hr.sheet.corrected')}</span>}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

/** The daily attendance sheet of a branch (attendance.view; marking needs attendance.manage). */
export function AttendancePage() {
  const t = useT()
  const can = useCan()
  const me = useAuth()
  const active = useSessionStore((s) => s.activeBranchId)
  const [branchId, setBranchId] = useState(active ?? me.branches[0]?.id ?? '')
  const [date, setDate] = useState(todayIso)
  const [importing, setImporting] = useState(false)
  const sheet = useAttendanceSheetQuery(branchId, date)
  const canMark = can('attendance.manage')

  return (
    <HrPage
      title={t('hr.sheet.title')}
      description={t('hr.sheet.description')}
      actions={canMark && branchId && <Button variant="outline" onClick={() => setImporting(true)}><UploadIcon data-icon="inline-start" /> {t('hr.import.button')}</Button>}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label>{t('hr.field.branch')}</Label>
          <BranchSelect value={branchId} onChange={setBranchId} label={t('hr.field.branch')} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sheet-date">{t('hr.sheet.date')}</Label>
          <Input id="sheet-date" type="date" className="w-40" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value && e.target.value <= todayIso() ? e.target.value : date)} />
        </div>
        {sheet.data?.day === 'weekly_off' && <Badge variant="secondary">{t('hr.sheet.weeklyOffDay')}</Badge>}
        {sheet.data?.day === 'holiday' && <Badge variant="secondary">{t('hr.sheet.holidayDay', { name: sheet.data.holiday ?? '' })}</Badge>}
      </div>
      {!canMark && <p className="text-sm text-muted-foreground">{t('hr.sheet.readOnly')}</p>}
      {!branchId ? (
        <EmptyState title={t('hr.chooseBranch')} />
      ) : sheet.isPending ? (
        <LoadingState rows={5} label={t('hr.sheet.loading')} />
      ) : sheet.error ? (
        <ErrorState error={sheet.error} onRetry={() => sheet.refetch()} />
      ) : (
        <SheetEditor key={`${sheet.data.branch_id}-${sheet.data.date}-${sheet.dataUpdatedAt}`} sheet={sheet.data} canMark={canMark} />
      )}
      {importing && branchId && <ImportPunchesDialog branchId={branchId} onClose={() => setImporting(false)} />}
    </HrPage>
  )
}
