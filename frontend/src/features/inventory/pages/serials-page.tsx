import { useState } from 'react'
import { Link } from 'react-router'
import { SearchIcon } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { VariantPicker } from '@/components/common/variant-picker'
import type { VariantOption } from '@/components/common/variant-options'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { SERIAL_EVENTS, SERIAL_STATUS, serialReferencePath, useSerialQuery, useSerialsQuery, variantLabel, type SerialStatus, type UserRef } from '@/features/inventory/api'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { formatDateTime } from '@/features/web-orders/orders'
import { enumLabel } from '@/i18n/labels'
import { useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const ALL = 'all'
const personName = (ref: UserRef | undefined): string | null => (ref && typeof ref === 'object' ? ref.name : null)

function SerialStatusBadge({ status }: { status: SerialStatus }) {
  const t = useT()
  return <Badge variant={SERIAL_STATUS[status].variant}>{enumLabel(t, 'inventory.serial.status', status, SERIAL_STATUS[status].label)}</Badge>
}

/** ST2d: one serial number and every movement of it, newest first. */
function SerialSheet({ id, onOpenChange }: { id: string | null; onOpenChange: (open: boolean) => void }) {
  const t = useT()
  const timeZone = useAuth().organization?.timezone
  const { data, error, isPending, refetch } = useSerialQuery(id)

  return (
    <Sheet open={id !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle className="font-mono">{data?.serial ?? t('inventory.serials.serial')}</SheetTitle>
          <SheetDescription>{data ? variantLabel(data.variant) : t('inventory.serials.where')}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4 pb-4">
          {isPending ? (
            <LoadingState rows={4} label={t('inventory.serials.loadingOne')} />
          ) : error ? (
            <ErrorState error={error} onRetry={() => refetch()} />
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border p-3 text-sm">
                <div><dt className="text-xs text-muted-foreground">{t('inventory.col.status')}</dt><dd><SerialStatusBadge status={data.status} /></dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('inventory.col.store')}</dt><dd>{data.store?.name ?? '—'}</dd></div>
                <div><dt className="text-xs text-muted-foreground">SKU</dt><dd className="font-mono">{data.variant?.sku ?? '—'}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('inventory.col.updated')}</dt><dd>{formatDateTime(data.updated_at, timeZone)}</dd></div>
              </dl>
              {data.events.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('inventory.serials.noHistory')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table aria-label={t('inventory.serials.history')}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('inventory.col.date')}</TableHead>
                        <TableHead>{t('inventory.col.event')}</TableHead>
                        <TableHead>{t('inventory.col.store')}</TableHead>
                        <TableHead>{t('inventory.col.document')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.events.map((e, i) => {
                        const to = serialReferencePath(e.reference_type, e.reference_id)
                        const label = e.reference_number ?? e.reference_type ?? '—'
                        return (
                          <TableRow key={e.id ?? i}>
                            <TableCell className="text-sm whitespace-nowrap">
                              {formatDateTime(e.created_at, timeZone)}
                              {personName(e.created_by) && <div className="text-xs text-muted-foreground">{t('inventory.byName', { name: personName(e.created_by) ?? '' })}</div>}
                            </TableCell>
                            <TableCell className="text-sm">{enumLabel(t, 'inventory.serial.event', e.type, SERIAL_EVENTS[e.type] ?? e.type)}</TableCell>
                            <TableCell className="text-sm">{e.store?.name ?? '—'}</TableCell>
                            <TableCell className="font-mono text-xs">{to ? <Link to={to} className="underline-offset-4 hover:underline">{label}</Link> : label}</TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** ST2d: find a serial number by search, status, store or product, and open its history. */
export function SerialsPage() {
  const t = useT()
  const timeZone = useAuth().organization?.timezone
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<SerialStatus | typeof ALL>(ALL)
  const [storeId, setStoreId] = useState<string | null>(null)
  const [product, setProduct] = useState<VariantOption | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const term = useDebouncedValue(search)
  const filters = { search: term || undefined, status: status === ALL ? undefined : status, store_id: storeId ?? undefined, variant_id: product?.id }
  const { data, error, isPending, refetch } = useSerialsQuery({ page, ...filters })
  const filtered = Object.values(filters).some((v) => v !== undefined)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('inventory.title')} description={t('inventory.serials.description')} />
      <SectionTabs tabs={INVENTORY_TABS} label={t('inventory.sections')} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center gap-3">
          <PageItem id="search">
            {(words) => (
              <div className="relative w-full max-w-xs">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input aria-label={words(t('inventory.serials.search'))} placeholder={words(t('inventory.serials.serial'))} className="pl-8" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
              </div>
            )}
          </PageItem>
          <PageItem id="status">
            <Select value={status} onValueChange={(v) => { setStatus(v as SerialStatus | typeof ALL); setPage(1) }}>
              <SelectTrigger className="w-48" aria-label={t('inventory.filterStatus')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('inventory.serials.anyStatus')}</SelectItem>
                {(Object.keys(SERIAL_STATUS) as SerialStatus[]).map((s) => <SelectItem key={s} value={s}>{enumLabel(t, 'inventory.serial.status', s, SERIAL_STATUS[s].label)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="store">
            <div className="w-56">
              <StoreSelect value={storeId} onChange={(id) => { setStoreId(id); setPage(1) }} placeholder={t('inventory.allStores')} aria-label={t('inventory.filterStore')} />
            </div>
          </PageItem>
          <PageItem id="product">
            <div className="w-64">
              <VariantPicker value={product} onChange={(option) => { setProduct(option); setPage(1) }} stockedOnly aria-label={t('inventory.filterProduct')} />
            </div>
          </PageItem>
          {(storeId || product) && <PageItem id="clear">{(words) => <Button variant="ghost" size="sm" onClick={() => { setStoreId(null); setProduct(null); setPage(1) }}>{words(t('inventory.clearFilters'))}</Button>}</PageItem>}
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={6} label={t('inventory.serials.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={filtered ? t('inventory.serials.noMatch') : t('inventory.serials.empty')} description={filtered ? undefined : t('inventory.serials.emptyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="serial">{t('inventory.serials.serial')}</TableHead>
                    <TableHead column="product">{t('inventory.col.product')}</TableHead>
                    <TableHead column="status">{t('inventory.col.status')}</TableHead>
                    <TableHead column="store" className="hidden md:table-cell">{t('inventory.col.store')}</TableHead>
                    <TableHead column="updated" className="hidden lg:table-cell">{t('inventory.col.updated')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell column="serial">
                        <button type="button" className="font-mono text-sm underline-offset-4 hover:underline" onClick={() => setViewing(row.id)}>{row.serial}</button>
                      </TableCell>
                      <TableCell column="product" className="text-sm">
                        {variantLabel(row.variant)}
                        <div className="font-mono text-xs text-muted-foreground">{row.variant?.sku}</div>
                      </TableCell>
                      <TableCell column="status"><SerialStatusBadge status={row.status} /></TableCell>
                      <TableCell column="store" className="hidden text-sm md:table-cell">{row.store?.name ?? '—'}</TableCell>
                      <TableCell column="updated" className="hidden text-sm text-muted-foreground lg:table-cell">{formatDateTime(row.updated_at, timeZone)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
      <SerialSheet id={viewing} onOpenChange={(open) => !open && setViewing(null)} />
    </div>
  )
}
