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

/** "Pick list" for the selected orders: a checkbox to mark confirmed ones as processing, then the PDF. */
export function PickListButton({ orderIds, canManage }: { orderIds: string[]; canManage: boolean }) {
  const pick = usePickListMutation()
  const [open, setOpen] = useState(false)
  const [markProcessing, setMarkProcessing] = useState(false)
  const tooMany = orderIds.length > PICK_LIST_MAX
  const problems = pick.error ? pickListProblems(pick.error) : []

  const submit = () => {
    if (pick.isPending || tooMany) return
    pick.mutate({ orderIds: [...orderIds], markProcessing: canManage && markProcessing }, {
      onSuccess: () => {
        toast.success(markProcessing && canManage ? 'Pick list ready. Confirmed orders are now processing.' : 'Pick list ready.')
        setOpen(false)
      },
    })
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { pick.reset(); setOpen(true) }}><ListChecksIcon data-icon="inline-start" /> Pick list</Button>
      <Dialog open={open} onOpenChange={(o) => !pick.isPending && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pick list</DialogTitle>
            <DialogDescription>
              One list for {orderIds.length} order{orderIds.length === 1 ? '' : 's'}, in shelf order, with what each order needs. Orders must be confirmed or processing and ship from the same store.
            </DialogDescription>
          </DialogHeader>
          {canManage && (
            <div className="flex items-center gap-2">
              <Checkbox id="pick-mark-processing" checked={markProcessing} onCheckedChange={(on) => setMarkProcessing(on === true)} />
              <Label htmlFor="pick-mark-processing" className="font-normal">Mark confirmed orders as processing</Label>
            </div>
          )}
          {tooMany && <p role="alert" className="text-sm text-destructive">At most {PICK_LIST_MAX} orders per pick list.</p>}
          {pick.error && (
            <div role="alert" className="flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
              <p className="font-medium text-destructive">{pick.error instanceof ApiError ? pick.error.message : exportErrorMessage(pick.error, 'pdf')}</p>
              {problems.length > 0 && (
                <ul aria-label="Orders that can't be picked" className="list-disc pl-5">
                  {problems.map((p) => <li key={p}>{p}</li>)}
                </ul>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={pick.isPending}>Cancel</Button>
            <Button onClick={submit} disabled={pick.isPending || tooMany}>
              {pick.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />} Open pick list
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
