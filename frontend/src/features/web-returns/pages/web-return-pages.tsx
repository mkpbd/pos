import { useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { ArrowLeftIcon, BanIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, HandCoinsIcon, MessageCircleIcon, PackageCheckIcon, PackageIcon, PhoneIcon, PrinterIcon, SearchIcon, XIcon, type LucideIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import {
  useAddReturnNoteMutation,
  useNewestReturnQuery,
  useWebReturnQuery,
  useWebReturnsQuery,
  WEB_RETURN_REASONS,
  WEB_RETURN_SORTS,
  type BulkReturnStep,
  type WebReturn,
  type WebReturnAction,
  type WebReturnReason,
  type WebReturnSort,
} from '@/features/web-returns/api'
import { ReturnActionDialog } from '@/features/web-returns/components/return-action-dialog'
import { BulkReturnDialog, BulkReturnMenu, ReturnRowMenu } from '@/features/web-returns/components/return-changes'
import { ReturnQuickView } from '@/features/web-returns/components/return-quick-view'
import { Timeline } from '@/features/web-returns/components/return-timeline'
import {
  bulkReturnIds,
  by,
  customerName,
  hasReturnFilters,
  lineName,
  PAGE_SIZE,
  reasonLabel,
  reasonName,
  refundMethodLabel,
  RETURN_TABS,
  returnActionLabel,
  returnActions,
  returnFiltersFromSearchParams,
  returnFiltersToSearchParams,
  returnStatusBadge,
  tabCount,
  tabLabel,
  toReturnListParams,
  trimQuantity,
  waitingBadge,
  type ReturnFilters,
  type ReturnRequester,
  type ReturnTab,
} from '@/features/web-returns/returns'
import { Kbd } from '@/features/web-orders/components/kbd'
import { NewItemsBar } from '@/features/web-orders/components/new-items-bar'
import { StaffNotesCard } from '@/features/web-orders/components/staff-notes-card'
import { addressText, usePageShortcuts, whatsappNumber } from '@/features/web-orders/order-shortcuts'
import { DATE_PRESETS, datePresetRange, formatDateTime, matchingDatePreset, PAGE_SIZES, paymentBadge, type DatePreset, type PageSize } from '@/features/web-orders/orders'
import { useI18n, useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { isZeroDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useBackTo } from '@/lib/use-url-filters'

// ── List ─────────────────────────────────────────────────────────────────────

const ALL = 'all'
const CUSTOM = 'custom'

/** WR1: the new-returns bar; the check starts once the list itself has loaded. */
function NewReturnsBar({ shownIds, ready, onShow }: { shownIds: string[]; ready: boolean; onShow: () => void }) {
  const t = useT()
  const newest = useNewestReturnQuery(ready)
  return <NewItemsBar latest={newest.data} shownIds={shownIds} label={(count) => (count === 1 ? t('webReturns.list.newOne') : t('webReturns.list.newMany', { count }))} onShow={onShow} />
}

/** /web-returns — returns on online orders, by status. */
export function WebReturnsPage() {
  const { t, money } = useI18n()
  const me = useAuth()
  const can = useCan()
  const navigate = useNavigate()
  const timeZone = me.organization?.timezone
  const currency = me.organization?.base_currency
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = returnFiltersFromSearchParams(searchParams)
  const [search, setSearch] = useState(filters.search)
  const term = useDebouncedValue(search.trim())
  const params = toReturnListParams(filters, term)
  const { data, error, isPending, refetch } = useWebReturnsQuery(params)
  const update = (patch: Partial<ReturnFilters>) => setSearchParams(returnFiltersToSearchParams({ ...filters, search: search.trim(), page: 1, ...patch }), { replace: true })
  const filtered = hasReturnFilters(filters, term)
  const narrowed = filtered || filters.tab !== 'all'
  const rows = data?.items ?? []
  /** What the return page needs to come back to this list and (WR1) to step to the previous / next return. */
  const listState = { back: `/web-returns${searchParams.size ? `?${searchParams.toString()}` : ''}`, returnIds: rows.map((r) => r.id) }
  const canRefund = can('web_orders.refund')
  const searchRef = useRef<HTMLInputElement>(null)
  const [quickView, setQuickView] = useState<string | null>(null)
  const [bulkStep, setBulkStep] = useState<BulkReturnStep | null>(null)

  // Selection and the J / K row belong to one page of one list.
  const listKey = JSON.stringify(params)
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: listKey, ids: [] })
  const selected = selection.key === listKey ? selection.ids : []
  const setSelected = (ids: string[]) => setSelection({ key: listKey, ids })
  const [focus, setFocus] = useState<{ key: string; index: number }>({ key: listKey, index: -1 })
  const focused = focus.key === listKey ? focus.index : -1
  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id))
  const toggle = (id: string, on: boolean) => setSelected(on ? [...selected, id] : selected.filter((x) => x !== id))
  const stepIds = bulkReturnIds(selected, rows)

  const moveTo = (index: number) => {
    if (rows.length === 0) return
    const next = Math.min(rows.length - 1, Math.max(0, index))
    setFocus({ key: listKey, index: next })
    document.querySelector<HTMLElement>(`[data-row-id="${rows[next]!.id}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }
  // WR1: / search, J / K rows, X select, Enter open, Q quick view.
  usePageShortcuts((key, e) => {
    const row = focused >= 0 ? rows[focused] : undefined
    if (key === '/') {
      e.preventDefault()
      searchRef.current?.focus()
    } else if (key === 'j') moveTo(focused + 1)
    else if (key === 'k') moveTo(focused < 0 ? 0 : focused - 1)
    else if (key === 'x' && row && canRefund) toggle(row.id, !selected.includes(row.id))
    else if (key === 'Enter' && row) {
      if (e.target instanceof Element && e.target.closest('a, button')) return
      void navigate(`/web-returns/${row.id}`, { state: listState })
    } else if (key === 'q' && row) setQuickView(row.id)
  })

  const datePreset = matchingDatePreset(filters.from ?? '', filters.to ?? '', timeZone)
  const clear = () => {
    setSearch('')
    setSearchParams(returnFiltersToSearchParams({ page: 1, tab: filters.tab, search: '', sort: filters.sort, perPage: filters.perPage }), { replace: true })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('webReturns.list.title')}
        description={t('webReturns.list.description')}
        actions={<PageItem id="export"><ExportMenu list="webReturns" title={t('webReturns.list.title')} query={params} disabled={!data?.items.length} /></PageItem>}
      />

      <PagePart id="views">
        <div className="overflow-x-auto">
          <Tabs value={filters.tab} onValueChange={(v) => update({ tab: v as ReturnTab })}>
            <TabsList aria-label={t('webReturns.list.statusTabs')}>
              {RETURN_TABS.map((tab) => {
                const count = tabCount(tab, data?.statusCounts ?? null)
                return (
                  <TabsTrigger key={tab} value={tab} className="gap-1.5">
                    {tabLabel(tab)}
                    {count !== null && <span className="rounded-full bg-background/80 px-1.5 text-xs tabular-nums text-muted-foreground" data-testid={`count-${tab}`}>{count}</span>}
                  </TabsTrigger>
                )
              })}
            </TabsList>
          </Tabs>
        </div>
      </PagePart>

      <PagePart id="filters">
        <PageItems className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <PageItem id="search">
            {(words) => (
              <div className="relative col-span-2 min-w-0 sm:min-w-56 sm:flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  ref={searchRef}
                  aria-label={words(t('webReturns.list.search'))}
                  aria-keyshortcuts="/"
                  placeholder={words(t('webReturns.list.searchPlaceholder'))}
                  className="pl-8"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    if (filters.page !== 1) update({ search: e.target.value.trim() })
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') e.currentTarget.blur()
                  }}
                />
              </div>
            )}
          </PageItem>
          <PageItem id="reason">
            <Select value={filters.reason ?? ALL} onValueChange={(v) => update({ reason: v === ALL ? undefined : (v as WebReturnReason) })}>
              <SelectTrigger className="w-full sm:w-44" aria-label={t('webReturns.filter.reason')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('webReturns.filter.allReasons')}</SelectItem>
                {WEB_RETURN_REASONS.map((r) => <SelectItem key={r} value={r}>{reasonName(r)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="requested_by">
            <Select value={filters.requestedBy ?? ALL} onValueChange={(v) => update({ requestedBy: v === ALL ? undefined : (v as ReturnRequester) })}>
              <SelectTrigger className="w-full sm:w-40" aria-label={t('webReturns.filter.requestedBy')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('webReturns.filter.anyone')}</SelectItem>
                <SelectItem value="customer">{t('webReturns.filter.byCustomer')}</SelectItem>
                <SelectItem value="staff">{t('webReturns.filter.byStaff')}</SelectItem>
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="dates">
            <Select
              value={datePreset ?? (filters.from || filters.to ? CUSTOM : ALL)}
              onValueChange={(v) => {
                if (v === ALL) update({ from: undefined, to: undefined })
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
            <Select value={filters.sort ?? '-created_at'} onValueChange={(v) => update({ sort: v as WebReturnSort })}>
              <SelectTrigger className="w-full sm:w-44" aria-label={t('webOrders.list.sort')}><SelectValue /></SelectTrigger>
              <SelectContent>
                {WEB_RETURN_SORTS.map((o) => <SelectItem key={o} value={o}>{t(`webReturns.sort.${o}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="range">
            <div className="col-span-2 grid grid-cols-2 gap-2 sm:flex">
              <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <Label htmlFor="returns-from" className="text-xs font-normal whitespace-nowrap text-muted-foreground">{t('webReturns.filter.from')}</Label>
                <Input id="returns-from" type="date" className="w-full sm:w-36" value={filters.from ?? ''} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value || undefined })} />
              </div>
              <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <Label htmlFor="returns-to" className="text-xs font-normal whitespace-nowrap text-muted-foreground">{t('webOrders.filter.to')}</Label>
                <Input id="returns-to" type="date" className="w-full sm:w-36" value={filters.to ?? ''} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value || undefined })} />
              </div>
            </div>
          </PageItem>
          {filtered && (
            <PageItem id="clear">
              {(words) => <Button variant="ghost" className="justify-self-start" onClick={clear}><XIcon data-icon="inline-start" /> {words(t('webOrders.filter.clear'))}</Button>}
            </PageItem>
          )}
        </PageItems>
      </PagePart>

      <PagePart id="table">
        <NewReturnsBar
          shownIds={rows.map((r) => r.id)}
          ready={!!data}
          onShow={() => {
            const plain = filters.tab === 'all' && !filtered && filters.page === 1 && !filters.sort
            if (plain) return void refetch()
            setSearch('')
            setSearchParams(returnFiltersToSearchParams({ page: 1, tab: 'all', search: '', perPage: filters.perPage }), { replace: true })
          }}
        />

        {selected.length > 0 && (
          <div role="toolbar" aria-label={t('webReturns.bulk.toolbar')} className="sticky top-topbar z-10 flex items-center gap-2 overflow-x-auto rounded-md border bg-card p-2 shadow-sm sm:flex-wrap">
            <span className="px-1 text-sm font-medium whitespace-nowrap" aria-live="polite">{t('webReturns.bulk.selected', { count: selected.length })}</span>
            <BulkReturnMenu ids={stepIds} busy={false} onStep={setBulkStep} />
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>{t('webOrders.board.clearSelection')}</Button>
          </div>
        )}

        {isPending ? (
          <LoadingState rows={5} label={t('webReturns.list.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={narrowed ? t('webReturns.list.noMatch') : t('webReturns.list.empty')}
            description={narrowed ? undefined : t('webReturns.list.emptyHint')}
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border bg-card">
              <Table aria-label={t('webReturns.list.title')}>
                <TableHeader>
                  <TableRow>
                    {canRefund && (
                      <TableHead column="select" className="w-10">
                        <Checkbox
                          aria-label={t('webReturns.bulk.selectPage')}
                          checked={allSelected ? true : selected.length > 0 ? 'indeterminate' : false}
                          onCheckedChange={(v) => setSelected(v === true ? rows.map((r) => r.id) : [])}
                        />
                      </TableHead>
                    )}
                    <TableHead column="return">{t('webReturns.col.return')}</TableHead>
                    <TableHead column="order" className="hidden sm:table-cell">{t('webOrders.col.order')}</TableHead>
                    <TableHead column="customer">{t('webOrders.col.customer')}</TableHead>
                    <TableHead column="requested" className="hidden md:table-cell">{t('webReturns.col.requested')}</TableHead>
                    <TableHead column="refund" className="text-right">{t('webOrders.detail.refund')}</TableHead>
                    <TableHead column="status">{t('webOrders.col.status')}</TableHead>
                    <TableHead column="actions" className="w-10"><span className="sr-only">{t('webOrders.col.actions')}</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r, i) => {
                    const status = returnStatusBadge(r.status, r.status_label)
                    const waiting = waitingBadge(r.waiting_since)
                    const isSelected = selected.includes(r.id)
                    const isFocused = focused === i
                    return (
                      <TableRow key={r.id} data-row-id={r.id} data-focused={isFocused || undefined} aria-current={isFocused || undefined} data-state={isSelected ? 'selected' : undefined} className={cn(isFocused && 'outline-2 -outline-offset-2 outline-primary')}>
                        {canRefund && (
                          <TableCell column="select">
                            <Checkbox aria-label={t('webReturns.bulk.selectOne', { number: r.number })} checked={isSelected} onCheckedChange={(v) => toggle(r.id, v === true)} />
                          </TableCell>
                        )}
                        <TableCell column="return">
                          <Link to={`/web-returns/${r.id}`} state={listState} className="font-mono text-sm underline-offset-4 hover:underline">{r.number}</Link>
                          <div className="text-xs text-muted-foreground">
                            {reasonLabel(r.reason_code, r.reason_label)}
                            {r.line_count !== undefined && ` · ${t('webReturns.list.lines', { count: r.line_count })}`}
                          </div>
                        </TableCell>
                        <TableCell column="order" className="hidden sm:table-cell">
                          <Link to={`/web-orders/${r.order.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{r.order.number}</Link>
                        </TableCell>
                        <TableCell column="customer" className="text-sm">
                          {customerName(r) ?? <span className="text-muted-foreground">{t('webReturns.guest')}</span>}
                          {r.contact_phone && <div className="text-xs text-muted-foreground">{r.contact_phone}</div>}
                        </TableCell>
                        <TableCell column="requested" className="hidden text-sm whitespace-nowrap md:table-cell">{formatDateTime(r.created_at, timeZone)}</TableCell>
                        <TableCell column="refund" className="text-right font-mono whitespace-nowrap">{money(r.refund_amount, r.currency ?? currency)}</TableCell>
                        <TableCell column="status">
                          <Badge variant={status.variant}>{status.label}</Badge>
                          {waiting && <div className="mt-0.5"><Badge variant={waiting.variant} data-testid={`waiting-${r.id}`}>{waiting.label}</Badge></div>}
                        </TableCell>
                        <TableCell column="actions"><ReturnRowMenu row={r} listState={listState} onQuickView={setQuickView} /></TableCell>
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
                    <SelectTrigger size="sm" className="ms-auto w-36" aria-label={t('webReturns.list.perPage')}><SelectValue /></SelectTrigger>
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

      <ReturnQuickView returnId={quickView} listState={listState} onClose={() => setQuickView(null)} />
      <BulkReturnDialog
        step={bulkStep}
        ids={bulkStep ? stepIds[bulkStep] : []}
        rows={rows}
        onClose={() => setBulkStep(null)}
        onDone={(res) => setSelected(selected.filter((id) => !res.some((r) => r.id === id && r.ok)))}
      />
    </div>
  )
}

// ── Detail ───────────────────────────────────────────────────────────────────

const ACTION_ICONS: Record<WebReturnAction, LucideIcon> = {
  approve: CheckIcon,
  reject: BanIcon,
  receive: PackageCheckIcon,
  refund: HandCoinsIcon,
}

/** WR1: the key that opens each step on the return page. */
const ACTION_KEYS: Record<WebReturnAction, string> = { approve: 'a', reject: 'x', receive: 'r', refund: 'f' }

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </div>
  )
}

/** WR1: who asked for the return and how to reach them, where the order went, and their other returns. */
function CustomerCard({ ret, timeZone }: { ret: WebReturn; timeZone: string | undefined }) {
  const { t, money } = useI18n()
  const name = customerName(ret)
  const phone = ret.contact?.phone ?? ret.contact_phone ?? null
  const email = ret.contact?.email ?? null
  const whatsapp = whatsappNumber(phone)
  const address = ret.shipping_address
  const payment = ret.order.payment_status
  const others = ret.other_returns
  return (
    <Card>
      <CardHeader><CardTitle>{t('webOrders.col.customer')}</CardTitle></CardHeader>
      <CardContent>
        <dl className="flex flex-col gap-2 text-sm">
          <Field label={t('webOrders.detail.name')}>{name ?? t('webReturns.guest')}</Field>
          {phone && (
            <Field label={t('webOrders.detail.phone')}>
              <a href={`tel:${phone}`} className="text-primary underline-offset-4 hover:underline">{phone}</a>
              <span className="mt-1.5 flex flex-wrap gap-2 font-normal" data-testid="contact-buttons">
                <Button asChild variant="outline" size="sm"><a href={`tel:${phone}`}><PhoneIcon data-icon="inline-start" /> {t('webOrders.contact.call')}</a></Button>
                {whatsapp && (
                  <Button asChild variant="outline" size="sm">
                    <a href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(t('webReturns.contact.whatsappText', { name: name ?? '', number: ret.number }))}`} target="_blank" rel="noopener noreferrer"><MessageCircleIcon data-icon="inline-start" /> {t('webOrders.contact.whatsapp')}</a>
                  </Button>
                )}
              </span>
            </Field>
          )}
          {email && <Field label={t('webOrders.detail.email')}><a href={`mailto:${email}`} className="underline-offset-4 hover:underline">{email}</a></Field>}
          {address && <Field label={t('webReturns.detail.deliveredTo')}><span className="font-normal whitespace-pre-line" data-testid="return-address">{addressText(address)}</span></Field>}
          {payment && <Field label={t('webReturns.detail.orderPayment')}><Badge variant={paymentBadge(payment).variant}>{ret.order.payment_status_label || paymentBadge(payment).label}</Badge></Field>}
          {others && (
            <Field label={t('webReturns.detail.otherReturns')}>
              {others.count === 0 ? (
                <span className="font-normal text-muted-foreground">{t('webReturns.detail.noOtherReturns')}</span>
              ) : (
                <ul className="flex flex-col gap-1 font-normal" data-testid="other-returns">
                  {others.returns.map((o) => {
                    const s = returnStatusBadge(o.status, o.status_label)
                    return (
                      <li key={o.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <Link to={`/web-returns/${o.id}`} className="font-mono underline-offset-4 hover:underline">{o.number}</Link>
                        <Badge variant={s.variant}>{s.label}</Badge>
                        <span className="font-mono text-xs text-muted-foreground">{money(o.refund_amount, ret.currency)}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(o.created_at, timeZone)}</span>
                      </li>
                    )
                  })}
                  {others.count > others.returns.length && <li className="text-xs text-muted-foreground">{t('webReturns.detail.moreReturns', { count: others.count - others.returns.length })}</li>}
                </ul>
              )}
            </Field>
          )}
        </dl>
      </CardContent>
    </Card>
  )
}

