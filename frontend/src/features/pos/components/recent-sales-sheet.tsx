import { useState } from 'react'
import { ReceiptIcon } from 'lucide-react'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useSaleQuery, useSalesQuery } from '@/features/sales/api'
import { TillReceiptDialog } from '@/features/pos/components/till-receipt-dialog'
import { useI18n } from '@/i18n/use-i18n'

/** Last sales at the till, for reprinting a receipt. */
export function RecentSalesSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t, money, time } = useI18n()
  const { data, error, isPending, refetch } = useSalesQuery({ page: 1, per_page: 15 }, open)
  const [selected, setSelected] = useState<string | null>(null)
  const sale = useSaleQuery(selected ?? undefined)

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{t('pos.recentSales.title')}</SheetTitle>
            <SheetDescription>{t('pos.recentSales.description')}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-2 px-4 pb-4">
            {isPending ? (
              <LoadingState rows={4} label={t('pos.recentSales.loading')} />
            ) : error ? (
              <ErrorState error={error} onRetry={() => refetch()} />
            ) : data.items.length === 0 ? (
              <EmptyState title={t('pos.recentSales.none')} />
            ) : (
              data.items.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelected(s.id)}
                  className="flex items-center gap-3 rounded-md border p-3 text-left text-sm hover:bg-accent"
                >
                  <ReceiptIcon className="size-4 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="font-mono">{s.number}</div>
                    <div className="text-xs text-muted-foreground">{time(s.sold_at)} · {s.customer?.name ?? t('pos.recentSales.walkIn')}</div>
                  </div>
                  {s.status === 'cancelled' && <Badge variant="destructive">{t('pos.recentSales.cancelled')}</Badge>}
                  <span className="font-mono">{money(s.total, s.currency)}</span>
                </button>
              ))
            )}
          </div>
        </SheetContent>
      </Sheet>
      <TillReceiptDialog
        sale={sale.data ?? null}
        open={selected !== null}
        onOpenChange={(o) => { if (!o) setSelected(null) }}
        title={sale.data ? t('pos.recentSales.receipt', { number: sale.data.number }) : sale.isError ? t('pos.recentSales.loadFailed') : t('pos.recentSales.loadingReceipt')}
      />
    </>
  )
}
