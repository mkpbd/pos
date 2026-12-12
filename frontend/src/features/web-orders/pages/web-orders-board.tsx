import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { BanknoteIcon, Loader2Icon, MegaphoneIcon, PackageIcon, PlusIcon, PrinterIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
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
import { sortCouriers } from '@/features/shipping/shipping'
import { useBulkProcessMutation, useWebOrdersQuery, type BulkResult, type WebOrderRow, type WebOrderSource, type WebPaymentMethod } from '@/features/web-orders/api'
import {
  boardTabCount,
  boardTabLabel,
  bulkErrorLabel,
  bulkSummary,
  filtersFromSearchParams,
  filtersToSearchParams,
  formatDateTime,
  hasFilters,
  ORDER_SOURCES,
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
import { BulkConfirmButton, BulkConfirmResultDialog } from '@/features/web-orders/components/bulk-confirm'
import { PickListButton } from '@/features/web-orders/components/pick-list'
import { RiskIndicator } from '@/features/web-orders/components/risk-indicator'
import { confirmableIds } from '@/features/web-orders/risk'
import { staffSourceLabel } from '@/features/web-orders/order-entry'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const ALL = 'all'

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
  // The box is local so typing stays smooth; the URL follows the debounced term.
  const [search, setSearch] = useState(filters.search)
  const term = useDebouncedValue(search.trim())
  const params = toListParams(filters, term)
  const { data, error, isPending, refetch } = useWebOrdersQuery(params)
  const couriers = useCouriersQuery()
  const districts = useDistrictsQuery()
  const bulk = useBulkProcessMutation()
  const idempotency = useIdempotencyKey()
  const [results, setResults] = useState<BulkResult[] | null>(null)
  const [confirmResults, setConfirmResults] = useState<BulkResult[] | null>(null)

  // Selection belongs to one page of one list: changing the tab, a filter or the page starts over.
  const listKey = JSON.stringify(params)
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: listKey, ids: [] })
  const selected = selection.key === listKey ? selection.ids : []
  const setSelected = (ids: string[]) => setSelection({ key: listKey, ids })

  const update = (patch: Partial<WebOrderFilters>) =>
    setSearchParams(filtersToSearchParams({ ...filters, search: search.trim(), page: 1, ...patch }), { replace: true })
  const filtered = hasFilters(filters, term)
  const rows = data?.items ?? []
  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id))
  const someSelected = selected.length > 0 && !allSelected
  const canManage = can('web_orders.manage')

  const toggle = (row: WebOrderRow, on: boolean) => setSelected(on ? [...selected, row.id] : selected.filter((id) => id !== row.id))

  const markProcessing = () => {
    if (bulk.isPending || selected.length === 0) return
    const orderIds = [...selected]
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
              <Button asChild><Link to="/web-orders/new"><PlusIcon data-icon="inline-start" /> {t('webOrders.board.newOrder')}</Link></Button>
            )}
            <ExportMenu list="webOrders" title={t('webOrders.board.title')} query={params} disabled={!data?.items.length} />
          </>
        }
      />

      <div className="overflow-x-auto">
        <Tabs value={filters.tab} onValueChange={(v) => update({ tab: v as BoardTab })}>
          <TabsList aria-label={t('webOrders.board.statusTabs')}>
            {visibleBoardTabs(filters.tab, data?.statusCounts ?? null).map((tab) => {
              const count = boardTabCount(tab, data?.statusCounts ?? null)
              return (
                <TabsTrigger key={tab} value={tab} className="gap-1.5">
                  {boardTabLabel(tab)}
                  {count !== null && <span className="rounded-full bg-background/80 px-1.5 text-xs tabular-nums text-muted-foreground" data-testid={`count-${tab}`}>{count}</span>}
                </TabsTrigger>
              )
            })}
          </TabsList>
        </Tabs>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <Input
          aria-label={t('webOrders.board.search')}
          placeholder={t('webOrders.board.searchPlaceholder')}
          className="w-full sm:max-w-xs"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            if (filters.page !== 1) update({ search: e.target.value.trim() })
          }}
        />
        <Select value={filters.courierId ?? ALL} onValueChange={(v) => update({ courierId: v === ALL ? null : v })}>
          <SelectTrigger className="w-40" aria-label={t('webOrders.filter.courier')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('webOrders.filter.allCouriers')}</SelectItem>
            {courierList.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}{!c.is_active && ` ${t('webOrders.filter.inactive')}`}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.paymentMethod ?? ALL} onValueChange={(v) => update({ paymentMethod: v === ALL ? null : (v as WebPaymentMethod) })}>
          <SelectTrigger className="w-44" aria-label={t('webOrders.filter.paymentMethod')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('webOrders.filter.allPaymentMethods')}</SelectItem>
            {WEB_PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{paymentMethodLabel(m)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.source ?? ALL} onValueChange={(v) => update({ source: v === ALL ? null : (v as WebOrderSource) })}>
          <SelectTrigger className="w-44" aria-label={t('webOrders.filter.source')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('webOrders.filter.allSources')}</SelectItem>
            {ORDER_SOURCES.map((s) => <SelectItem key={s} value={s}>{t(`webOrders.filter.sourceOption.${s}`)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.districtId ? String(filters.districtId) : ALL} onValueChange={(v) => update({ districtId: v === ALL ? null : Number(v) })}>
          <SelectTrigger className="w-40" aria-label={t('webOrders.filter.district')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('webOrders.filter.allDistricts')}</SelectItem>
            {districtList.map((d) => <SelectItem key={d.id} value={String(d.id)}>{d.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="orders-from">{t('webOrders.filter.placedFrom')}</Label>
          <Input id="orders-from" type="date" className="w-40" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="orders-to">{t('webOrders.filter.to')}</Label>
          <Input id="orders-to" type="date" className="w-40" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
        </div>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => {
              setSearch('')
              setSearchParams(filtersToSearchParams({ ...filters, courierId: null, paymentMethod: null, districtId: null, source: null, search: '', from: '', to: '', page: 1 }), { replace: true })
            }}
          >
            <XIcon data-icon="inline-start" /> {t('webOrders.filter.clear')}
          </Button>
        )}
      </div>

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

      {selected.length > 0 && (
        <div role="toolbar" aria-label={t('webOrders.board.selectedOrders')} className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
          <span className="px-1 text-sm font-medium" aria-live="polite">{t('webOrders.board.selected', { count: selected.length })}</span>
          {canManage && (
            <BulkConfirmButton
              ids={confirmableIds(selected, rows)}
              onDone={(res) => {
                setConfirmResults(res)
                setSelected(selected.filter((id) => !res.some((r) => r.id === id && r.ok)))
              }}
            />
          )}
          {canManage && (
            <Button size="sm" onClick={markProcessing} disabled={bulk.isPending}>
              {bulk.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <PackageIcon data-icon="inline-start" />} {t('webOrders.board.markProcessing')}
            </Button>
          )}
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
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('webOrders.board.title')}>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label={t('webOrders.board.selectPage')}
                      checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                      onCheckedChange={(v) => setSelected(v === true ? rows.map((r) => r.id) : [])}
                    />
                  </TableHead>
                  <TableHead>{t('webOrders.col.order')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('webOrders.col.placed')}</TableHead>
                  <TableHead>{t('webOrders.col.customer')}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t('webOrders.col.payment')}</TableHead>
                  <TableHead className="text-right">{t('webOrders.col.total')}</TableHead>
                  <TableHead>{t('webOrders.col.status')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((o) => {
                  const status = statusBadge(o.status, o.fulfilment)
                  const payment = paymentBadge(o.payment_status)
                  const isSelected = selected.includes(o.id)
                  return (
                    <TableRow key={o.id} data-state={isSelected ? 'selected' : undefined}>
                      <TableCell>
                        <Checkbox aria-label={t('webOrders.board.selectOrder', { number: o.number })} checked={isSelected} onCheckedChange={(v) => toggle(o, v === true)} />
                      </TableCell>
                      <TableCell>
                        <Link to={`/web-orders/${o.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{o.number}</Link>
                        <div className="text-xs text-muted-foreground">{t('webOrders.board.items', { count: o.item_count })}</div>
                        <OrderOriginLine order={o} />
                      </TableCell>
                      <TableCell className="hidden text-sm whitespace-nowrap md:table-cell">{formatDateTime(o.placed_at, timeZone)}</TableCell>
                      <TableCell className="text-sm">
                        {o.contact_name}
                        {(o.contact_phone || o.district || o.fulfilment === 'pickup') && (
                          <div className="text-xs text-muted-foreground">{[o.contact_phone, o.fulfilment === 'pickup' ? t('webOrders.board.pickupAt', { name: o.pickup_point_name ?? '' }) : o.district].filter(Boolean).join(' · ')}</div>
                        )}
                        <RiskIndicator risk={o.risk} orderNumber={o.number} />
                      </TableCell>
                      <TableCell className="hidden text-sm lg:table-cell">
                        {paymentMethodLabel(o.payment_method)}
                        <div><Badge variant={payment.variant}>{payment.label}</Badge></div>
                      </TableCell>
                      <TableCell className="text-right font-mono whitespace-nowrap">{money(o.total, o.currency)}</TableCell>
                      <TableCell>
                        <Badge variant={status.variant}>{status.label}</Badge>
                        {o.payment_claim_status === 'submitted' && (
                          <div className="mt-0.5"><Badge variant="warning" data-testid={`trxid-sent-${o.id}`} title={t('webOrders.board.trxidSentHint')}>{t('webOrders.board.trxidSent')}</Badge></div>
                        )}
                        {o.courier_name && <div className="mt-0.5 text-xs text-muted-foreground">{o.courier_name}</div>}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={(page) => update({ page })} />
        </>
      )}

      {results && <BulkResultDialog results={results} onClose={() => setResults(null)} />}
      {confirmResults && <BulkConfirmResultDialog results={confirmResults} onClose={() => setConfirmResults(null)} />}
    </div>
  )
}
