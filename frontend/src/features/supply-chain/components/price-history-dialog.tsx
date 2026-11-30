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
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'

/** SC8: a price's change vs. 90 days ago — up (dearer) red, down (cheaper) green. */
export function PriceChange({ percent }: { percent: string | null | undefined }) {
  const change = priceChange(percent)
  if (!change) return <span className="text-muted-foreground">—</span>
  const Icon = change.direction === 'up' ? ArrowUpRightIcon : change.direction === 'down' ? ArrowDownRightIcon : null
  return (
    <span
      className={cn('inline-flex items-center gap-0.5 font-mono', change.direction === 'up' ? 'text-destructive-soft-foreground' : change.direction === 'down' ? 'text-success-soft-foreground' : 'text-muted-foreground')}
      title="Change vs. 90 days ago"
    >
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {change.text}
    </span>
  )
}

const supplierName = (s: { name: string | null } | undefined) => s?.name ?? 'Unknown supplier'

function PriceHistoryBody({ variantId, supplierId, currency }: { variantId: string; supplierId?: string; currency?: string }) {
  const { data, error, isPending, refetch } = usePriceHistoryQuery(variantId)
  const [chosen, setChosen] = useState<string | null>(null)

  if (isPending) return <LoadingState rows={4} label="Loading price history" />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />
  if (data.suppliers.length === 0) return <EmptyState title="No price history yet" description="Prices are recorded from receipts, supplier quotes and catalog changes." />

  const shownId = chosen ?? (data.suppliers.some((s) => s.supplier.id === supplierId) ? supplierId! : data.suppliers[0]!.supplier.id)
  const shown = data.suppliers.find((s) => s.supplier.id === shownId)
  const money = (v: string) => formatMoney(v, currency, 4)

  return (
    <div className="flex flex-col gap-4">
      {data.cheapest_supplier && (
        <p role="note" className="rounded-md border bg-muted/40 p-2 text-sm">
          Cheapest now: <span className="font-medium">{supplierName(data.cheapest_supplier.supplier)}</span> at{' '}
          <span className="font-mono">{money(data.cheapest_supplier.unit_cost)}</span> per unit (since {data.cheapest_supplier.recorded_on}).
        </p>
      )}
      {data.suppliers.length > 1 && (
        <Select value={shownId} onValueChange={setChosen}>
          <SelectTrigger className="w-full sm:w-64" aria-label="Supplier on the chart"><SelectValue /></SelectTrigger>
          <SelectContent>
            {data.suppliers.map((s) => <SelectItem key={s.supplier.id} value={s.supplier.id}>{supplierName(s.supplier)}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      <TrendChart
        title={`Unit cost from ${supplierName(shown?.supplier)}`}
        data={supplierTrend(data.points, shownId)}
        series={[{ key: 'cost', label: 'Unit cost' }]}
        formatValue={money}
        height={200}
      />
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Supplier</TableHead>
              <TableHead className="text-right">Last</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Min</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Max</TableHead>
              <TableHead className="text-right">Average</TableHead>
              <TableHead className="text-right">90 days</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.suppliers.map((s) => (
              <TableRow key={s.supplier.id} data-state={s.supplier.id === shownId ? 'selected' : undefined}>
                <TableCell>
                  <div className="font-medium">{supplierName(s.supplier)}</div>
                  <div className="text-xs text-muted-foreground">{s.points} {s.points === 1 ? 'price' : 'prices'} · last {s.last_recorded_on}</div>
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
  const [open, setOpen] = useState(false)
  if (!can(PRICE_HISTORY_PERMISSION)) return null

  return (
    <>
      {iconOnly ? (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Price history of ${name}`} onClick={() => setOpen(true)}><ChartLineIcon /></Button>
      ) : (
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}><ChartLineIcon data-icon="inline-start" /> Price history</Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Price history · {name}</DialogTitle>
            <DialogDescription>Net unit cost per supplier from receipts, quotes and catalog changes.</DialogDescription>
          </DialogHeader>
          {open && <PriceHistoryBody variantId={variantId} supplierId={supplierId} currency={currency} />}
        </DialogContent>
      </Dialog>
    </>
  )
}
