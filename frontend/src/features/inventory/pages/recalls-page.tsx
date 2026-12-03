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
import { useT } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'

/** SC6: /inventory/recalls — recalled batches, newest first; open one to see who bought it or lift the recall. */
export function RecallsPage() {
  const t = useT()
  const me = useAuth()
  const { data, error, isPending, refetch } = useRecallsQuery()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('inventory.title')} description={t('inventory.recalls.description')} />
      <SectionTabs tabs={INVENTORY_TABS} label={t('inventory.sections')} />
      {isPending ? (
        <LoadingState rows={5} label={t('inventory.recalls.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <EmptyState title={t('inventory.recalls.empty')} description={t('inventory.recalls.emptyHint')} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('inventory.recalls.table')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.col.product')}</TableHead>
                  <TableHead>{t('inventory.col.batch')}</TableHead>
                  <TableHead>{t('inventory.col.reason')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('inventory.recalls.recalled')}</TableHead>
                  <TableHead className="text-right">{t('inventory.col.onHand')}</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">{t('inventory.recalls.texted')}</TableHead>
                  <TableHead>{t('inventory.recalls.sales')}</TableHead>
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
                      {r.recalled_by?.name && <div className="text-xs">{t('inventory.byName', { name: r.recalled_by.name })}</div>}
                    </TableCell>
                    <TableCell className="text-right font-mono">{trimDecimal(r.on_hand)} {r.variant?.unit_code}</TableCell>
                    <TableCell className="hidden text-right font-mono sm:table-cell">{r.notified}</TableCell>
                    <TableCell>
                      {r.state === 'lifted'
                        ? <Badge variant="outline">{t('inventory.recalls.lifted')}</Badge>
                        : r.blocks_sales ? <Badge variant="destructive">{t('inventory.recalls.blocked')}</Badge> : <Badge variant="warning">{t('inventory.recalls.notBlocked')}</Badge>}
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
