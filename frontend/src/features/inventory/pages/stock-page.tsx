import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { HistoryIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { VariantPicker } from '@/components/common/variant-picker'
import type { VariantOption } from '@/components/common/variant-options'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { ImportButton } from '@/features/imports/components/import-button'
import { useBatchesQuery, useMovementsQuery, useStockQuery, useValuationQuery, MOVEMENT_LABELS, serialReferencePath, variantLabel, type MovementType, type VariantRef } from '@/features/inventory/api'
import { BatchLink } from '@/features/inventory/components/batch-link'
import { LocationFilter, SetLocationBar } from '@/features/inventory/components/stock-locations'
import { locationQuery } from '@/features/inventory/locations-api'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { useListFilters } from '@/features/purchasing/list-filters'
import { todayIn } from '@/features/cod-remittances/remittances'
import { enumLabel } from '@/i18n/labels'
import { useI18n, type I18n } from '@/i18n/use-i18n'
import { compareDecimal, trimDecimal } from '@/lib/money'

function Header({ exportMenu }: { exportMenu: ReactNode }) {
  const can = useCan()
  const { t } = useI18n()

  return (
    <>
      <PageHeader
        title={t('inventory.title')}
        description={t('inventory.description')}
        actions={
          <>
            <PageItem id="export">{exportMenu}</PageItem>
            <PageItem id="import">{(words) => <ImportButton type="opening_stock" label={words(t('inventory.importOpening'))} />}</PageItem>
            {can('inventory.transfer') && <PageItem id="transfer">{(words) => <Button asChild variant="outline"><Link to="/inventory/transfers/new">{words(t('inventory.newTransfer'))}</Link></Button>}</PageItem>}
            {can('inventory.adjust') && <PageItem id="create">{(words) => <Button asChild><Link to="/inventory/adjustments/new"><PlusIcon data-icon="inline-start" /> {words(t('inventory.newAdjustment'))}</Link></Button>}</PageItem>}
          </>
        }
      />
      <SectionTabs tabs={INVENTORY_TABS} label={t('inventory.sections')} />
    </>
  )
}

export function StockPage() {
  const { t, money } = useI18n()
  const me = useAuth()
  const can = useCan()
  // UX-IN-03: search, store, location, low-only and page live in the URL, so Back from a row's
  // history returns to the same list (links such as the locations page's already open it filtered).
  const list = useListFilters(['store_id', 'location_id', 'low_stock'] as const)
  const page = list.page
  const storeId = list.values.store_id || null
  const lowOnly = list.values.low_stock === '1'
  // SC7: locations belong to one store, so the location filter and bulk "Set location" need one.
  const location = list.values.location_id
  const setStoreId = (id: string | null) => list.set({ store_id: id ?? '', location_id: '' })
  const filters = { search: list.query.search, store_id: storeId ?? undefined, low_stock: lowOnly ? 1 : undefined, ...(storeId ? locationQuery(location) : {}) }
  const { data, error, isPending, refetch } = useStockQuery({ page, ...filters })
  const currency = me.organization?.base_currency
  const canLocate = !!storeId && can('inventory.manage')
  const listKey = JSON.stringify({ page, ...filters })
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: listKey, ids: [] })
  const selected = selection.key === listKey ? selection.ids : []
  const setSelected = (ids: string[]) => setSelection({ key: listKey, ids })
  const rowIds = (data?.items ?? []).map((r) => r.variant?.id).filter((id): id is string => !!id)
  const allSelected = rowIds.length > 0 && rowIds.every((id) => selected.includes(id))

  return (
    <div className="flex flex-col gap-6">
      <Header exportMenu={<ExportMenu list="stock" title={t('inventory.export.stock')} query={filters} disabled={!data?.items.length} />} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center gap-3">
          <PageItem id="search">
            {(words) => (
              <div className="relative w-full max-w-sm">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input aria-label={words(t('inventory.stock.search'))} placeholder={words(t('inventory.stock.searchPlaceholder'))} className="pl-8" value={list.values.q} onChange={(e) => list.set({ q: e.target.value })} />
              </div>
            )}
          </PageItem>
          <PageItem id="store">
            <div className="w-56">
              <StoreSelect value={storeId} onChange={setStoreId} placeholder={t('inventory.allStores')} aria-label={t('inventory.filterStore')} />
            </div>
          </PageItem>
          {storeId && <PageItem id="location"><LocationFilter storeId={storeId} value={location} onChange={(v) => list.set({ location_id: v })} /></PageItem>}
          {storeId && <PageItem id="clear_store">{(words) => <Button variant="ghost" size="sm" onClick={() => setStoreId(null)}>{words(t('inventory.stock.clearStore'))}</Button>}</PageItem>}
          <PageItem id="low_only">
            {(words) => (
              <div className="flex items-center gap-2">
                <Switch id="low-only" checked={lowOnly} onCheckedChange={(v) => list.set({ low_stock: v ? '1' : '' })} />
                <Label htmlFor="low-only" className="font-normal">{words(t('inventory.stock.lowOnly'))}</Label>
              </div>
            )}
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {storeId && canLocate && selected.length > 0 && <SetLocationBar storeId={storeId} variantIds={selected} onDone={() => setSelected([])} />}

        {isPending ? (
          <LoadingState rows={6} label={t('inventory.stock.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={lowOnly ? t('inventory.stock.emptyLow') : t('inventory.stock.empty')} description={lowOnly ? undefined : t('inventory.stock.emptyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    {canLocate && (
                      <TableHead column="select" className="w-10">
                        <Checkbox aria-label={t('inventory.stock.selectAll')} checked={allSelected ? true : selected.length > 0 ? 'indeterminate' : false} onCheckedChange={(on) => setSelected(on === true ? rowIds : [])} />
                      </TableHead>
                    )}
                    <TableHead column="product">{t('inventory.col.product')}</TableHead>
                    <TableHead column="store">{t('inventory.col.store')}</TableHead>
                    <TableHead column="location">{t('inventory.col.location')}</TableHead>
                    <TableHead column="on_hand" className="text-right">{t('inventory.col.onHand')}</TableHead>
                    <TableHead column="reorder_at" className="hidden text-right md:table-cell">{t('inventory.col.reorderAt')}</TableHead>
                    <TableHead column="value" className="hidden text-right lg:table-cell">{t('inventory.col.value')}</TableHead>
                    <TableHead column="history" className="w-10"><span className="sr-only">{t('inventory.stock.historyColumn')}</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((row) => (
                    <TableRow key={`${row.store?.id}-${row.variant?.id}`}>
                      {canLocate && (
                        <TableCell column="select">
                          {row.variant && (
                            <Checkbox
                              aria-label={t('inventory.stock.select', { name: variantLabel(row.variant) })}
                              checked={selected.includes(row.variant.id)}
                              onCheckedChange={(on) => setSelected(on === true ? [...selected, row.variant!.id] : selected.filter((id) => id !== row.variant!.id))}
                            />
                          )}
                        </TableCell>
                      )}
                      <TableCell column="product">
                        <div className="font-medium">{variantLabel(row.variant)}</div>
                        <div className="font-mono text-xs text-muted-foreground">{row.variant?.sku}</div>
                      </TableCell>
                      <TableCell column="store" className="text-sm">{row.store?.name}<div className="text-xs text-muted-foreground">{row.store?.branch_name}</div></TableCell>
                      <TableCell column="location" className="font-mono text-sm">{row.location ?? <span className="font-sans text-xs text-muted-foreground">{t('inventory.noLocation')}</span>}</TableCell>
                      <TableCell column="on_hand" className="text-right font-mono">
                        {trimDecimal(row.quantity)} {row.variant?.unit_code}
                        {row.is_low && <Badge variant="warning" className="ml-2">{t('inventory.stock.low')}</Badge>}
                      </TableCell>
                      <TableCell column="reorder_at" className="hidden text-right font-mono text-muted-foreground md:table-cell">{compareDecimal(row.reorder_level, '0') > 0 ? trimDecimal(row.reorder_level) : '—'}</TableCell>
                      <TableCell column="value" className="hidden text-right font-mono lg:table-cell">{row.value === null ? '—' : money(row.value, currency)}</TableCell>
                      <TableCell column="history">
                        {row.variant && row.store && (
                          <Button asChild variant="ghost" size="icon-sm" title={t('inventory.stock.history', { name: variantLabel(row.variant) })}>
                            <Link to={`/inventory/movements?variant_id=${row.variant.id}&store_id=${row.store.id}`} aria-label={t('inventory.stock.history', { name: variantLabel(row.variant) })}><HistoryIcon /></Link>
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={list.setPage} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

export function BatchesPage() {
  const { t } = useI18n()
  const [days, setDays] = useState('')
  const filters = { expiring_within_days: days === '' ? undefined : Number(days) }
  const { data, error, isPending, refetch } = useBatchesQuery(filters)

  return (
    <div className="flex flex-col gap-6">
      <Header exportMenu={<ExportMenu list="batches" title={t('inventory.export.batches')} query={filters} disabled={!data?.length} />} />
      <PagePart id="filters">
        <PageItems className="flex items-end gap-3">
          <PageItem id="expiring_within">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="expiring">{words(t('inventory.batches.expiringWithin'))}</Label>
                <Input id="expiring" inputMode="numeric" className="w-40" placeholder={t('inventory.batches.any')} value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
              </div>
            )}
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('inventory.batches.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.length === 0 ? (
          <EmptyState title={t('inventory.batches.empty')} description={t('inventory.batches.emptyHint')} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead column="product">{t('inventory.col.product')}</TableHead>
                  <TableHead column="batch">{t('inventory.col.batch')}</TableHead>
                  <TableHead column="expires">{t('inventory.col.expires')}</TableHead>
                  <TableHead column="store">{t('inventory.col.store')}</TableHead>
                  <TableHead column="quantity" className="text-right">{t('inventory.col.quantity')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((row) => (
                  <TableRow key={`${row.store?.id}-${row.batch.id}`}>
                    <TableCell column="product" className="font-medium">{variantLabel(row.variant)}</TableCell>
                    <TableCell column="batch" className="font-mono text-sm"><BatchLink id={row.batch.id}>{row.batch.batch_number}</BatchLink></TableCell>
                    <TableCell column="expires">
                      {row.batch.expires_on ?? '—'}
                      {row.is_expired && <Badge variant="destructive" className="ml-2">{t('inventory.expired')}</Badge>}
                    </TableCell>
                    <TableCell column="store" className="text-sm">{row.store?.name}</TableCell>
                    <TableCell column="quantity" className="text-right font-mono">{trimDecimal(row.quantity)} {row.variant?.unit_code}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>
    </div>
  )
}

/** The document behind a movement links to its page when it has one (SC9: kit assemblies). */
function ReferenceLink({ type, id, children }: { type: string; id: string; children: ReactNode }) {
  const to = serialReferencePath(type, id)
  return to ? <Link to={to} className="underline-offset-4 hover:underline">{children}</Link> : <>{children}</>
}

const MOVEMENT_TYPES = Object.keys(MOVEMENT_LABELS) as MovementType[]

/** The product filter shows a name; one opened from a link only knows the id, so the rows name it. */
const productOption = (id: string, ref: VariantRef | null | undefined, fallback: string): VariantOption => ({
  id, label: ref ? variantLabel(ref) : fallback, sku: ref?.sku ?? '', unit_code: ref?.unit_code ?? null,
  allow_decimal: false, track_stock: true, track_batches: false, tax_rate: null,
})

export function MovementsPage() {
  const { t, money, dateTime } = useI18n()
  const me = useAuth()
  // UX-IN-03: product, store, type and dates (the server's filters) in the URL, with the page.
  const filters = useListFilters(['variant_id', 'store_id', 'type', 'from', 'to'] as const)
  const { variant_id: variantId, store_id: storeId, type, from, to } = filters.values
  const { data, error, isPending, refetch } = useMovementsQuery({ page: filters.page, ...filters.query })
  const [picked, setPicked] = useState<VariantOption | null>(null)
  const product = !variantId ? null : picked?.id === variantId ? picked
    : productOption(variantId, data?.items.find((m) => m.variant?.id === variantId)?.variant, t('inventory.movements.chosenProduct'))

  return (
    <div className="flex flex-col gap-6">
      <Header exportMenu={<ExportMenu list="movements" title={t('inventory.export.movements')} query={filters.query} disabled={!data?.items.length} />} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center gap-3">
          <PageItem id="product">
            <div className="flex w-full items-center gap-1 sm:w-72">
              <VariantPicker value={product} onChange={(option) => { setPicked(option); filters.set({ variant_id: option.id }) }} aria-label={t('inventory.col.product')} />
              {variantId && (
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('inventory.movements.allProducts')} title={t('inventory.movements.allProducts')} onClick={() => filters.set({ variant_id: '' })}>
                  <XIcon />
                </Button>
              )}
            </div>
          </PageItem>
          <PageItem id="store">
            <div className="w-56">
              <StoreSelect value={storeId || null} onChange={(id) => filters.set({ store_id: id })} placeholder={t('inventory.allStores')} aria-label={t('inventory.filterStore')} />
            </div>
          </PageItem>
          {storeId && <PageItem id="clear_store">{(words) => <Button variant="ghost" size="sm" onClick={() => filters.set({ store_id: '' })}>{words(t('inventory.stock.clearStore'))}</Button>}</PageItem>}
          <PageItem id="type">
            <Select value={type || 'all'} onValueChange={(v) => filters.set({ type: v === 'all' ? '' : v })}>
              <SelectTrigger className="w-48" aria-label={t('inventory.col.type')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('inventory.movements.allTypes')}</SelectItem>
                {MOVEMENT_TYPES.map((m) => <SelectItem key={m} value={m}>{enumLabel(t, 'inventory.movement', m, MOVEMENT_LABELS[m])}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="from">
            <Input type="date" className="w-40" aria-label={t('inventory.movements.from')} value={from} max={to || undefined} onChange={(e) => filters.set({ from: e.target.value })} />
          </PageItem>
          <PageItem id="to">
            <Input type="date" className="w-40" aria-label={t('inventory.movements.to')} value={to} min={from || undefined} onChange={(e) => filters.set({ to: e.target.value })} />
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={6} label={t('inventory.movements.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filters.filtered
            ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={filters.clear}>{t('purchasing.filter.clear')}</Button>} />
            : <EmptyState title={t('inventory.movements.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="when">{t('inventory.col.when')}</TableHead>
                    <TableHead column="type">{t('inventory.col.type')}</TableHead>
                    <TableHead column="product">{t('inventory.col.product')}</TableHead>
                    <TableHead column="store" className="hidden md:table-cell">{t('inventory.col.store')}</TableHead>
                    <TableHead column="change" className="text-right">{t('inventory.col.change')}</TableHead>
                    <TableHead column="balance" className="hidden text-right sm:table-cell">{t('inventory.col.balance')}</TableHead>
                    <TableHead column="document" className="hidden lg:table-cell">{t('inventory.col.document')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell column="when" className="text-sm whitespace-nowrap">{dateTime(m.created_at)}</TableCell>
                      <TableCell column="type"><Badge variant="outline">{enumLabel(t, 'inventory.movement', m.type, MOVEMENT_LABELS[m.type])}</Badge></TableCell>
                      <TableCell column="product" className="text-sm">{variantLabel(m.variant)}{m.batch && <BatchLink id={m.batch.id} className="ml-1 font-mono text-xs text-muted-foreground">#{m.batch.batch_number}</BatchLink>}</TableCell>
                      <TableCell column="store" className="hidden text-sm md:table-cell">{m.store?.name}</TableCell>
                      <TableCell column="change" className={`text-right font-mono ${m.quantity.startsWith('-') ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {m.quantity.startsWith('-') ? '' : '+'}{trimDecimal(m.quantity)}
                      </TableCell>
                      <TableCell column="balance" className="hidden text-right font-mono sm:table-cell">{trimDecimal(m.balance_after)}</TableCell>
                      <TableCell column="document" className="hidden font-mono text-xs lg:table-cell">
                        <ReferenceLink type={m.reference.type} id={m.reference.id}>{m.reference.number ?? m.reference.type}</ReferenceLink>
                        {m.unit_cost && ` @ ${money(m.unit_cost, me.organization?.base_currency, 2)}`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={filters.setPage} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

const LONG_DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }

/** "2026-11-30" → "30 Nov 2026" (Bangla: the month in Bangla, Latin digits). */
const longDate = (iso: string, i18n: I18n) => (i18n.locale === 'en' ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', LONG_DATE) : i18n.date(`${iso}T00:00:00Z`, LONG_DATE))

/**
 * ST2d: stock value per store (weighted average cost), now or at the end of a past day in the
 * organization's timezone — e.g. the month-end value after later movements.
 */
export function ValuationPage() {
  const i18n = useI18n()
  const { t, money } = i18n
  const me = useAuth()
  const today = todayIn(me.organization?.timezone)
  const [asOf, setAsOf] = useState(today)
  const valid = DATE.test(asOf) && asOf <= today
  // Today is the live value (no as_of), exactly as before ST2d.
  const filters = { as_of: valid && asOf !== today ? asOf : undefined }
  const { data, error, isPending, refetch } = useValuationQuery(filters)
  const rows = data?.stores ?? []
  const currency = me.organization?.base_currency
  // The day the shown figures are for (the previous figures stay visible while a new day loads).
  const shown = (data && 'as_of' in data ? data.as_of : filters.as_of) ?? today

  return (
    <div className="flex flex-col gap-6">
      <Header exportMenu={<ExportMenu list="valuation" title={t('inventory.export.valuation')} query={filters} disabled={!rows.length} />} />
      <PagePart id="filters">
        <PageItem id="as_of">
          {(words) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="as-of">{words(t('inventory.valuation.asOf'))}</Label>
              <Input id="as-of" type="date" className="w-44" max={today} value={asOf} aria-invalid={!valid || undefined} onChange={(e) => setAsOf(e.target.value)} />
              {!valid && <p className="text-xs text-destructive">{t('inventory.valuation.invalid')}</p>}
            </div>
          )}
        </PageItem>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={4} label={t('inventory.valuation.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title={t('inventory.valuation.empty')} description={t('inventory.valuation.emptyHint', { date: longDate(shown, i18n) })} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('inventory.valuation.table')}>
              <caption className="px-3 py-2 text-left text-sm font-medium">{t('inventory.valuation.caption', { date: longDate(shown, i18n) })}</caption>
              <TableHeader>
                <TableRow>
                  <TableHead column="store">{t('inventory.col.store')}</TableHead>
                  <TableHead column="products" className="text-right">{t('inventory.col.products')}</TableHead>
                  <TableHead column="value" className="text-right">{t('inventory.col.value')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, i) => (
                  <TableRow key={row.store?.id ?? i}>
                    <TableCell column="store" className="text-sm">{row.store?.name ?? '—'}<div className="text-xs text-muted-foreground">{row.store?.branch_name}</div></TableCell>
                    <TableCell column="products" className="text-right font-mono">{row.products}</TableCell>
                    <TableCell column="value" className="text-right font-mono">{money(row.value, currency)}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="font-medium">
                  <TableCell column="store">{t('inventory.total')}</TableCell>
                  <TableCell column="products" />
                  <TableCell column="value" className="text-right font-mono" data-testid="valuation-total">{money(data?.total ?? '0', currency)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>
    </div>
  )
}
