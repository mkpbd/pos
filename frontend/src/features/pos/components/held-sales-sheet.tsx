import { useState } from 'react'
import { PlayIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { fetchHeldSale, useDiscardHeldMutation, useHeldSalesQuery, type HeldSale } from '@/features/pos/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'

/** Carts parked at this store; resuming one replaces the (empty) current cart. */
export function HeldSalesSheet({
  open,
  onOpenChange,
  storeId,
  onResume,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  storeId: string | null
  onResume: (held: HeldSale) => Promise<void>
}) {
  const { t, time } = useI18n()
  const { data, error, isPending, refetch } = useHeldSalesQuery(storeId, open)
  const discard = useDiscardHeldMutation()
  const [resuming, setResuming] = useState<string | null>(null)

  const resume = async (id: string) => {
    setResuming(id)
    try {
      await onResume(await fetchHeldSale(id))
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error ? errorMessage(e) : t('pos.held.resumeFailed'))
    } finally {
      setResuming(null)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t('pos.heldSales')}</SheetTitle>
          <SheetDescription>{t('pos.held.description')}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-2 px-4 pb-4">
          {isPending ? (
            <LoadingState rows={3} label={t('pos.held.loading')} />
          ) : error ? (
            <ErrorState error={error} onRetry={() => refetch()} />
          ) : data.length === 0 ? (
            <EmptyState title={t('pos.held.none')} description={t('pos.held.noneHint')} />
          ) : (
            data.map((h) => (
              <div key={h.id} className="flex items-center gap-3 rounded-md border p-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{h.label ?? h.customer?.name ?? t('pos.customer.walkIn')}</div>
                  <div className="text-xs text-muted-foreground">
                    {t('pos.held.lines', { count: h.lines_count })} · {time(h.created_at)}{h.created_by && ` · ${h.created_by}`}
                  </div>
                </div>
                <Button size="sm" onClick={() => resume(h.id)} disabled={resuming !== null}>
                  <PlayIcon data-icon="inline-start" /> {t('pos.held.resume')}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('pos.held.discard', { name: h.label ?? h.customer?.name ?? '' }).trim()}
                  onClick={() => discard.mutate(h.id, { onSuccess: () => toast.success(t('pos.held.discarded')), onError: (e) => toast.error(errorMessage(e)) })}
                >
                  <Trash2Icon />
                </Button>
              </div>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
