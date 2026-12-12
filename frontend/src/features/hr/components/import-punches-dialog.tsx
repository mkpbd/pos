import { useState } from 'react'
import { Loader2Icon, UploadIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { hhmm } from '@/features/hr/helpers'
import { useImportPunchesMutation, type ImportPunchesResult } from '@/features/hr/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'

const skippedCount = (r: ImportPunchesResult) => r.skipped.future + r.skipped.not_employed + r.skipped.corrected + r.skipped.leave

/** HR3b: upload a fingerprint device's punch CSV — checked first (dry run, with a preview), then imported. */
export function ImportPunchesDialog({ branchId, onClose }: { branchId: string; onClose: () => void }) {
  const t = useT()
  const { date } = useI18n()
  const importPunches = useImportPunchesMutation()
  const [file, setFile] = useState<File | null>(null)
  const [checked, setChecked] = useState<ImportPunchesResult | null>(null)

  const run = (dryRun: boolean) => {
    if (!file) return
    importPunches.mutate({ branchId, file, dryRun }, {
      onSuccess: (result) => {
        if (dryRun) return setChecked(result)
        toast.success(t('hr.import.done', { created: result.created, updated: result.updated }))
        onClose()
      },
      onError: (err) => toast.error(errorMessage(err)),
    })
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !importPunches.isPending) onClose() }}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t('hr.import.title')}</DialogTitle>
          <DialogDescription>{t('hr.import.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="punches-file">{t('hr.import.file')}</Label>
            <Input id="punches-file" type="file" accept=".csv,.txt,text/csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setChecked(null) }} />
          </div>
          {checked && (
            <div className="flex flex-col gap-2 text-sm" role="status">
              <p>{t('hr.import.checked', { days: checked.days, employees: checked.employees, rows: checked.rows })}</p>
              <p>{t('hr.import.counts', { created: checked.created, updated: checked.updated, unchanged: checked.unchanged, skipped: skippedCount(checked) })}</p>
              {checked.unknown_ids.length > 0 && <p className="text-amber-700 dark:text-amber-400">{t('hr.import.unknown', { ids: checked.unknown_ids.join(', ') })}</p>}
              {checked.bad_rows.length > 0 && <p className="text-amber-700 dark:text-amber-400">{t('hr.import.badRows', { lines: checked.bad_rows.map((b) => `${b.line} (${b.reason})`).join(', ') })}</p>}
              {checked.preview.length > 0 && (
                <div className="max-h-72 overflow-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('hr.col.employee')}</TableHead>
                        <TableHead>{t('hr.sheet.date')}</TableHead>
                        <TableHead>{t('hr.sheet.in')}</TableHead>
                        <TableHead>{t('hr.sheet.out')}</TableHead>
                        <TableHead>{t('hr.col.status')}</TableHead>
                        <TableHead>{t('hr.import.action')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {checked.preview.map((p) => (
                        <TableRow key={`${p.employee.id}-${p.date}`}>
                          <TableCell>{p.employee.name} <span className="font-mono text-xs text-muted-foreground">{p.employee.code}</span></TableCell>
                          <TableCell className="whitespace-nowrap">{date(p.date, { day: 'numeric', month: 'short' })}</TableCell>
                          <TableCell className="font-mono">{hhmm(p.clock_in_at)}{p.late_minutes > 0 ? <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">{t('hr.sheet.lateBy', { minutes: p.late_minutes })}</span> : null}</TableCell>
                          <TableCell className="font-mono">{hhmm(p.clock_out_at)}{p.early_minutes > 0 ? <span className="ml-1 text-xs text-amber-700 dark:text-amber-400">{t('hr.sheet.earlyBy', { minutes: p.early_minutes })}</span> : null}</TableCell>
                          <TableCell>{p.status ? t(`hr.attendance.status.${p.status as 'present'}`) : ''}</TableCell>
                          <TableCell>{t(`hr.import.action.${p.action}`)}{p.reason ? ` · ${t(`hr.import.reason.${p.reason}`)}` : ''}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              {checked.days > checked.preview.length && <p className="text-xs text-muted-foreground">{t('hr.import.more', { count: checked.days - checked.preview.length })}</p>}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={importPunches.isPending}>{t('common.cancel')}</Button>
          <Button variant={checked ? 'outline' : 'default'} onClick={() => run(true)} disabled={!file || importPunches.isPending}>
            {importPunches.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />} {t('hr.import.check')}
          </Button>
          <Button onClick={() => run(false)} disabled={!file || !checked || checked.created + checked.updated === 0 || importPunches.isPending}>
            <UploadIcon data-icon="inline-start" /> {t('hr.import.run')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
