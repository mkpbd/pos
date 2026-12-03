import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { PlusIcon, SearchIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { ImportButton } from '@/features/imports/components/import-button'
import { useBatchesQuery, useMovementsQuery, useStockQuery, useValuationQuery, MOVEMENT_LABELS, serialReferencePath, variantLabel } from '@/features/inventory/api'
import { BatchLink } from '@/features/inventory/components/batch-link'
import { LocationFilter, SetLocationBar } from '@/features/inventory/components/stock-locations'
import { locationQuery, type LocationFilterValue } from '@/features/inventory/locations-api'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { todayIn } from '@/features/cod-remittances/remittances'
import { enumLabel } from '@/i18n/labels'
import { useI18n, type I18n } from '@/i18n/use-i18n'
import { compareDecimal, trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'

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
            {exportMenu}
            <ImportButton type="opening_stock" label={t('inventory.importOpening')} />
            {can('inventory.transfer') && <Button asChild variant="outline"><Link to="/inventory/transfers/new">{t('inventory.newTransfer')}</Link></Button>}
            {can('inventory.adjust') && <Button asChild><Link to="/inventory/adjustments/new"><PlusIcon data-icon="inline-start" /> {t('inventory.newAdjustment')}</Link></Button>}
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
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [params] = useSearchParams()
  const [storeId, setStoreIdState] = useState<string | null>(params.get('store_id'))
  const [lowOnly, setLowOnly] = useState(params.get('low_stock') === '1')
  // SC7: locations belong to one store, so the location filter and bulk "Set location" need one.
  const [location, setLocation] = useState<LocationFilterValue>(params.get('location_id') ?? '')
  const setStoreId = (id: string | null) => { setStoreIdState(id); setLocation('') }
  const term = useDebouncedValue(search)
  const filters = { search: term || undefined, store_id: storeId ?? undefined, low_stock: lowOnly ? 1 : undefined, ...(storeId ? locationQuery(location) : {}) }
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
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label={t('inventory.stock.search')} placeholder={t('inventory.stock.searchPlaceholder')} className="pl-8" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        </div>
        <div className="w-56">
          <StoreSelect value={storeId} onChange={(id) => { setStoreId(id); setPage(1) }} placeholder={t('inventory.allStores')} aria-label={t('inventory.filterStore')} />
        </div>
        {storeId && <LocationFilter storeId={storeId} value={location} onChange={(v) => { setLocation(v); setPage(1) }} />}
        {storeId && <Button variant="ghost" size="sm" onClick={() => setStoreId(null)}>{t('inventory.stock.clearStore')}</Button>}
        <div className="flex items-center gap-2">
          <Switch id="low-only" checked={lowOnly} onCheckedChange={(v) => { setLowOnly(v); setPage(1) }} />
          <Label htmlFor="low-only" className="font-normal">{t('inventory.stock.lowOnly')}</Label>
        </div>
      </div>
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
                    <TableHead className="w-10">
                      <Checkbox aria-label={t('inventory.stock.selectAll')} checked={allSelected ? true : selected.length > 0 ? 'indeterminate' : false} onCheckedChange={(on) => setSelected(on === true ? rowIds : [])} />
                    </TableHead>
                  )}
                  <TableHead>{t('inventory.col.product')}</TableHead>
                  <TableHead>{t('inventory.col.store')}</TableHead>
                  <TableHead>{t('inventory.col.location')}</TableHead>
                  <TableHead className="text-right">{t('inventory.col.onHand')}</TableHead>
                  <TableHead className="hidden text-right md:table-cell">{t('inventory.col.reorderAt')}</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">{t('inventory.col.value')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((row) => (
                  <TableRow key={`${row.store?.id}-${row.variant?.id}`}>
                    {canLocate && (
                      <TableCell>
                        {row.variant && (
                          <Checkbox
                            aria-label={t('inventory.stock.select', { name: variantLabel(row.variant) })}
                            checked={selected.includes(row.variant.id)}
                            onCheckedChange={(on) => setSelected(on === true ? [...selected, row.variant!.id] : selected.filter((id) => id !== row.variant!.id))}
                          />
                        )}
                      </TableCell>
                    )}
                    <TableCell>
                      <div className="font-medium">{variantLabel(row.variant)}</div>
                      <div className="font-mono text-xs text-muted-foreground">{row.variant?.sku}</div>
                    </TableCell>
                    <TableCell className="text-sm">{row.store?.name}<div className="text-xs text-muted-foreground">{row.store?.branch_name}</div></TableCell>
                    <TableCell className="font-mono text-sm">{row.location ?? <span className="font-sans text-xs text-muted-foreground">{t('inventory.noLocation')}</span>}</TableCell>
                    <TableCell className="text-right font-mono">
                      {trimDecimal(row.quantity)} {row.variant?.unit_code}
                      {row.is_low && <Badge variant="warning" className="ml-2">{t('inventory.stock.low')}</Badge>}
                    </TableCell>
                    <TableCell className="hidden text-right font-mono text-muted-foreground md:table-cell">{compareDecimal(row.reorder_level, '0') > 0 ? trimDecimal(row.reorder_level) : '—'}</TableCell>
                    <TableCell className="hidden text-right font-mono lg:table-cell">{row.value === null ? '—' : money(row.value, currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}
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
      <div className="flex items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="expiring">{t('inventory.batches.expiringWithin')}</Label>
          <Input id="expiring" inputMode="numeric" className="w-40" placeholder={t('inventory.batches.any')} value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
        </div>
      </div>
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
                <TableHead>{t('inventory.col.product')}</TableHead>
                <TableHead>{t('inventory.col.batch')}</TableHead>
                <TableHead>{t('inventory.col.expires')}</TableHead>
                <TableHead>{t('inventory.col.store')}</TableHead>
                <TableHead className="text-right">{t('inventory.col.quantity')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((row) => (
                <TableRow key={`${row.store?.id}-${row.batch.id}`}>
                  <TableCell className="font-medium">{variantLabel(row.variant)}</TableCell>
                  <TableCell className="font-mono text-sm"><BatchLink id={row.batch.id}>{row.batch.batch_number}</BatchLink></TableCell>
                  <TableCell>
                    {row.batch.expires_on ?? '—'}
                    {row.is_expired && <Badge variant="destructive" className="ml-2">{t('inventory.expired')}</Badge>}
                  </TableCell>
                  <TableCell className="text-sm">{row.store?.name}</TableCell>
                  <TableCell className="text-right font-mono">{trimDecimal(row.quantity)} {row.variant?.unit_code}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

/** The document behind a movement links to its page when it has one (SC9: kit assemblies). */
function ReferenceLink({ type, id, children }: { type: string; id: string; children: ReactNode }) {
  const to = serialReferencePath(type, id)
  return to ? <Link to={to} className="underline-offset-4 hover:underline">{children}</Link> : <>{children}</>
}

export function MovementsPage() {
  const { t, money, dateTime } = useI18n()
  const me = useAuth()
  const [page, setPage] = useState(1)
  const { data, error, isPending, refetch } = useMovementsQuery({ page })

  return (
    <div className="flex flex-col gap-6">
      <Header exportMenu={<ExportMenu list="movements" title={t('inventory.export.movements')} disabled={!data?.items.length} />} />
      {isPending ? (
        <LoadingState rows={6} label={t('inventory.movements.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title={t('inventory.movements.empty')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.col.when')}</TableHead>
                  <TableHead>{t('inventory.col.type')}</TableHead>
                  <TableHead>{t('inventory.col.product')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('inventory.col.store')}</TableHead>
                  <TableHead className="text-right">{t('inventory.col.change')}</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">{t('inventory.col.balance')}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t('inventory.col.document')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="text-sm whitespace-nowrap">{dateTime(m.created_at)}</TableCell>
                    <TableCell><Badge variant="outline">{enumLabel(t, 'inventory.movement', m.type, MOVEMENT_LABELS[m.type])}</Badge></TableCell>
                    <TableCell className="text-sm">{variantLabel(m.variant)}{m.batch && <BatchLink id={m.batch.id} className="ml-1 font-mono text-xs text-muted-foreground">#{m.batch.batch_number}</BatchLink>}</TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{m.store?.name}</TableCell>
                    <TableCell className={`text-right font-mono ${m.quantity.startsWith('-') ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {m.quantity.startsWith('-') ? '' : '+'}{trimDecimal(m.quantity)}
                    </TableCell>
                    <TableCell className="hidden text-right font-mono sm:table-cell">{trimDecimal(m.balance_after)}</TableCell>
                    <TableCell className="hidden font-mono text-xs lg:table-cell">
                      <ReferenceLink type={m.reference.type} id={m.reference.id}>{m.reference.number ?? m.reference.type}</ReferenceLink>
                      {m.unit_cost && ` @ ${money(m.unit_cost, me.organization?.base_currency, 2)}`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}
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
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="as-of">{t('inventory.valuation.asOf')}</Label>
        <Input id="as-of" type="date" className="w-44" max={today} value={asOf} aria-invalid={!valid || undefined} onChange={(e) => setAsOf(e.target.value)} />
        {!valid && <p className="text-xs text-destructive">{t('inventory.valuation.invalid')}</p>}
      </div>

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
                <TableHead>{t('inventory.col.store')}</TableHead>
                <TableHead className="text-right">{t('inventory.col.products')}</TableHead>
                <TableHead className="text-right">{t('inventory.col.value')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, i) => (
                <TableRow key={row.store?.id ?? i}>
                  <TableCell className="text-sm">{row.store?.name ?? '—'}<div className="text-xs text-muted-foreground">{row.store?.branch_name}</div></TableCell>
                  <TableCell className="text-right font-mono">{row.products}</TableCell>
                  <TableCell className="text-right font-mono">{money(row.value, currency)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-medium">
                <TableCell>{t('inventory.total')}</TableCell>
                <TableCell />
                <TableCell className="text-right font-mono" data-testid="valuation-total">{money(data?.total ?? '0', currency)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
