import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { BanknoteIcon, MegaphoneIcon, PlusIcon, PrinterIcon, SearchIcon, SlidersHorizontalIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { useCouriersQuery, useDistrictsQuery } from '@/features/shipping/api'
import { bookableCouriers, sortCouriers } from '@/features/shipping/shipping'
import { useBulkProcessMutation, useNewestOrderQuery, useWebOrdersQuery, WEB_ORDER_SORTS, type BulkReasonAction, type BulkResult, type CourierBookingResult, type QuickStep, type WebOrderRow, type WebOrderSort, type WebOrderSource, type WebPaymentMethod } from '@/features/web-orders/api'
import {
  boardTabCount,
  boardTabLabel,
  bulkErrorLabel,
  bulkStepIds,
  bulkSummary,
  DATE_PRESETS,
  datePresetRange,
  filtersFromSearchParams,
  filtersToSearchParams,
  formatDateTime,
  hasFilters,
  matchingDatePreset,
  ORDER_SOURCES,
  PAGE_SIZE,
  PAGE_SIZES,
  type DatePreset,
  type PageSize,
  WEB_PAYMENT_METHODS,
  paymentBadge,
  paymentMethodLabel,
  printPath,
  statusBadge,
  toListParams,
  type BoardTab,
  type WebOrderFilters,
  visibleBoardTabs,
} from '@/features/web-orders/orders'
import { BulkConfirmDialog, BulkConfirmResultDialog } from '@/features/web-orders/components/bulk-confirm'
import { CourierPickupDialog, CourierPickupResultDialog } from '@/features/web-orders/components/courier-pickup'
import { BulkActionsMenu, ChangeResultDialog, DeleteOrderDialog, OrderRowMenu, ReasonDialog, type BulkStep } from '@/features/web-orders/components/order-changes'
import { QuickStepDialog, QuickStepResultDialog, RowQuickSteps, toastQuickResult } from '@/features/web-orders/components/quick-steps'
import { NewItemsBar } from '@/features/web-orders/components/new-items-bar'
import { OrderQuickView } from '@/features/web-orders/components/order-quick-view'
import { PickListButton } from '@/features/web-orders/components/pick-list'
import { RiskIndicator } from '@/features/web-orders/components/risk-indicator'
import { staffSourceLabel } from '@/features/web-orders/order-entry'
import { usePageShortcuts } from '@/features/web-orders/order-shortcuts'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'

const ALL = 'all'
const CUSTOM = 'custom'

/** WO3: the new-orders bar; the check starts once the list itself has loaded. */
function NewOrdersBar({ shownIds, ready, onShow }: { shownIds: string[]; ready: boolean; onShow: () => void }) {
  const t = useT()
  const newest = useNewestOrderQuery(ready)
  return <NewItemsBar latest={newest.data} shownIds={shownIds} label={(count) => (count === 1 ? t('webOrders.list.newOrder') : t('webOrders.list.newOrders', { count }))} onShow={onShow} />
}

/**
 * A phone row: number and status, then customer and total, then date and payment.
 * The ::before and ::after are the line breaks between them.
 */
const ROW =
  "max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-1.5 max-md:p-3 max-md:before:order-1 max-md:before:w-full max-md:before:content-[''] max-md:after:order-3 max-md:after:w-full max-md:after:content-['']"

/** Campaign-page orders and campaign-credited orders say so under the order number (P2a). */
function OrderOriginLine({ order }: { order: WebOrderRow }) {
  const t = useT()
  const staff = staffSourceLabel(order)
  if (order.source !== 'landing_page' && !order.campaign && !staff) return null
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs" data-testid={`order-origin-${order.id}`}>
      {order.source === 'landing_page' && <Badge variant="soft">{t('webOrders.source.landing_page')}</Badge>}
      {staff && <Badge variant="outline">{staff}</Badge>}
      {order.campaign && <span className="text-muted-foreground"><span className="sr-only">{t('webOrders.board.campaign')} </span><MegaphoneIcon className="mr-0.5 inline size-3" aria-hidden />{order.campaign.name}</span>}
    </div>
  )
}

