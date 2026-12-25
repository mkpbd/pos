import { useState } from 'react'
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { useDeleteShiftMutation, useSaveShiftMutation, useShiftsQuery, type Shift, type ShiftInput } from '@/features/hr/roster-api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

const EMPTY: ShiftInput = { name: '', code: '', starts_at: '09:00', ends_at: '17:00', break_minutes: 60, color: null, branch_id: null, is_active: true }

/** Hours as "7.5" from minutes. */
const hours = (minutes: number) => String(Math.round((minutes / 60) * 100) / 100)

function ShiftDialog({ open, shift, onClose }: { open: boolean; shift: Shift | null; onClose: () => void }) {
  const t = useT()
  const save = useSaveShiftMutation()
  const [draft, setDraft] = useState<ShiftInput>(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [shown, setShown] = useState<Shift | null | undefined>(undefined)
  // Reset the draft each time the dialog opens ("storing information from previous renders").
  const key = open ? (shift ?? null) : undefined
  if (key !== shown) {
    setShown(key)
    if (open) {
      setDraft(shift ? { name: shift.name, code: shift.code, starts_at: shift.starts_at, ends_at: shift.ends_at, break_minutes: shift.break_minutes, color: shift.color, branch_id: shift.branch_id, is_active: shift.is_active } : EMPTY)
      setErrors({})
    }
  }
  const nightShift = draft.ends_at !== '' && draft.ends_at <= draft.starts_at

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const missing: Record<string, string> = {}
    if (!draft.name.trim()) missing.name = t('hr.form.error.required')
    if (!draft.code.trim()) missing.code = t('hr.form.error.required')
    if (Object.keys(missing).length) return setErrors(missing)
    save.mutate({ id: shift?.id, input: { ...draft, name: draft.name.trim(), code: draft.code.trim() } }, {
      onSuccess: (s) => { toast.success(t('hr.shifts.saved', { name: s.name })); onClose() },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <Dialog window="window.hr.shift" open={open} onOpenChange={(o) => { if (!o && !save.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{shift ? t('hr.shifts.editTitle') : t('hr.shifts.add')}</DialogTitle></DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="shift-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormField name="name" label={t('hr.shifts.name')} error={errors.name}>
            <Input maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </FormField>
          <FormField name="code" label={t('hr.shifts.code')} error={errors.code} hint={t('hr.shifts.codeHint')}>
            <Input maxLength={10} value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })} />
          </FormField>
          <FormField name="starts_at" label={t('hr.shifts.start')} error={errors.starts_at}>
            <Input type="time" value={draft.starts_at} onChange={(e) => setDraft({ ...draft, starts_at: e.target.value })} />
          </FormField>
          <FormField name="ends_at" label={t('hr.shifts.end')} error={errors.ends_at} hint={nightShift ? t('hr.shifts.nightHint') : undefined}>
            <Input type="time" value={draft.ends_at} onChange={(e) => setDraft({ ...draft, ends_at: e.target.value })} />
          </FormField>
          <FormField name="break_minutes" label={t('hr.shifts.break')} error={errors.break_minutes}>
            <Input type="number" min={0} max={719} value={draft.break_minutes} onChange={(e) => setDraft({ ...draft, break_minutes: Math.max(0, Number(e.target.value) || 0) })} />
          </FormField>
          <FormField name="color" label={t('hr.shifts.color')} error={errors.color}>
            <Input type="color" className="h-9 w-20 p-1" value={draft.color ?? '#64748b'} onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
          </FormField>
          <PageItem id="branch_id" stays={!!errors.branch_id}>
            {(words) => (
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label>{words(t('hr.shifts.branch'))}</Label>
                <BranchSelect all value={draft.branch_id ?? ''} onChange={(id) => setDraft({ ...draft, branch_id: id || null })} label={words(t('hr.shifts.branch'))} className="w-full" />
                {errors.branch_id && <p className="text-sm text-destructive">{errors.branch_id}</p>}
              </div>
            )}
          </PageItem>
          <PageItem id="is_active">
            {(words) => (
              <Label className="flex items-center gap-2 font-normal sm:col-span-2">
                <Switch checked={draft.is_active} onCheckedChange={(v) => setDraft({ ...draft, is_active: v })} />
                {words(t('hr.shifts.active'))}
              </Label>
            )}
          </PageItem>
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onClose} disabled={save.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">{(words) => <Button type="submit" form="shift-form" disabled={save.isPending}>{words(t('common.save'))}</Button>}</PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** HR3a: the shifts put on the duty roster (hr.view or attendance.view to see; hr.manage to change). */
export function ShiftsPage() {
  const t = useT()
  const can = useCan()
  const me = useAuth()
  const canManage = can('hr.manage')
  const shifts = useShiftsQuery('')
  const remove = useDeleteShiftMutation()
  const [editing, setEditing] = useState<Shift | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<Shift | null>(null)
  const branchName = (id: string | null) => (id === null ? t('hr.shifts.everyBranch') : (me.branches.find((b) => b.id === id)?.name ?? '—'))

  return (
    <HrPage
      title={t('hr.shifts.title')}
      description={t('hr.shifts.description')}
      actions={canManage && <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('hr.shifts.add'))}</Button>}</PageItem>}
    >
      <PagePart id="table">
        {shifts.isPending ? (
          <LoadingState rows={4} />
        ) : shifts.error ? (
          <ErrorState error={shifts.error} onRetry={() => shifts.refetch()} />
        ) : shifts.data.length === 0 ? (
          <EmptyState title={t('hr.shifts.empty')} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead column="code">{t('hr.shifts.code')}</TableHead>
                  <TableHead column="name">{t('hr.shifts.name')}</TableHead>
                  <TableHead column="time">{t('hr.shifts.time')}</TableHead>
                  <TableHead column="hours" className="text-right">{t('hr.shifts.hours')}</TableHead>
                  <TableHead column="branch">{t('hr.shifts.branch')}</TableHead>
                  <TableHead column="status">{t('hr.shifts.status')}</TableHead>
                  {canManage && <TableHead column="actions"><span className="sr-only">{t('hr.actions')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shifts.data.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell column="code">
                      <span className="inline-flex items-center gap-2 font-semibold">
                        {s.color && <span aria-hidden className="size-3 rounded-full" style={{ backgroundColor: s.color }} />}{s.code}
                      </span>
                    </TableCell>
                    <TableCell column="name" className="font-medium">{s.name}</TableCell>
                    <TableCell column="time" className="whitespace-nowrap">{s.starts_at}–{s.ends_at}{s.crosses_midnight && <span className="text-xs text-muted-foreground"> ({t('hr.shifts.nextDay')})</span>}</TableCell>
                    <TableCell column="hours" className="text-right">{t('hr.shifts.workTime', { hours: hours(s.work_minutes), break: s.break_minutes })}</TableCell>
                    <TableCell column="branch" className="text-sm">{branchName(s.branch_id)}</TableCell>
                    <TableCell column="status">{s.is_active ? <Badge variant="success">{t('hr.shifts.activeBadge')}</Badge> : <Badge variant="outline">{t('hr.shifts.inactive')}</Badge>}</TableCell>
                    {canManage && (
                      <TableCell column="actions" className="text-right">
                        <Button variant="ghost" size="icon-sm" aria-label={t('hr.shifts.edit', { name: s.name })} onClick={() => setEditing(s)}><PencilIcon /></Button>
                        <Button variant="ghost" size="icon-sm" aria-label={t('hr.shifts.delete', { name: s.name })} onClick={() => setDeleting(s)}><Trash2Icon /></Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>
      {canManage && (
        <>
          <ShiftDialog open={editing !== undefined} shift={editing ?? null} onClose={() => setEditing(undefined)} />
          <ConfirmDialog
            open={deleting !== null}
            onOpenChange={(o) => !o && setDeleting(null)}
            title={t('hr.shifts.deleteTitle', { name: deleting?.name ?? '' })}
            description={t('hr.shifts.deleteText')}
            confirmLabel={t('hr.shifts.deleteConfirm')}
            pending={remove.isPending}
            onConfirm={() => deleting && remove.mutate(deleting.id, {
              onSuccess: () => toast.success(t('hr.shifts.deleted', { name: deleting.name })),
              onError: (err) => toast.error(errorMessage(err)),
              onSettled: () => setDeleting(null),
            })}
          />
        </>
      )}
    </HrPage>
  )
}
