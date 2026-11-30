import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { variantLabel } from '@/features/inventory/api'
import { useRecallsQuery } from '@/features/inventory/batch-api'
import { BatchLink } from '@/features/inventory/components/batch-link'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { formatDateTime } from '@/features/web-orders/orders'
import { trimDecimal } from '@/lib/money'

/** SC6: /inventory/recalls — recalled batches, newest first; open one to see who bought it or lift the recall. */
export function RecallsPage() {
  const me = useAuth()
  const { data, error, isPending, refetch } = useRecallsQuery()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Inventory" description="Recalled batches: why, when, what is left and how many customers were texted." />
      <SectionTabs tabs={INVENTORY_TABS} label="Inventory sections" />
      {isPending ? (
        <LoadingState rows={5} label="Loading recalls" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <EmptyState title="No recalled batches" description="Recall a batch from its trace page (Batches & expiry → batch number)." />
      ) : (
        <div className="overflow-x-auto rounded-md border">
            <Table aria-label="Recalls">
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Batch</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead className="hidden md:table-cell">Recalled</TableHead>
                  <TableHead className="text-right">On hand</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Texted</TableHead>
                  <TableHead>Sales</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((r) => (
                  <TableRow key={r.batch.id}>
                    <TableCell className="font-medium">{variantLabel(r.variant)}</TableCell>
                    <TableCell className="font-mono text-sm"><BatchLink id={r.batch.id}>{r.batch.batch_number}</BatchLink></TableCell>
                    <TableCell className="max-w-xs text-sm">{r.reason ?? '—'}</TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                      {formatDateTime(r.recalled_at, me.organization?.timezone)}
                      {r.recalled_by?.name && <div className="text-xs">by {r.recalled_by.name}</div>}
                    </TableCell>
                    <TableCell className="text-right font-mono">{trimDecimal(r.on_hand)} {r.variant?.unit_code}</TableCell>
                    <TableCell className="hidden text-right font-mono sm:table-cell">{r.notified}</TableCell>
                    <TableCell>
                      {r.state === 'lifted'
                        ? <Badge variant="outline">Lifted</Badge>
                        : r.blocks_sales ? <Badge variant="destructive">Blocked</Badge> : <Badge variant="warning">Not blocked</Badge>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
        </div>
      )}
    </div>
  )
}
