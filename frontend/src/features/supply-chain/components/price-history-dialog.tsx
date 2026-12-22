import { useState } from 'react'
import { ArrowDownRightIcon, ArrowUpRightIcon, ChartLineIcon } from 'lucide-react'
import { TrendChart } from '@/components/common/charts/trend-chart'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { PRICE_HISTORY_PERMISSION, priceChange, supplierTrend, usePriceHistoryQuery } from '@/features/supply-chain/price-history'
import { useI18n, useT, translate } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { cn } from '@/lib/utils'

/** SC8: a price's change vs. 90 days ago — up (dearer) red, down (cheaper) green. */
export function PriceChange({ percent }: { percent: string | null | undefined }) {
  const t = useT()
  const change = priceChange(percent)
  if (!change) return <span className="text-muted-foreground">—</span>
  const Icon = change.direction === 'up' ? ArrowUpRightIcon : change.direction === 'down' ? ArrowDownRightIcon : null
  return (
    <span
      className={cn('inline-flex items-center gap-0.5 font-mono', change.direction === 'up' ? 'text-destructive-soft-foreground' : change.direction === 'down' ? 'text-success-soft-foreground' : 'text-muted-foreground')}
      title={t('supplyChain.price.changeTitle')}
    >
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {change.text}
    </span>
  )
}

const supplierName = (s: { name: string | null } | undefined) => s?.name ?? translate('supplyChain.unknownSupplier')

function PriceHistoryBody({ variantId, supplierId, currency }: { variantId: string; supplierId?: string; currency?: string }) {
  const i18n = useI18n()
  const { t } = i18n
  const { data, error, isPending, refetch } = usePriceHistoryQuery(variantId)
  const [chosen, setChosen] = useState<string | null>(null)

  if (isPending) return <LoadingState rows={4} label={t('supplyChain.price.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />
  if (data.suppliers.length === 0) return <EmptyState title={t('supplyChain.price.emptyTitle')} description={t('supplyChain.price.emptyDescription')} />

  const shownId = chosen ?? (data.suppliers.some((s) => s.supplier.id === supplierId) ? supplierId! : data.suppliers[0]!.supplier.id)
  const shown = data.suppliers.find((s) => s.supplier.id === shownId)
  const money = (v: string) => i18n.money(v, currency, 4)

  return (
    <div className="flex flex-col gap-4">
      {data.cheapest_supplier && (
        <p role="note" className="rounded-md border bg-muted/40 p-2 text-sm">
          {rich(t('supplyChain.price.cheapest'), {
            supplier: <span className="font-medium">{supplierName(data.cheapest_supplier.supplier)}</span>,
            amount: <span className="font-mono">{money(data.cheapest_supplier.unit_cost)}</span>,
            date: data.cheapest_supplier.recorded_on,
          })}
        </p>
      )}
      {data.suppliers.length > 1 && (
        <Select value={shownId} onValueChange={setChosen}>
          <SelectTrigger className="w-full sm:w-64" aria-label={t('supplyChain.price.supplierAria')}><SelectValue /></SelectTrigger>
          <SelectContent>
            {data.suppliers.map((s) => <SelectItem key={s.supplier.id} value={s.supplier.id}>{supplierName(s.supplier)}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      <TrendChart
        title={t('supplyChain.price.chartTitle', { supplier: supplierName(shown?.supplier) })}
        data={supplierTrend(data.points, shownId)}
        series={[{ key: 'cost', label: t('supplyChain.col.unitCost') }]}
        xHeader={t('supplyChain.price.chartDate')}
        emptyText={t('supplyChain.price.chartEmpty')}
        formatValue={money}
        height={200}
      />
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('supplyChain.col.supplier')}</TableHead>
              <TableHead className="text-right">{t('supplyChain.price.col.last')}</TableHead>
              <TableHead className="hidden text-right sm:table-cell">{t('supplyChain.price.col.min')}</TableHead>
              <TableHead className="hidden text-right sm:table-cell">{t('supplyChain.price.col.max')}</TableHead>
              <TableHead className="text-right">{t('supplyChain.price.col.average')}</TableHead>
              <TableHead className="text-right">{t('supplyChain.col.change90')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.suppliers.map((s) => (
              <TableRow key={s.supplier.id} data-state={s.supplier.id === shownId ? 'selected' : undefined}>
                <TableCell>
                  <div className="font-medium">{supplierName(s.supplier)}</div>
                  <div className="text-xs text-muted-foreground">{t('supplyChain.price.points', { count: s.points, date: s.last_recorded_on })}</div>
                </TableCell>
                <TableCell className="text-right font-mono">{money(s.last)}</TableCell>
                <TableCell className="hidden text-right font-mono sm:table-cell">{money(s.min)}</TableCell>
                <TableCell className="hidden text-right font-mono sm:table-cell">{money(s.max)}</TableCell>
                <TableCell className="text-right font-mono">{money(s.average)}</TableCell>
                <TableCell className="text-right"><PriceChange percent={s.change_90d_percent} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

/**
 * SC8: "Price history" button + dialog of one variant: a line chart of a supplier's unit cost,
 * per-supplier stats and the cheapest current supplier. Nothing without products.view_cost.
 */
export function PriceHistoryButton({ variantId, name, supplierId, currency, iconOnly }: { variantId: string; name: string; supplierId?: string; currency?: string; iconOnly?: boolean }) {
  const can = useCan()
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!can(PRICE_HISTORY_PERMISSION)) return null

  return (
    <>
      {iconOnly ? (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('supplyChain.price.buttonAria', { name })} title={t('supplyChain.price.buttonAria', { name })} onClick={() => setOpen(true)}><ChartLineIcon /></Button>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}><ChartLineIcon data-icon="inline-start" /> {t('supplyChain.price.button')}</Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('supplyChain.price.title', { name })}</DialogTitle>
            <DialogDescription>{t('supplyChain.price.description')}</DialogDescription>
          </DialogHeader>
          {open && <PriceHistoryBody variantId={variantId} supplierId={supplierId} currency={currency} />}
        </DialogContent>
      </Dialog>
    </>
  )
}