/** Per-order outcome of "Mark processing"; refused orders say why. */
function BulkResultDialog({ results, onClose }: { results: BulkResult[]; onClose: () => void }) {
  const t = useT()
  const refused = results.filter((r) => !r.ok)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('webOrders.board.markProcessing')}</DialogTitle>
          <DialogDescription>{bulkSummary(results)}</DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto text-sm" aria-label={t('webOrders.bulk.results')}>
          {results.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
              {r.number ? <Link to={`/web-orders/${r.id}`} className="font-mono underline-offset-4 hover:underline">{r.number}</Link> : <span className="text-muted-foreground">{t('webOrders.bulk.unknownOrder')}</span>}
              {r.ok ? <Badge variant="success">{t('webOrders.status.processing')}</Badge> : <span className="text-destructive">{t('webOrders.bulk.notChanged', { reason: bulkErrorLabel(r.error_code, r.message) })}</span>}
            </li>
          ))}
        </ul>
        {refused.length > 0 && <p className="text-sm text-muted-foreground">{t('webOrders.bulk.onlyConfirmed')}</p>}
        <DialogFooter>
          <Button onClick={onClose}>{t('common.done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** /web-orders — the fulfilment board: status tabs with counts, filters in the URL and bulk actions on a page of orders. */
export function WebOrdersPage() {
  const { t, money } = useI18n()
  const me = useAuth()
  const can = useCan()
  const navigate = useNavigate()
  const timeZone = me.organization?.timezone
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = filtersFromSearchParams(searchParams)
  // The box is local so typing stays smooth; the address follows once typing stops, so Back finds the same list.
  const [search, setSearch] = useState(filters.search)
  const typed = useDebouncedValue(search).trim()
  const term = filters.search
  // The address changed by itself (menu link, "orders with this number"): the box follows it.
  const [seenTerm, setSeenTerm] = useState(term)
  if (seenTerm !== term) {
    setSeenTerm(term)
    if (term !== typed) setSearch(term)
  }
  useEffect(() => {
    if (typed === search.trim() && typed !== term) update({ search: typed })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, search])
  const [showFilters, setShowFilters] = useState(false)
  const params = toListParams(filters, term)
  const { data, error, isPending, refetch } = useWebOrdersQuery(params)
  const couriers = useCouriersQuery()
  const districts = useDistrictsQuery()
  const bulk = useBulkProcessMutation()
  const idempotency = useIdempotencyKey()
  const [results, setResults] = useState<BulkResult[] | null>(null)
  const [confirmResults, setConfirmResults] = useState<BulkResult[] | null>(null)
  // SHIP1: the last pickup request's outcome, per order.
  const [pickupResults, setPickupResults] = useState<{ courier: string; results: CourierBookingResult[] } | null>(null)
  // WO1: the bulk cancel / back to pending asked for (with its reason) and its outcome.
  const [asking, setAsking] = useState<BulkReasonAction | null>(null)
  const [changeResults, setChangeResults] = useState<{ action: BulkReasonAction; results: BulkResult[] } | null>(null)
  // WO2: the bulk step whose dialog is open, and the order shown in the quick view.
  const [bulkStep, setBulkStep] = useState<'confirm' | 'pickup' | null>(null)
  const [quickView, setQuickView] = useState<string | null>(null)
  // WO4: a one-click step asked for (the selected orders, or one row's button) and its outcome.
  const [quick, setQuick] = useState<{ step: QuickStep; orders: { id: string; number: string }[]; row: boolean } | null>(null)
  const [quickResults, setQuickResults] = useState<{ step: QuickStep; results: BulkResult[] } | null>(null)
  const [deletingRow, setDeletingRow] = useState<{ id: string; number: string } | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  // Selection belongs to one page of one list: changing the tab, a filter or the page starts over.
  const listKey = JSON.stringify(params)
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: listKey, ids: [] })
  const selected = selection.key === listKey ? selection.ids : []
  const setSelected = (ids: string[]) => setSelection({ key: listKey, ids })
  // WO3: the row J / K moved to; it belongs to one page of one list, like the selection.
  const [focus, setFocus] = useState<{ key: string; index: number }>({ key: listKey, index: -1 })
  const focused = focus.key === listKey ? focus.index : -1

  const update = (patch: Partial<WebOrderFilters>) =>
    setSearchParams(filtersToSearchParams({ ...filters, search: search.trim(), page: 1, ...patch }), { replace: true })
  const filtered = hasFilters(filters, term)
  const activeFilters = [filters.paymentMethod, filters.courierId, filters.districtId, filters.source, filters.from, filters.to].filter(Boolean).length
  const rows = data?.items ?? []
  /** What the order page needs to come back to this list, and (WO3) to step to the previous / next order. */
  const listState = { orderList: searchParams.size ? `?${searchParams.toString()}` : '', orderIds: rows.map((r) => r.id) }
  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id))
  const someSelected = selected.length > 0 && !allSelected
  const canManage = can('web_orders.manage')

  const toggle = (row: WebOrderRow, on: boolean) => setSelected(on ? [...selected, row.id] : selected.filter((id) => id !== row.id))

  const markProcessing = (ids: string[]) => {
    if (bulk.isPending || ids.length === 0) return
    const orderIds = [...ids]
    bulk.mutate(
      { orderIds, idempotencyKey: idempotency.keyFor({ orderIds }) },
      {
        onSuccess: (res) => {
          idempotency.settle()
          setResults(res)
          setSelected(selected.filter((id) => !res.some((r) => r.id === id && r.ok)))
        },
        onError: (e) => {
          idempotency.settle(e)
          toast.error(errorMessage(e))
          if (isRetryable(e)) toast.message(t('webOrders.retrySafely'))
        },
      },
    )
  }

  const stepIds = bulkStepIds(selected, rows)
  const askingIds = asking === 'cancel' ? stepIds.cancel : stepIds.back_to_pending
  const dropDone = (res: BulkResult[]) => setSelected(selected.filter((id) => !res.some((r) => r.id === id && r.ok)))
  const runStep = (step: BulkStep) => {
    if (step === 'process') markProcessing(stepIds.process)
    else if (step === 'back_to_pending') setAsking('back-to-pending')
    else if (step === 'cancel') setAsking('cancel')
    else if (step === 'ship' || step === 'deliver' || step === 'deliver_direct' || step === 'delete') {
      setQuick({ step, orders: rows.filter((r) => stepIds[step].includes(r.id)), row: false })
    } else setBulkStep(step)
  }
  const runRowStep = (row: WebOrderRow, step: QuickStep) => {
    if (step === 'delete') setDeletingRow(row)
    else setQuick({ step, orders: [row], row: true })
  }

  // WO3: / search, J / K move through the rows, X selects, Enter opens, Q quick view.
  const moveTo = (index: number) => {
    if (rows.length === 0) return
    const next = Math.min(rows.length - 1, Math.max(0, index))
    setFocus({ key: listKey, index: next })
    document.querySelector<HTMLElement>(`[data-row-id="${rows[next]!.id}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }
  usePageShortcuts((key, e) => {
    const row = focused >= 0 ? rows[focused] : undefined
    if (key === '/') {
      e.preventDefault()
      searchRef.current?.focus()
    } else if (key === 'j') moveTo(focused + 1)
    else if (key === 'k') moveTo(focused < 0 ? 0 : focused - 1)
    else if (key === 'x' && row) toggle(row, !selected.includes(row.id))
    else if (key === 'Enter' && row) {
      // Enter on a link or button does that link or button.
      if (e.target instanceof Element && e.target.closest('a, button')) return
      void navigate(`/web-orders/${row.id}`, { state: listState })
    } else if (key === 'q' && row) setQuickView(row.id)
  })

  const datePreset = matchingDatePreset(filters.from, filters.to, timeZone)
  const courierList = sortCouriers(couriers.data ?? [])
  const districtList = [...(districts.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('webOrders.board.title')}
        description={t('webOrders.board.description')}
        actions={
          <>
            {can('web_orders.create') && (
              <PageItem id="create">
                {(words) => <Button asChild><Link to="/web-orders/new" state={listState}><PlusIcon data-icon="inline-start" /> {words(t('webOrders.board.newOrder'))}</Link></Button>}
              </PageItem>
            )}
            <PageItem id="export"><ExportMenu list="webOrders" title={t('webOrders.board.title')} query={params} disabled={!data?.items.length} /></PageItem>
          </>
        }
      />

      <PagePart id="views">
        <div className="overflow-x-auto">
          <Tabs value={filters.tab} onValueChange={(v) => update({ tab: v as BoardTab })}>
            <TabsList aria-label={t('webOrders.board.statusTabs')}>
              {visibleBoardTabs(filters.tab, data?.statusCounts ?? null).map((tab) => {
                const count = boardTabCount(tab, data?.statusCounts ?? null)
                return (
                  <TabsTrigger key={tab} value={tab} className={cn('gap-1.5', count === 0 && filters.tab !== tab && 'opacity-60')}>
                    {boardTabLabel(tab)}
                    {count !== null && <span className="rounded-full bg-background/80 px-1.5 text-xs tabular-nums text-muted-foreground" data-testid={`count-${tab}`}>{count}</span>}
                  </TabsTrigger>
                )
              })}
            </TabsList>
          </Tabs>
        </div>
      </PagePart>

      <PagePart id="filters">
        <PageItems className="grid grid-cols-[1fr_auto] gap-2 sm:flex sm:flex-wrap sm:items-center">
          <PageItem id="search">
            {(words) => (
              <div className="relative min-w-0 sm:min-w-48 sm:flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  ref={searchRef}
                  aria-label={words(t('webOrders.board.search'))}
                  aria-keyshortcuts="/"
                  placeholder={words(t('webOrders.board.searchPlaceholder'))}
                  className="pl-8"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    // Escape leaves the box so the list keys work again.
                    if (e.key === 'Escape') e.currentTarget.blur()
                  }}
                />
              </div>
            )}
          </PageItem>
          <Button variant="outline" className="sm:hidden" aria-expanded={showFilters} aria-controls="order-filters" onClick={() => setShowFilters(!showFilters)}>
            <SlidersHorizontalIcon data-icon="inline-start" /> {t('webOrders.filter.show')}
            {activeFilters > 0 && <Badge variant="soft">{activeFilters}</Badge>}
          </Button>
          {/* Phones show the orders first; the filters open with the button. */}
          <PageItems id="order-filters" className={cn('col-span-2 grid grid-cols-2 gap-2 sm:contents', !showFilters && 'max-sm:hidden')}>
            <PageItem id="payment_method">
              <Select value={filters.paymentMethod ?? ALL} onValueChange={(v) => update({ paymentMethod: v === ALL ? null : (v as WebPaymentMethod) })}>
                <SelectTrigger className="w-full sm:w-44" aria-label={t('webOrders.filter.paymentMethod')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('webOrders.filter.allPaymentMethods')}</SelectItem>
                  {WEB_PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{paymentMethodLabel(m)}</SelectItem>)}
                </SelectContent>
              </Select>
            </PageItem>
            <PageItem id="courier">
              <Select value={filters.courierId ?? ALL} onValueChange={(v) => update({ courierId: v === ALL ? null : v })}>
                <SelectTrigger className="w-full sm:w-36" aria-label={t('webOrders.filter.courier')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('webOrders.filter.allCouriers')}</SelectItem>
                  {courierList.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}{!c.is_active && ` ${t('webOrders.filter.inactive')}`}</SelectItem>)}
                </SelectContent>
              </Select>
            </PageItem>
            <PageItem id="district">
              <Select value={filters.districtId ? String(filters.districtId) : ALL} onValueChange={(v) => update({ districtId: v === ALL ? null : Number(v) })}>
                <SelectTrigger className="w-full sm:w-36" aria-label={t('webOrders.filter.district')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('webOrders.filter.allDistricts')}</SelectItem>
                  {districtList.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </PageItem>
            <PageItem id="source">
              <Select value={filters.source ?? ALL} onValueChange={(v) => update({ source: v === ALL ? null : (v as WebOrderSource) })}>
                <SelectTrigger className="w-full sm:w-36" aria-label={t('webOrders.filter.source')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('webOrders.filter.allSources')}</SelectItem>
                  {ORDER_SOURCES.map((s) => <SelectItem key={s} value={s}>{t(`webOrders.filter.sourceOption.${s}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </PageItem>
            {/* WO3: date shortcuts in the organization's calendar; the dates below stay editable. */}
            <PageItem id="dates">
              <Select
                value={datePreset ?? (filters.from || filters.to ? CUSTOM : ALL)}
                onValueChange={(v) => {
                  if (v === ALL) update({ from: '', to: '' })
                  else if (v !== CUSTOM) update(datePresetRange(v as DatePreset, timeZone))
                }}
              >
                <SelectTrigger className="w-full sm:w-36" aria-label={t('webOrders.list.dates')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('webOrders.list.dateOption.any')}</SelectItem>
                  {DATE_PRESETS.map((p) => <SelectItem key={p} value={p}>{t(`webOrders.list.dateOption.${p}`)}</SelectItem>)}
                  {!datePreset && (filters.from || filters.to) && <SelectItem value={CUSTOM}>{t('webOrders.list.dateOption.custom')}</SelectItem>}
                </SelectContent>
              </Select>
            </PageItem>
            <PageItem id="sort">
              <Select value={filters.sort ?? '-placed_at'} onValueChange={(v) => update({ sort: v as WebOrderSort })}>
                <SelectTrigger className="w-full sm:w-40" aria-label={t('webOrders.list.sort')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {WEB_ORDER_SORTS.map((o) => <SelectItem key={o} value={o}>{t(`webOrders.list.sortOption.${o}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </PageItem>
            {/* The two dates stay together when the row wraps. */}
            <PageItem id="range">
              <div className="col-span-2 grid grid-cols-2 gap-2 sm:flex">
                <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                  <Label htmlFor="orders-from" className="text-xs font-normal whitespace-nowrap text-muted-foreground">{t('webOrders.filter.placedFrom')}</Label>
                  <Input id="orders-from" type="date" className="w-full sm:w-36" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
                </div>
                <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                  <Label htmlFor="orders-to" className="text-xs font-normal whitespace-nowrap text-muted-foreground">{t('webOrders.filter.to')}</Label>
                  <Input id="orders-to" type="date" className="w-full sm:w-36" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
                </div>
              </div>
            </PageItem>
          </PageItems>
          {filtered && (
            <PageItem id="clear">
              {(words) => (
                <Button
                  variant="ghost"
                  className="justify-self-start"
                  onClick={() => {
                    setSearch('')
                    setSearchParams(filtersToSearchParams({ ...filters, courierId: null, paymentMethod: null, districtId: null, source: null, search: '', from: '', to: '', page: 1 }), { replace: true })
                  }}
                >
                  <XIcon data-icon="inline-start" /> {words(t('webOrders.filter.clear'))}
                </Button>
              )}
            </PageItem>
          )}
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {filters.tab === 'cod_unremitted' && (
          <p className="-mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {t('webOrders.board.codHint')}
            {can('web_orders.remit') && (
              <Button asChild variant="link" size="sm" className="h-auto p-0">
                <Link to="/cod-remittances/new"><BanknoteIcon data-icon="inline-start" /> {t('webOrders.board.recordRemittance')}</Link>
              </Button>
            )}
          </p>
        )}

        <NewOrdersBar
          shownIds={rows.map((r) => r.id)}
          ready={!!data}
          onShow={() => {
            // The plain list, newest first, holds them; anything else (tab, filters, page, sort) could hide them.
            const plain = filters.tab === 'all' && !filtered && filters.page === 1 && !filters.sort
            if (plain) return void refetch()
            setSearch('')
            setSearchParams(filtersToSearchParams({ page: 1, tab: 'all', courierId: null, paymentMethod: null, districtId: null, search: '', from: '', to: '', perPage: filters.perPage }), { replace: true })
          }}
        />

        {selected.length > 0 && (
          <div role="toolbar" aria-label={t('webOrders.board.selectedOrders')} className="sticky top-topbar z-10 flex items-center gap-2 overflow-x-auto rounded-md border bg-card p-2 shadow-sm sm:flex-wrap">
            <span className="px-1 text-sm font-medium whitespace-nowrap" aria-live="polite">{t('webOrders.board.selected', { count: selected.length })}</span>
            {canManage && <BulkActionsMenu ids={stepIds} canPickup={bookableCouriers(couriers.data).length > 0} busy={bulk.isPending} onStep={runStep} />}
            <PickListButton orderIds={selected} canManage={canManage} />
            <Button size="sm" variant="outline" onClick={() => navigate(printPath(selected, 'packing_slip'))}><PrinterIcon data-icon="inline-start" /> {t('webOrders.board.printPackingSlips')}</Button>
            <Button size="sm" variant="outline" onClick={() => navigate(printPath(selected, 'invoice'))}><PrinterIcon data-icon="inline-start" /> {t('webOrders.board.printInvoices')}</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>{t('webOrders.board.clearSelection')}</Button>
          </div>
        )}

        {isPending ? (
          <LoadingState rows={6} label={t('webOrders.board.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={filtered || filters.tab !== 'all' ? t('webOrders.board.noMatch') : t('webOrders.board.empty')}
            description={filtered || filters.tab !== 'all' ? undefined : t('webOrders.board.emptyHint')}
          />
        ) : (
          <>
            <div className="overflow-hidden rounded-md border bg-card">
              <Table aria-label={t('webOrders.board.title')} className="max-md:block">
                <TableHeader className="max-md:block">
                  <TableRow className="max-md:flex max-md:items-center">
                    <TableHead column="select" className="w-10 max-md:flex max-md:items-center">
                      <Checkbox
                        aria-label={t('webOrders.board.selectPage')}
                        checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                        onCheckedChange={(v) => setSelected(v === true ? rows.map((r) => r.id) : [])}
                      />
                    </TableHead>
                    <TableHead column="order" className="max-md:flex max-md:items-center">{t('webOrders.col.order')}</TableHead>
                    <TableHead column="placed" className="max-md:hidden">{t('webOrders.col.placed')}</TableHead>
                    <TableHead column="customer" className="max-md:hidden">{t('webOrders.col.customer')}</TableHead>
                    <TableHead column="payment" className="max-md:hidden">{t('webOrders.col.payment')}</TableHead>
                    <TableHead column="total" className="text-right max-md:hidden">{t('webOrders.col.total')}</TableHead>
                    <TableHead column="status" className="max-md:hidden">{t('webOrders.col.status')}</TableHead>
                    <TableHead column="actions" className="w-10 max-md:hidden"><span className="sr-only">{t('webOrders.col.actions')}</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="max-md:block">
                  {rows.map((o) => {
                    const status = statusBadge(o.status, o.fulfilment)
                    const payment = paymentBadge(o.payment_status)
                    const isSelected = selected.includes(o.id)
                    const isFocused = rows[focused]?.id === o.id
                    return (
                      <TableRow key={o.id} className={cn(ROW, isFocused && 'outline-2 -outline-offset-2 outline-primary')} data-state={isSelected ? 'selected' : undefined} data-row-id={o.id} data-focused={isFocused || undefined} aria-current={isFocused || undefined}>
                        <TableCell column="select" className="max-md:p-0">
                          <Checkbox aria-label={t('webOrders.board.selectOrder', { number: o.number })} checked={isSelected} onCheckedChange={(v) => toggle(o, v === true)} />
                        </TableCell>
                        <TableCell column="order" className="whitespace-normal max-md:min-w-0 max-md:flex-1 max-md:p-0">
                          <Link to={`/web-orders/${o.id}`} state={listState} className="font-mono text-sm font-medium underline-offset-4 hover:underline">{o.number}</Link>
                          <div className="text-xs text-muted-foreground">{t('webOrders.board.items', { count: o.item_count })}</div>
                          <OrderOriginLine order={o} />
                        </TableCell>
                        <TableCell column="placed" className="text-sm max-md:order-4 max-md:p-0 max-md:text-xs max-md:text-muted-foreground">{formatDateTime(o.placed_at, timeZone)}</TableCell>
                        <TableCell column="customer" className="text-sm whitespace-normal max-md:order-2 max-md:min-w-0 max-md:flex-1 max-md:p-0">
                          {o.contact_name}
                          {(o.contact_phone || o.district || o.fulfilment === 'pickup') && (
                            <div className="text-xs text-muted-foreground">{[o.contact_phone, o.fulfilment === 'pickup' ? t('webOrders.board.pickupAt', { name: o.pickup_point_name ?? '' }) : o.district].filter(Boolean).join(' · ')}</div>
                          )}
                          <RiskIndicator risk={o.risk} orderNumber={o.number} />
                        </TableCell>
                        <TableCell column="payment" className="text-sm max-md:order-4 max-md:ml-auto max-md:flex max-md:items-center max-md:gap-2 max-md:p-0 max-md:text-xs">
                          {paymentMethodLabel(o.payment_method)}
                          <div><Badge variant={payment.variant}>{payment.label}</Badge></div>
                        </TableCell>
                        <TableCell column="total" className="text-right font-mono max-md:order-2 max-md:self-start max-md:p-0 max-md:font-medium">{money(o.total, o.currency)}</TableCell>
                        <TableCell column="status" className="max-md:self-start max-md:p-0 max-md:text-right">
                          <Badge variant={status.variant}>{status.label}</Badge>
                          {o.payment_claim_status === 'submitted' && (
                            <div className="mt-0.5"><Badge variant="warning" data-testid={`trxid-sent-${o.id}`} title={t('webOrders.board.trxidSentHint')}>{t('webOrders.board.trxidSent')}</Badge></div>
                          )}
                          {o.courier_name && <div className="mt-0.5 text-xs text-muted-foreground">{o.courier_name}</div>}
                        </TableCell>
                        <TableCell column="actions" className="max-md:self-start max-md:p-0">
                          <div className="flex items-center justify-end gap-1">
                            {canManage && <RowQuickSteps row={o} onStep={(step) => runRowStep(o, step)} />}
                            <OrderRowMenu row={o} listState={listState} onQuickView={setQuickView} />
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination">
              <div className="flex flex-col gap-2">
                <PaginationBar pagination={data.pagination} onPageChange={(page) => update({ page })} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground max-md:hidden" data-testid="list-shortcuts">{t('webOrders.list.shortcuts')}</p>
                  <Select value={String(filters.perPage ?? PAGE_SIZE)} onValueChange={(v) => update({ perPage: Number(v) as PageSize })}>
                    <SelectTrigger size="sm" className="ms-auto w-36" aria-label={t('webOrders.list.perPage')}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{t('webOrders.list.perPageOption', { count: n })}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </PagePart>
          </>
        )}
      </PagePart>

      {results && <BulkResultDialog results={results} onClose={() => setResults(null)} />}
      {confirmResults && <BulkConfirmResultDialog results={confirmResults} onClose={() => setConfirmResults(null)} />}
      {asking && askingIds.length > 0 && (
        <ReasonDialog
          action={asking}
          orders={rows.filter((r) => askingIds.includes(r.id))}
          onClose={() => setAsking(null)}
          onDone={(res) => {
            setChangeResults({ action: asking, results: res })
            setAsking(null)
            dropDone(res)
          }}
        />
      )}
      <BulkConfirmDialog
        ids={stepIds.confirm}
        open={bulkStep === 'confirm'}
        onOpenChange={(open) => !open && setBulkStep(null)}
        onDone={(res) => {
          setConfirmResults(res)
          dropDone(res)
        }}
      />
      {bulkStep === 'pickup' && (
        <CourierPickupDialog
          ids={stepIds.pickup}
          onClose={() => setBulkStep(null)}
          onDone={(courier, res) => {
            setBulkStep(null)
            setPickupResults({ courier, results: res })
            dropDone(res)
          }}
        />
      )}
      {quick && quick.orders.length > 0 && (
        <QuickStepDialog
          step={quick.step}
          orders={quick.orders}
          onClose={() => setQuick(null)}
          onDone={(res) => {
            // One row's button answers with a toast; the selected orders get every outcome listed.
            if (quick.row && res.length === 1) toastQuickResult(t, quick.step, res[0])
            else setQuickResults({ step: quick.step, results: res })
            setQuick(null)
            dropDone(res)
          }}
        />
      )}
      {quickResults && <QuickStepResultDialog step={quickResults.step} results={quickResults.results} onClose={() => setQuickResults(null)} />}
      <DeleteOrderDialog
        order={deletingRow}
        onClose={() => setDeletingRow(null)}
        onDeleted={() => {
          if (deletingRow) setSelected(selected.filter((id) => id !== deletingRow.id))
          setDeletingRow(null)
        }}
      />
      <OrderQuickView orderId={quickView} listState={listState} onClose={() => setQuickView(null)} />
      {changeResults && <ChangeResultDialog action={changeResults.action} results={changeResults.results} onClose={() => setChangeResults(null)} />}
      {pickupResults && <CourierPickupResultDialog courier={pickupResults.courier} results={pickupResults.results} onClose={() => setPickupResults(null)} />}
    </div>
  )
}
