import { useState } from 'react'
import { ListPlusIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { parseHolidayLines } from '@/features/hr/helpers'
import { useBulkHolidaysMutation, useDeleteHolidayMutation, useHolidaysQuery, useSaveHolidayMutation, type Holiday, type HolidayInput } from '@/features/hr/api'
import { errorMessage } from '@/i18n/api-errors'
import { fieldErrorMap } from '@/lib/forms'
import { useI18n, useT } from '@/i18n/use-i18n'


function HolidayDialog({ open, holiday, year, onClose }: { open: boolean; holiday: Holiday | null; year: number; onClose: () => void }) {
  const t = useT()
  const save = useSaveHolidayMutation()
  const [draft, setDraft] = useState<HolidayInput>({ date: `${year}-01-01`, name: '', branch_id: null })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [shown, setShown] = useState<Holiday | null | undefined>(undefined)
  // Reset the draft each time the dialog opens ("storing information from previous renders").
  const key = open ? (holiday ?? null) : undefined
  if (key !== shown) {
    setShown(key)
    if (open) {
      setDraft(holiday ? { date: holiday.date, name: holiday.name, branch_id: holiday.branch_id } : { date: `${year}-01-01`, name: '', branch_id: null })
      setErrors({})
    }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.name.trim()) return setErrors({ name: t('hr.form.error.required') })
    save.mutate({ id: holiday?.id, input: { ...draft, name: draft.name.trim() } }, {
      onSuccess: (h) => { toast.success(t('hr.holidays.saved', { name: h.name })); onClose() },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <Dialog window="window.hr.holiday" open={open} onOpenChange={(o) => { if (!o && !save.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{holiday ? t('hr.holidays.editTitle') : t('hr.holidays.add')}</DialogTitle>
          {holiday && <DialogDescription>{t('hr.holidays.editHint')}</DialogDescription>}
        </DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="holiday-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormField name="date" label={t('hr.holidays.date')} error={errors.date}>
            <Input type="date" disabled={!!holiday} value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value || draft.date })} />
          </FormField>
          <FormField name="name" label={t('hr.holidays.name')} error={errors.name}>
            <Input maxLength={150} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </FormField>
          {!holiday && (
            <FormField name="branch_id" label={t('hr.holidays.appliesTo')} error={errors.branch_id}>
              {(label) => <BranchSelect all className="w-full" value={draft.branch_id ?? ''} onChange={(v) => setDraft({ ...draft, branch_id: v || null })} label={label} />}
            </FormField>
          )}
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onClose} disabled={save.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">{(words) => <Button type="submit" form="holiday-form" disabled={save.isPending}>{words(t('common.save'))}</Button>}</PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function BulkDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const bulk = useBulkHolidaysMutation()
  const [text, setText] = useState('')
  const [branchId, setBranchId] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const { holidays, bad } = parseHolidayLines(text)
    if (bad.length > 0) return setError(t('hr.holidays.bulkBadLine', { line: bad.join(', ') }))
    if (holidays.length === 0) return setError(t('hr.holidays.bulkEmpty'))
    if (holidays.length > 100) return setError(t('hr.holidays.bulkTooMany'))
    setError(null)
    bulk.mutate(holidays.map((h) => ({ ...h, branch_id: branchId || null })), {
      onSuccess: (r) => { toast.success(t('hr.holidays.bulkDone', { created: r.created.length, skipped: r.skipped })); setText(''); onClose() },
      onError: (err) => setError(Object.values(fieldErrorMap(err))[0] ?? errorMessage(err)),
    })
  }

  return (
    <Dialog window="window.hr.holidays-bulk" open={open} onOpenChange={(o) => { if (!o && !bulk.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('hr.holidays.bulk')}</DialogTitle>
          <DialogDescription>{t('hr.holidays.bulkHint')}</DialogDescription>
        </DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="holiday-bulk-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormField name="holidays" label={t('hr.holidays.bulkLabel')}>
            <Textarea rows={8} className="font-mono" placeholder={'2027-02-21 Shaheed Dibosh\n2027-03-26 Independence Day'} value={text} onChange={(e) => setText(e.target.value)} />
          </FormField>
          <FormField name="branch_id" label={t('hr.holidays.appliesTo')}>
            {(label) => <BranchSelect all className="w-full" value={branchId} onChange={setBranchId} label={label} />}
          </FormField>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onClose} disabled={bulk.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">{(words) => <Button type="submit" form="holiday-bulk-form" disabled={bulk.isPending || !text.trim()}>{words(t('common.add'))}</Button>}</PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function HolidaysPage() {
  const t = useT()
  const { date } = useI18n()
  const can = useCan()
  const me = useAuth()
  const canManage = can('hr.manage')
  const [thisYear] = useState(() => new Date().getFullYear())
  const [year, setYear] = useState(thisYear)
  const holidays = useHolidaysQuery(year)
  const remove = useDeleteHolidayMutation()
  const [editing, setEditing] = useState<Holiday | null | undefined>(undefined)
  const [bulk, setBulk] = useState(false)
  const [deleting, setDeleting] = useState<Holiday | null>(null)
  const branchName = (id: string | null) => (id === null ? t('hr.allBranches') : (me.branches.find((b) => b.id === id)?.name ?? '—'))

  return (
    <HrPage
      title={t('hr.holidays.title')}
      description={t('hr.holidays.description')}
      actions={canManage && (
        <>
          <PageItem id="bulk">{(words) => <Button variant="outline" onClick={() => setBulk(true)}><ListPlusIcon data-icon="inline-start" /> {words(t('hr.holidays.bulk'))}</Button>}</PageItem>
          <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('hr.holidays.add'))}</Button>}</PageItem>
        </>
      )}
    >
      <PagePart id="filters">
        <PageItem id="year">
          <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
            <SelectTrigger className="w-32" aria-label={t('hr.holidays.year')}><SelectValue /></SelectTrigger>
            <SelectContent>{[thisYear - 1, thisYear, thisYear + 1].map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
          </Select>
        </PageItem>
      </PagePart>
      <PagePart id="table">
        {holidays.isPending ? (
          <LoadingState rows={4} />
        ) : holidays.error ? (
          <ErrorState error={holidays.error} onRetry={() => holidays.refetch()} />
        ) : holidays.data.length === 0 ? (
          <EmptyState title={t('hr.holidays.empty', { year })} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead column="date">{t('hr.holidays.date')}</TableHead>
                  <TableHead column="name">{t('hr.holidays.name')}</TableHead>
                  <TableHead column="applies_to">{t('hr.holidays.appliesTo')}</TableHead>
                  {canManage && <TableHead column="actions"><span className="sr-only">{t('hr.actions')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {holidays.data.map((h) => (
                  <TableRow key={h.id}>
                    <TableCell column="date" className="whitespace-nowrap">{date(h.date, { weekday: 'short', day: 'numeric', month: 'short' })}</TableCell>
                    <TableCell column="name" className="font-medium">{h.name}</TableCell>
                    <TableCell column="applies_to" className="text-sm">{branchName(h.branch_id)}</TableCell>
                    {canManage && (
                      <TableCell column="actions" className="text-right">
                        <Button variant="ghost" size="icon-sm" aria-label={t('hr.holidays.rename', { name: h.name })} onClick={() => setEditing(h)}><PencilIcon /></Button>
                        <Button variant="ghost" size="icon-sm" aria-label={t('hr.holidays.delete', { name: h.name })} onClick={() => setDeleting(h)}><Trash2Icon /></Button>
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
          <HolidayDialog open={editing !== undefined} holiday={editing ?? null} year={year} onClose={() => setEditing(undefined)} />
          <BulkDialog open={bulk} onClose={() => setBulk(false)} />
          <ConfirmDialog
            open={deleting !== null}
            onOpenChange={(o) => !o && setDeleting(null)}
            title={t('hr.holidays.deleteTitle', { name: deleting?.name ?? '' })}
            description={t('hr.holidays.deleteDescription')}
            confirmLabel={t('hr.holidays.deleteConfirm')}
            pending={remove.isPending}
            onConfirm={() => deleting && remove.mutate(deleting.id, {
              onSuccess: () => toast.success(t('hr.holidays.deleted', { name: deleting.name })),
              onError: (err) => toast.error(errorMessage(err)),
              onSettled: () => setDeleting(null),
            })}
          />
        </>
      )}
    </HrPage>
  )
}
