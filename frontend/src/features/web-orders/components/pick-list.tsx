import { useState } from 'react'
import { ListChecksIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { exportErrorMessage } from '@/features/exports/errors'
import { ApiError } from '@/lib/api/client'
import { PICK_LIST_MAX, pickListProblems, usePickListMutation } from '@/features/web-orders/pick-list-api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

/** "Pick list" for the selected orders: a checkbox to mark confirmed ones as processing, then the PDF. */
export function PickListButton({ orderIds, canManage }: { orderIds: string[]; canManage: boolean }) {
  const t = useT()
  const pick = usePickListMutation()
  const [open, setOpen] = useState(false)
  const [markProcessing, setMarkProcessing] = useState(false)
  const tooMany = orderIds.length > PICK_LIST_MAX
  const problems = pick.error ? pickListProblems(pick.error) : []

  const submit = () => {
    if (pick.isPending || tooMany) return
    pick.mutate({ orderIds: [...orderIds], markProcessing: canManage && markProcessing }, {
      onSuccess: () => {
        toast.success(markProcessing && canManage ? t('webOrders.pick.readyProcessing') : t('webOrders.pick.ready'))
        setOpen(false)
      },
    })
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { pick.reset(); setOpen(true) }}><ListChecksIcon data-icon="inline-start" /> {t('webOrders.pick.title')}</Button>
      <Dialog open={open} onOpenChange={(o) => !pick.isPending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('webOrders.pick.title')}</DialogTitle>
            <DialogDescription>
              {t('webOrders.pick.description', { count: orderIds.length })}
            </DialogDescription>
          </DialogHeader>
          {canManage && (
            <div className="flex items-center gap-2">
              <Checkbox id="pick-mark-processing" checked={markProcessing} onCheckedChange={(on) => setMarkProcessing(on === true)} />
              <Label htmlFor="pick-mark-processing" className="font-normal">{t('webOrders.pick.markProcessing')}</Label>
            </div>
          )}
          {tooMany && <p role="alert" className="text-sm text-destructive">{t('webOrders.pick.tooMany', { max: PICK_LIST_MAX })}</p>}
          {pick.error && (
            <div role="alert" className="flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
              <p className="font-medium text-destructive">{pick.error instanceof ApiError ? errorMessage(pick.error) : exportErrorMessage(pick.error, 'pdf')}</p>
              {problems.length > 0 && (
                <ul aria-label={t('webOrders.pick.problems')} className="list-disc pl-5">
                  {problems.map((p) => <li key={p}>{p}</li>)}
                </ul>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pick.isPending}>{t('common.cancel')}</Button>
            <Button onClick={submit} disabled={pick.isPending || tooMany}>
              {pick.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />} {t('webOrders.pick.open')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
