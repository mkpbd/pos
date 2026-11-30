import { useState } from 'react'
import { useNavigate } from 'react-router'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { variantLabel } from '@/features/inventory/api'
import { useNearExpiryQuery, type NearExpiryRow, type StockLinePrefill } from '@/features/inventory/batch-api'
import { BatchLink } from '@/features/inventory/components/batch-link'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { SupplierSelect } from '@/features/purchasing/components/supplier-select'
import { cn } from '@/lib/utils'
import { formatMoney, trimDecimal } from '@/lib/money'

/** "alert" = the server's default, the expiry alert days of Organization → Alerts & reminders. */
const DAY_OPTIONS = [
  { value: 'alert', label: 'As in the expiry alert' },
  ...[7, 14, 30, 60, 90, 180].map((d) => ({ value: String(d), label: `Next ${d} days` })),
]

function daysLeftLabel(days: number): string {
  if (days < 0) return `Expired ${-days} ${days === -1 ? 'day' : 'days'} ago`
  if (days === 0) return 'Expires today'
  return `${days} ${days === 1 ? 'day' : 'days'}`
}

const prefillOf = (row: NearExpiryRow): StockLinePrefill | null =>
  row.store && row.variant ? { store_id: row.store.id, supplier_id: row.supplier?.id ?? null, variant: row.variant, batch: row.batch, quantity: row.quantity } : null

/** SC6: /inventory/near-expiry — batches in stock expiring soon (and expired ones), with return to supplier and write off. */
export function NearExpiryPage() {
  const me = useAuth()
  const can = useCan()
  const navigate = useNavigate()
  const [days, setDays] = useState('alert')
  const [storeId, setStoreId] = useState<string | null>(null)
  const [supplierId, setSupplierId] = useState<string | null>(null)
  const filters = { days: days === 'alert' ? undefined : Number(days), store_id: storeId ?? undefined, supplier_id: supplierId ?? undefined }
  const { data, error, isPending, refetch } = useNearExpiryQuery(filters)
  const mayReturn = can('purchases.return')
  const mayWriteOff = can('inventory.adjust')
  const currency = me.organization?.base_currency

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inventory"
        description="Batches expiring soon and expired stock still on the shelf: send it back to the supplier or write it off."
        actions={<ExportMenu list="nearExpiry" query={filters} disabled={!data?.rows.length} />}
      />
      <SectionTabs tabs={INVENTORY_TABS} label="Inventory sections" />
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex w-52 flex-col gap-1.5">
          <Label htmlFor="near-expiry-days">Expiring within</Label>
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger id="near-expiry-days" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{DAY_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="w-56">
          <StoreSelect value={storeId} onChange={setStoreId} placeholder="All stores" aria-label="Filter by store" />
        </div>
        {storeId && <Button variant="ghost" size="sm" onClick={() => setStoreId(null)}>Clear store</Button>}
        <div className="w-56">
          <SupplierSelect value={supplierId} onChange={setSupplierId} />
        </div>
        {supplierId && <Button variant="ghost" size="sm" onClick={() => setSupplierId(null)}>Clear supplier</Button>}
      </div>

      {isPending ? (
        <LoadingState rows={5} label="Loading near-expiry stock" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.rows.length === 0 ? (
        <EmptyState title="Nothing expiring soon" description="No batch in stock expires within this period." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label="Near expiry">
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Batch</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead className="hidden md:table-cell">Store</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Value at cost</TableHead>
                  <TableHead className="hidden lg:table-cell">Last supplier</TableHead>
                  {(mayReturn || mayWriteOff) && <TableHead><span className="sr-only">Actions</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((row) => {
                  const expired = row.is_expired ?? row.days_left < 0
                  const prefill = prefillOf(row)
                  return (
                    <TableRow key={`${row.store?.id}-${row.batch.id}`} data-expired={expired || undefined} className={cn(expired && 'bg-destructive/10 hover:bg-destructive/15')}>
                      <TableCell className="font-medium">{variantLabel(row.variant)}</TableCell>
                      <TableCell className="font-mono text-sm"><BatchLink id={row.batch.id}>{row.batch.batch_number}</BatchLink></TableCell>
                      <TableCell className={cn('text-sm', expired && 'text-destructive-soft-foreground')}>
                        {row.batch.expires_on ?? '—'}
                        <div className="text-xs">{expired ? <Badge variant="destructive">{daysLeftLabel(row.days_left)}</Badge> : daysLeftLabel(row.days_left)}</div>
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">{row.store?.name}</TableCell>
                      <TableCell className="text-right font-mono">{trimDecimal(row.quantity)} {row.variant?.unit_code}</TableCell>
                      <TableCell className="hidden text-right font-mono lg:table-cell">{row.value === null ? '—' : formatMoney(row.value, currency)}</TableCell>
                      <TableCell className="hidden text-sm lg:table-cell">{row.supplier?.name ?? '—'}</TableCell>
                      {(mayReturn || mayWriteOff) && (
                        <TableCell>
                          <div className="flex justify-end gap-2">
                            {mayReturn && prefill && (
                              <Button variant="outline" size="sm" onClick={() => navigate('/purchasing/returns/new', { state: { prefill } })}>Return to supplier</Button>
                            )}
                            {mayWriteOff && prefill && (
                              <Button variant="outline" size="sm" onClick={() => navigate('/inventory/adjustments/new', { state: { prefill } })}>Write off</Button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <p className="text-sm text-muted-foreground" data-testid="near-expiry-summary">
            {data.rows.length < data.count ? `Showing the ${data.rows.length} soonest of ${data.count} batches.` : `${data.count} ${data.count === 1 ? 'batch' : 'batches'}.`}
            {data.total_value !== null && ` Value at cost ${formatMoney(data.total_value, currency)}.`}
          </p>
        </>
      )}
    </div>
  )
}
