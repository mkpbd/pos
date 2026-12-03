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
import type { AdminTranslate } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'

/** "alert" = the server's default, the expiry alert days of Organization → Alerts & reminders. */
const DAY_OPTIONS = ['alert', ...[7, 14, 30, 60, 90, 180].map(String)]

const dayOptionLabel = (t: AdminTranslate, value: string) => (value === 'alert' ? t('inventory.nearExpiry.asAlert') : t('inventory.nearExpiry.nextDays', { days: Number(value) }))

function daysLeftLabel(t: AdminTranslate, days: number): string {
  if (days < 0) return t('inventory.nearExpiry.expiredAgo', { count: -days })
  if (days === 0) return t('inventory.nearExpiry.today')
  return t('inventory.nearExpiry.daysLeft', { count: days })
}

const prefillOf = (row: NearExpiryRow): StockLinePrefill | null =>
  row.store && row.variant ? { store_id: row.store.id, supplier_id: row.supplier?.id ?? null, variant: row.variant, batch: row.batch, quantity: row.quantity } : null

/** SC6: /inventory/near-expiry — batches in stock expiring soon (and expired ones), with return to supplier and write off. */
export function NearExpiryPage() {
  const { t, money } = useI18n()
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
        title={t('inventory.title')}
        description={t('inventory.nearExpiry.description')}
        actions={<ExportMenu list="nearExpiry" title={t('inventory.export.nearExpiry')} query={filters} disabled={!data?.rows.length} />}
      />
      <SectionTabs tabs={INVENTORY_TABS} label={t('inventory.sections')} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex w-52 flex-col gap-1.5">
          <Label htmlFor="near-expiry-days">{t('inventory.nearExpiry.within')}</Label>
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger id="near-expiry-days" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{DAY_OPTIONS.map((o) => <SelectItem key={o} value={o}>{dayOptionLabel(t, o)}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="w-56">
          <StoreSelect value={storeId} onChange={setStoreId} placeholder={t('inventory.allStores')} aria-label={t('inventory.filterStore')} />
        </div>
        {storeId && <Button variant="ghost" size="sm" onClick={() => setStoreId(null)}>{t('inventory.stock.clearStore')}</Button>}
        <div className="w-56">
          <SupplierSelect value={supplierId} onChange={setSupplierId} />
        </div>
        {supplierId && <Button variant="ghost" size="sm" onClick={() => setSupplierId(null)}>{t('inventory.nearExpiry.clearSupplier')}</Button>}
      </div>

      {isPending ? (
        <LoadingState rows={5} label={t('inventory.nearExpiry.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.rows.length === 0 ? (
        <EmptyState title={t('inventory.nearExpiry.empty')} description={t('inventory.nearExpiry.emptyHint')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('inventory.nearExpiry.table')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.col.product')}</TableHead>
                  <TableHead>{t('inventory.col.batch')}</TableHead>
                  <TableHead>{t('inventory.col.expires')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('inventory.col.store')}</TableHead>
                  <TableHead className="text-right">{t('inventory.col.quantity')}</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">{t('inventory.col.valueAtCost')}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t('inventory.nearExpiry.lastSupplier')}</TableHead>
                  {(mayReturn || mayWriteOff) && <TableHead><span className="sr-only">{t('inventory.actions')}</span></TableHead>}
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
                        <div className="text-xs">{expired ? <Badge variant="destructive">{daysLeftLabel(t, row.days_left)}</Badge> : daysLeftLabel(t, row.days_left)}</div>
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">{row.store?.name}</TableCell>
                      <TableCell className="text-right font-mono">{trimDecimal(row.quantity)} {row.variant?.unit_code}</TableCell>
                      <TableCell className="hidden text-right font-mono lg:table-cell">{row.value === null ? '—' : money(row.value, currency)}</TableCell>
                      <TableCell className="hidden text-sm lg:table-cell">{row.supplier?.name ?? '—'}</TableCell>
                      {(mayReturn || mayWriteOff) && (
                        <TableCell>
                          <div className="flex justify-end gap-2">
                            {mayReturn && prefill && (
                              <Button variant="outline" size="sm" onClick={() => navigate('/purchasing/returns/new', { state: { prefill } })}>{t('inventory.nearExpiry.return')}</Button>
                            )}
                            {mayWriteOff && prefill && (
                              <Button variant="outline" size="sm" onClick={() => navigate('/inventory/adjustments/new', { state: { prefill } })}>{t('inventory.nearExpiry.writeOff')}</Button>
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
            {data.rows.length < data.count ? t('inventory.nearExpiry.showing', { shown: data.rows.length, count: data.count }) : t('inventory.nearExpiry.batches', { count: data.count })}
            {data.total_value !== null && ` ${t('inventory.nearExpiry.value', { amount: money(data.total_value, currency) })}`}
          </p>
        </>
      )}
    </div>
  )
}
