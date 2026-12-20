import { useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, TruckIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCouriersQuery } from '@/features/shipping/api'
import { bookableCouriers } from '@/features/shipping/shipping'
import { COURIER_BOOKING_BATCH, useBulkCourierBookingMutation, type CourierBookingResult } from '@/features/web-orders/api'
import { courierBookingErrorLabel } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

export function CourierPickupResultDialog({ courier, results, onClose }: { courier: string; results: CourierBookingResult[]; onClose: () => void }) {
  const t = useT()
  const done = results.filter((r) => r.ok).length
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('webOrders.pickup.resultTitle', { courier })}</DialogTitle>
          <DialogDescription>
            {done === results.length ? t('webOrders.pickup.booked', { count: done }) : t('webOrders.pickup.bookedSome', { count: done, refused: results.length - done })}
          </DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto text-sm" aria-label={t('webOrders.bulk.results')}>
          {results.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
              {r.number ? <Link to={`/web-orders/${r.id}`} className="font-mono underline-offset-4 hover:underline">{r.number}</Link> : <span className="text-muted-foreground">{t('webOrders.bulk.unknownOrder')}</span>}
              {r.ok ? (
                <span className="flex items-center gap-2">
                  <Badge variant="info">{t('webOrders.status.shipped')}</Badge>
                  {r.tracking_number && <span className="font-mono text-xs">{r.tracking_number}</span>}
                </span>
              ) : (
                <span className="text-destructive">{t('webOrders.bulk.notChanged', { reason: courierBookingErrorLabel(r.error_code, r.message) })}</span>
              )}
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

type Props = {
  /** The selected orders a pickup request can take (pickupRequestIds in orders.ts). */
  ids: string[]
  onDone: (courier: string, results: CourierBookingResult[]) => void
}

/**
 * SHIP1: "Send to courier" for the selected processing orders: books each one with an API-linked
 * courier (Steadfast, Pathao) and ships it. Shown only when such a courier exists. Selections above the
 * server's limit go in batches of 20, one after another, so every order reports back.
 */
export function CourierPickupButton({ ids, onDone }: Props) {
  const t = useT()
  const couriers = useCouriersQuery()
  const options = bookableCouriers(couriers.data)
  const book = useBulkCourierBookingMutation()
  const [open, setOpen] = useState(false)
  const [courierId, setCourierId] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const chosen = options.find((c) => c.id === courierId) ?? (options.length === 1 ? options[0] : undefined)
  const busy = progress !== null

  if (ids.length === 0 || options.length === 0) return null

  const send = async () => {
    if (!chosen || busy) return
    const orderIds = [...ids]
    const results: CourierBookingResult[] = []
    setProgress({ done: 0, total: orderIds.length })
    try {
      for (const batch of chunks(orderIds, COURIER_BOOKING_BATCH)) {
        results.push(...(await book.mutateAsync({ orderIds: batch, courierId: chosen.id, idempotencyKey: crypto.randomUUID() })))
        setProgress({ done: results.length, total: orderIds.length })
      }
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setProgress(null)
    }
    if (results.length > 0) {
      setOpen(false)
      onDone(chosen.name, results)
    }
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <TruckIcon data-icon="inline-start" /> {t('webOrders.pickup.button', { count: ids.length })}
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => { if (!o && !busy) setOpen(false) }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('webOrders.pickup.title', { count: ids.length })}</DialogTitle>
              <DialogDescription>{t('webOrders.pickup.description')}</DialogDescription>
            </DialogHeader>
            {options.length > 1 ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pickup-courier">{t('webOrders.detail.courier')}</Label>
                <Select value={courierId} onValueChange={setCourierId} disabled={busy}>
                  <SelectTrigger id="pickup-courier" className="w-full"><SelectValue placeholder={t('webOrders.ship.chooseCourier')} /></SelectTrigger>
                  <SelectContent>
                    {options.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <p className="text-sm">{t('webOrders.pickup.courier', { courier: options[0]!.name })}</p>
            )}
            {progress && <p role="status" className="text-sm text-muted-foreground">{t('webOrders.pickup.progress', { done: progress.done, total: progress.total })}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>{t('common.back')}</Button>
              <Button onClick={() => void send()} disabled={busy || !chosen}>
                {busy && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {t('webOrders.pickup.submit')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
