import { useState } from 'react'
import { PencilIcon, PlusIcon, SearchIcon, StarIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ExportMenu } from '@/components/common/export-menu'
import { PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import {
  SUPPLY_PERMISSIONS,
  useDeleteSupplierProductMutation,
  useSetPreferredSupplierMutation,
  useSupplierProductsQuery,
  variantDisplayName,
  type SupplierProduct,
} from '@/features/supply-chain/api'
import { PriceChange, PriceHistoryButton } from '@/features/supply-chain/components/price-history-dialog'
import { SupplierProductDialog } from '@/features/supply-chain/components/supplier-product-dialog'
import { PRICE_HISTORY_PERMISSION } from '@/features/supply-chain/price-history'
import { normalizeQuantity } from '@/features/supply-chain/quantities'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

/** What a supplier sells: cost per unit, packs, minimum order, lead time, preferred flag. */
export function SupplierCatalog({ supplierId, supplierName, currency }: { supplierId: string; supplierName: string; currency?: string }) {
  const can = useCan()
  const { t, money } = useI18n()
  const canManage = can(SUPPLY_PERMISSIONS.managePurchasing)
  // SC8: price history and the 90-day change need cost access.
  const canCost = can(PRICE_HISTORY_PERMISSION)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<SupplierProduct | null | undefined>(undefined)
  const [removing, setRemoving] = useState<SupplierProduct | null>(null)
  const term = useDebouncedValue(search)
  const filters = { supplier_id: supplierId, search: term || undefined }
  const { data, error, isPending, refetch } = useSupplierProductsQuery({ page, ...filters })
  const remove = useDeleteSupplierProductMutation()
  const preferred = useSetPreferredSupplierMutation()

  return (
    <PageLayout className="flex flex-col gap-4">
      <PagePart id="catalog_filters">
        <div className="flex flex-wrap items-center gap-3">
          <PageItem id="search">
            {(words) => (
              <div className="relative w-full max-w-sm">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input aria-label={words(t('supplyChain.catalog.searchAria'))} placeholder={words(t('supplyChain.catalog.searchPlaceholder'))} className="pl-8" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
              </div>
            )}
          </PageItem>
          <PageItems className="ml-auto flex gap-2">
            <PageItem id="export"><ExportMenu list="supplierCatalog" title={t('supplyChain.catalog.export')} query={filters} disabled={!data?.items.length} /></PageItem>
            {canManage && <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('supplyChain.catalog.addProduct'))}</Button>}</PageItem>}
          </PageItems>
        </div>
      </PagePart>

      <PagePart id="catalog">
        {isPending ? (
          <LoadingState rows={4} label={t('supplyChain.catalog.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState
            title={term ? t('supplyChain.catalog.emptyMatch') : t('supplyChain.catalog.emptyNone')}
            description={term ? undefined : t('supplyChain.catalog.emptyHint')}
            // UX-SU-05: the first product is added from where the catalog says it has none.
            action={!term && canManage ? <Button variant="outline" onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {t('supplyChain.catalog.addProduct')}</Button> : undefined}
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="product">{t('supplyChain.col.product')}</TableHead>
                    <TableHead column="supplier_sku" className="hidden md:table-cell">{t('supplyChain.catalog.col.supplierSku')}</TableHead>
                    <TableHead column="unit_cost" className="text-right">{t('supplyChain.col.unitCost')}</TableHead>
                    <TableHead column="pack" className="hidden text-right sm:table-cell">{t('supplyChain.col.pack')}</TableHead>
                    <TableHead column="min_order" className="hidden text-right md:table-cell">{t('supplyChain.col.minOrder')}</TableHead>
                    <TableHead column="lead_time" className="hidden text-right sm:table-cell">{t('supplyChain.col.leadTime')}</TableHead>
                    <TableHead column="last_cost" className="hidden text-right lg:table-cell">{t('supplyChain.col.lastCost')}</TableHead>
                    {canCost && <TableHead column="change_90" className="hidden text-right md:table-cell">{t('supplyChain.col.change90')}</TableHead>}
                    <TableHead column="status">{t('supplyChain.col.status')}</TableHead>
                    {(canManage || canCost) && <TableHead column="actions" className="w-28"><span className="sr-only">{t('supplyChain.col.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((row) => {
                    const name = variantDisplayName(row.variant)
                    return (
                      <TableRow key={row.id}>
                        <TableCell column="product">
                          <div className="font-medium">{name}</div>
                          <div className="font-mono text-xs text-muted-foreground">{row.variant?.sku}</div>
                        </TableCell>
                        <TableCell column="supplier_sku" className="hidden font-mono text-xs md:table-cell">{row.supplier_sku ?? '—'}</TableCell>
                        <TableCell column="unit_cost" className="text-right font-mono">{money(row.unit_cost, undefined, 2)}</TableCell>
                        <TableCell column="pack" className="hidden text-right font-mono sm:table-cell">{normalizeQuantity(row.pack_size)}</TableCell>
                        <TableCell column="min_order" className="hidden text-right font-mono md:table-cell">{row.min_order_qty ? normalizeQuantity(row.min_order_qty) : '—'}</TableCell>
                        <TableCell column="lead_time" className="hidden text-right sm:table-cell">{t('supplyChain.days', { days: String(row.lead_time_days) })}</TableCell>
                        <TableCell column="last_cost" className="hidden text-right font-mono lg:table-cell" title={row.last_purchased_at ? t('supplyChain.catalog.receivedOn', { date: row.last_purchased_at.slice(0, 10) }) : undefined}>
                          {row.last_purchase_cost ? money(row.last_purchase_cost, currency) : '—'}
                        </TableCell>
                        {canCost && <TableCell column="change_90" className="hidden text-right md:table-cell"><PriceChange percent={row.price_change_90d_percent} /></TableCell>}
                        <TableCell column="status">
                          <div className="flex flex-wrap gap-1">
                            {row.is_preferred && <Badge variant="soft"><StarIcon aria-hidden /> {t('supplyChain.preferred')}</Badge>}
                            {!row.is_active && <Badge variant="outline">{t('supplyChain.inactive')}</Badge>}
                          </div>
                        </TableCell>
                        {(canManage || canCost) && (
                          <TableCell column="actions" className="text-right whitespace-nowrap">
                            {row.variant && <PriceHistoryButton iconOnly variantId={row.variant.id} name={name} supplierId={supplierId} currency={currency} />}
                            {canManage && !row.is_preferred && row.is_active && (
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t('supplyChain.catalog.makePreferredAria', { supplier: supplierName, product: name })}
                                title={t('supplyChain.catalog.makePreferredAria', { supplier: supplierName, product: name })}
                                disabled={preferred.isPending}
                                onClick={() => preferred.mutate(row.id, { onSuccess: () => toast.success(t('supplyChain.catalog.nowPreferred', { supplier: supplierName, product: name })), onError: (e) => toast.error(errorMessage(e)) })}
                              >
                                <StarIcon />
                              </Button>
                            )}
                            {canManage && (
                              <>
                                <Button variant="ghost" size="icon-sm" aria-label={t('supplyChain.catalog.editAria', { name })} title={t('supplyChain.catalog.editAria', { name })} onClick={() => setEditing(row)}><PencilIcon /></Button>
                                <Button variant="ghost" size="icon-sm" aria-label={t('supplyChain.catalog.removeAria', { name })} title={t('supplyChain.catalog.removeAria', { name })} onClick={() => setRemoving(row)}><Trash2Icon /></Button>
                              </>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>

      {canManage && (
        <SupplierProductDialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} row={editing ?? null} supplierId={supplierId} supplierName={supplierName} />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('supplyChain.catalog.removeTitle', { name: variantDisplayName(removing?.variant) })}
        description={t('supplyChain.catalog.removeDescription')}
        confirmLabel={t('common.remove')}
        destructive
        pending={remove.isPending}
        onConfirm={() =>
          removing &&
          remove.mutate(removing.id, {
            onSuccess: () => toast.success(t('supplyChain.catalog.removed', { name: variantDisplayName(removing.variant) })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setRemoving(null),
          })
        }
      />
    </PageLayout>
  )
}
