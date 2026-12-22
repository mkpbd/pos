import { useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, PhoneCallIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import type { BulkResult } from '@/features/web-orders/api'
import { bulkConfirmErrorLabel, bulkConfirmSummary, useBulkConfirmMutation } from '@/features/web-orders/risk'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

export function BulkConfirmResultDialog({ results, onClose }: { results: BulkResult[]; onClose: () => void }) {
  const t = useT()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('webOrders.bulk.confirmTitle')}</DialogTitle>
          <DialogDescription>{bulkConfirmSummary(results)}</DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto text-sm" aria-label={t('webOrders.bulk.results')}>
          {results.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
              {r.number ? <Link to={`/web-orders/${r.id}`} className="font-mono underline-offset-4 hover:underline">{r.number}</Link> : <span className="text-muted-foreground">{t('webOrders.bulk.unknownOrder')}</span>}
              {r.ok ? <Badge variant="info">{t('webOrders.status.confirmed')}</Badge> : <span className="text-destructive">{t('webOrders.bulk.notChanged', { reason: bulkConfirmErrorLabel(r.error_code, r.message) })}</span>}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button onClick={onClose}>{t('common.done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * BD1b: "Confirm" for the selected orders that wait for a call (`ids` = those only). Each order reports
 * back through `onDone` (the page shows them with BulkConfirmResultDialog).
 */
export function BulkConfirmButton({ ids, onDone }: { ids: string[]; onDone: (results: BulkResult[]) => void }) {
  const t = useT()
  const bulk = useBulkConfirmMutation()
  const idempotency = useIdempotencyKey()
  // UX-WO-04: the batch gets the reminder a single Confirm gives, once, before it is sent.
  const [asking, setAsking] = useState(false)

  const confirm = () => {
    if (bulk.isPending || ids.length === 0) return
    const orderIds = [...ids]
    bulk.mutate(
      { orderIds, idempotencyKey: idempotency.keyFor({ confirm: orderIds }) },
      {
        onSuccess: (res) => {
          idempotency.settle()
          onDone(res)
        },
        onError: (e) => {
          idempotency.settle(e)
          toast.error(errorMessage(e))
          if (isRetryable(e)) toast.message(t('webOrders.retrySafely'))
        },
      },
    )
  }

  if (ids.length === 0) return null
  return (
    <>
      <Button size="sm" onClick={() => setAsking(true)} disabled={bulk.isPending}>
        {bulk.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <PhoneCallIcon data-icon="inline-start" />} {t('webOrders.bulk.confirmButton', { count: ids.length })}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('webOrders.bulk.askTitle', { count: ids.length })}
        description={t('webOrders.bulk.askText')}
        confirmLabel={t('webOrders.bulk.askConfirm', { count: ids.length })}
        destructive={false}
        pending={bulk.isPending}
        onConfirm={() => { setAsking(false); confirm() }}
      />
    </>
  )
}