/** /web-returns/:returnId — one return and the next step for it. */
export function WebReturnPage() {
  const { t, money } = useI18n()
  const { returnId } = useParams()
  const me = useAuth()
  const can = useCan()
  const location = useLocation()
  const navigate = useNavigate()
  const timeZone = me.organization?.timezone
  const { data: ret, error, isPending, refetch } = useWebReturnQuery(returnId)
  const [action, setAction] = useState<WebReturnAction | null>(null)
  const back = useBackTo('/web-returns', ['/web-orders/'])
  // WR1: the returns of the list page this one was opened from, for previous / next.
  const listIds = (location.state as { returnIds?: string[] } | null)?.returnIds ?? []
  const at = returnId ? listIds.indexOf(returnId) : -1
  const previousId = at > 0 ? (listIds[at - 1] ?? null) : null
  const nextId = at >= 0 && at < listIds.length - 1 ? (listIds[at + 1] ?? null) : null
  const goTo = (id: string | null) => {
    if (!id) return
    setAction(null)
    void navigate(`/web-returns/${id}`, { state: location.state })
  }
  const noteRef = useRef<HTMLTextAreaElement>(null)
  const addNote = useAddReturnNoteMutation()
  const canRefund = can('web_orders.refund')
  const canNote = canRefund || can('web_orders.manage')
  const actions = ret && canRefund ? returnActions(ret) : []

  // WR1: J / K previous and next return, A / X / R / F open their step, N writes a note, P prints the slip.
  usePageShortcuts((key, e) => {
    if (key === 'j') goTo(nextId)
    else if (key === 'k') goTo(previousId)
    else if (key === 'n' && noteRef.current) {
      e.preventDefault()
      noteRef.current.focus()
    } else if (key === 'p' && ret) void navigate(`/web-returns/${ret.id}/print`)
    else {
      const step = actions.find((a) => ACTION_KEYS[a] === key)
      if (step) setAction(step)
    }
  })

  if (isPending) return <LoadingState rows={6} label={t('webReturns.detail.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  const c = ret.currency ?? me.organization?.base_currency
  const status = returnStatusBadge(ret.status, ret.status_label)
  const decided = ret.lines.some((l) => l.restock !== null)
  const elsewhere = ret.lines.some((l) => l.returned_elsewhere !== undefined && !isZeroDecimal(l.returned_elsewhere))
  const hasDelivery = !isZeroDecimal(ret.shipping_refund)
  const paidBack = !ret.on_account || !isZeroDecimal(ret.on_account.payout)

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label={t('webReturns.detail.back')}><Link to={back}><ArrowLeftIcon /></Link></Button>
          <h1 className="font-mono text-2xl font-semibold tracking-tight">{ret.number}</h1>
          <Badge variant={status.variant}>{status.label}</Badge>
          {at >= 0 && listIds.length > 1 && (
            <div className="ms-1 flex items-center gap-0.5 text-xs text-muted-foreground" role="group" aria-label={t('webReturns.nav.label')}>
              <Button variant="ghost" size="icon-sm" aria-label={t('webReturns.nav.previous')} title={`${t('webReturns.nav.previous')} (K)`} aria-keyshortcuts="k" disabled={!previousId} onClick={() => goTo(previousId)}><ChevronLeftIcon /></Button>
              <span className="tabular-nums" data-testid="return-position">{t('webOrders.nav.position', { at: at + 1, count: listIds.length })}</span>
              <Button variant="ghost" size="icon-sm" aria-label={t('webReturns.nav.next')} title={`${t('webReturns.nav.next')} (J)`} aria-keyshortcuts="j" disabled={!nextId} onClick={() => goTo(nextId)}><ChevronRightIcon /></Button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link to={`/web-returns/${ret.id}/print`} aria-keyshortcuts="p"><PrinterIcon data-icon="inline-start" /> {t('webReturns.slip.button')}<Kbd k="p" /></Link>
          </Button>
          {actions.length > 0 && (
            <div className="flex flex-wrap gap-2" aria-label={t('webReturns.detail.actions')} role="group">
              {actions.map((a) => {
                const Icon = ACTION_ICONS[a]
                return (
                  <Button key={a} variant={a === 'reject' ? 'outline' : 'default'} aria-keyshortcuts={ACTION_KEYS[a]} onClick={() => setAction(a)}>
                    <Icon data-icon="inline-start" /> {returnActionLabel(a)}<Kbd k={ACTION_KEYS[a]} />
                  </Button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {ret.status === 'rejected' && ret.rejection_reason && (
        <p role="note" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <span className="font-medium">{t('webReturns.detail.rejected')}</span> {ret.rejection_reason}
        </p>
      )}
      {ret.override_window && (
        <p role="note" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{t('webReturns.detail.overridden')}</p>
      )}

      <div className="grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>{t('webReturns.col.return')}</CardTitle></CardHeader>
          <CardContent>
            <dl className="flex flex-col gap-2 text-sm">
              <Field label={t('webOrders.col.order')}><Link to={`/web-orders/${ret.order.id}`} className="font-mono underline-offset-4 hover:underline">{ret.order.number}</Link></Field>
              <Field label={t('webOrders.form.reason')}>{reasonLabel(ret.reason_code, ret.reason_label)}</Field>
              <Field label={t('webReturns.detail.requestedBy')}>{ret.requested_by === 'customer' ? t('webOrders.actor.customer') : t('webOrders.actor.staff')} · {formatDateTime(ret.created_at, timeZone)}</Field>
              <Field label={t('webReturns.detail.customerNote')}>{ret.customer_note || '—'}</Field>
              <Field label={t('webReturns.detail.staffNote')}>{ret.staff_note || '—'}</Field>
            </dl>
          </CardContent>
        </Card>
        <CustomerCard ret={ret} timeZone={timeZone} />
        <Card>
          <CardHeader><CardTitle>{t('webOrders.detail.refund')}</CardTitle></CardHeader>
          <CardContent>
            <dl className="flex flex-col gap-2 text-sm">
              {/* WR1: what the refund is made of — the items, then the delivery fee given back. */}
              {ret.items_amount !== undefined && hasDelivery && (
                <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1" data-testid="refund-breakdown">
                  <dt className="text-muted-foreground">{t('webReturns.detail.itemsRefund')}</dt>
                  <dd className="text-right font-mono">{money(ret.items_amount, c)}</dd>
                  <dt className="text-muted-foreground">{t('webReturns.detail.deliveryRefund')}</dt>
                  <dd className="text-right font-mono">{money(ret.shipping_refund ?? '0', c)}</dd>
                </div>
              )}
              <Field label={t('webOrders.col.amount')}><span className="font-mono" data-testid="refund-amount">{money(ret.refund_amount, c)}</span></Field>
              {hasDelivery && ret.items_amount === undefined && <Field label={t('webReturns.detail.includesDelivery')}><span className="font-mono">{money(ret.shipping_refund ?? '0', c)}</span></Field>}
              {/* CT3: an order on account: what came off the customer's dues; only the rest was paid back. */}
              {ret.status === 'refunded' && ret.on_account && !isZeroDecimal(ret.on_account.credited) && (
                <Field label={t('webReturns.detail.credited')}>
                  <span className="font-mono" data-testid="refund-credited">{money(ret.on_account.credited, c)}</span>
                  {!paidBack && ret.refunded_at && <span className="block text-xs font-normal text-muted-foreground">{formatDateTime(ret.refunded_at, timeZone)}{by(ret.refunded_by)}</span>}
                </Field>
              )}
              {ret.status === 'refunded' ? paidBack && (
                <Field label={t('webReturns.detail.paidBack')}>
                  {ret.on_account && <><span className="font-mono">{money(ret.on_account.payout, c)}</span> · </>}
                  {refundMethodLabel(ret.refund_method, ret.refund_method_label)}
                  {ret.refund_reference && <span className="font-mono text-muted-foreground"> · {ret.refund_reference}</span>}
                  {ret.refunded_at && <span className="block text-xs font-normal text-muted-foreground">{formatDateTime(ret.refunded_at, timeZone)}{by(ret.refunded_by)}</span>}
                </Field>
              ) : (
                <Field label={t('webReturns.detail.paidBack')}>{ret.status === 'rejected' || ret.status === 'cancelled' ? t('webReturns.detail.noRefund') : t('webReturns.detail.notYet')}</Field>
              )}
            </dl>
          </CardContent>
        </Card>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table aria-label={t('webReturns.detail.items')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('webOrders.col.item')}</TableHead>
              <TableHead className="hidden text-right sm:table-cell">{t('webReturns.detail.ordered')}</TableHead>
              {elsewhere && <TableHead className="hidden text-right sm:table-cell">{t('webReturns.detail.returnedElsewhere')}</TableHead>}
              <TableHead className="text-right">{t('webReturns.detail.thisReturn')}</TableHead>
              <TableHead className="text-right">{t('webOrders.col.amount')}</TableHead>
              {decided && <TableHead>{t('webReturns.detail.stock')}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {ret.lines.map((l) => (
              <TableRow key={l.id ?? l.order_line_id}>
                <TableCell>
                  <div className="flex items-center gap-3">
                    {l.image_url ? (
                      <img src={l.image_url} alt="" loading="lazy" className="size-10 shrink-0 rounded border object-cover" />
                    ) : (
                      <div aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded border bg-muted text-muted-foreground"><PackageIcon className="size-4" /></div>
                    )}
                    <div className="min-w-0">
                      <div className="font-medium">{lineName(l)}</div>
                      {l.sku && <div className="font-mono text-xs text-muted-foreground">{l.sku}</div>}
                      {l.unit_price && <div className="text-xs text-muted-foreground">{t('webReturns.detail.unitPrice', { price: money(l.unit_price, c) })}</div>}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">{l.ordered_quantity ? trimQuantity(l.ordered_quantity) : '—'}</TableCell>
                {elsewhere && <TableCell className="hidden text-right tabular-nums sm:table-cell" data-testid="line-elsewhere">{trimQuantity(l.returned_elsewhere ?? '0')}</TableCell>}
                <TableCell className="text-right font-medium tabular-nums">
                  {trimQuantity(l.quantity)}
                  {l.requested_quantity && trimQuantity(l.requested_quantity) !== trimQuantity(l.quantity) && <span className="block text-xs font-normal text-muted-foreground">{t('webReturns.detail.askedFor', { quantity: trimQuantity(l.requested_quantity) })}</span>}
                </TableCell>
                <TableCell className="text-right font-mono">{money(l.amount, c)}</TableCell>
                {decided && (
                  <TableCell data-testid="line-stock">
                    {l.restock ? <Badge variant="success">{l.restocked_quantity ? t('webReturns.detail.restockedQty', { quantity: trimQuantity(l.restocked_quantity) }) : t('webReturns.detail.restocked')}</Badge> : <Badge variant="outline">{t('webReturns.detail.writtenOff')}</Badge>}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <StaffNotesCard subjectId={ret.id} notes={ret.staff_notes} add={addNote} timeZone={timeZone} canManage={canNote} noteRef={noteRef} />
        <Card>
          <CardHeader><CardTitle>{t('webOrders.history.title')}</CardTitle></CardHeader>
          <CardContent><Timeline ret={ret} timeZone={timeZone} /></CardContent>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground max-md:hidden" data-testid="return-shortcuts">{t('webReturns.detail.shortcuts')}</p>

      {action && <ReturnActionDialog key={`${ret.id}-${action}`} ret={ret} action={action} onClose={() => setAction(null)} />}
    </div>
  )
}
