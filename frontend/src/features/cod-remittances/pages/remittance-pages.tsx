import { useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ArrowLeftIcon, ClipboardPasteIcon, DownloadIcon, Loader2Icon, PlusIcon, PrinterIcon, SearchIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { ExportMenu } from '@/components/common/export-menu'
import { PageTitle } from '@/components/common/page-head'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import {
  REMITTANCE_SORTS,
  useCodCandidatesQuery,
  useCodRemittanceQuery,
  useCodRemittancesQuery,
  useCreateCodRemittanceMutation,
  type CodCandidate,
  type CodRemittanceInput,
  type RemittanceMethod,
  type RemittanceSort,
} from '@/features/cod-remittances/api'
import { OutstandingCards } from '@/features/cod-remittances/components/outstanding-cards'
import { StatementDialog } from '@/features/cod-remittances/components/statement-dialog'
import {
  computedFee,
  courierName,
  FEE_MODES,
  feeError,
  formatDay,
  grossOf,
  invalidOrders,
  lineNumber,
  methodLabel,
  netOf,
  reasonLabel,
  receivedDifference,
  REMITTANCE_METHODS,
  remittanceCsv,
  remittanceFiltersFromSearchParams,
  remittanceFiltersToSearchParams,
  remittanceMethodLabel,
  todayIn,
  toRemittanceListParams,
  type FeeMode,
  type InvalidOrder,
  type RemittanceFilters,
} from '@/features/cod-remittances/remittances'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { useCouriersQuery } from '@/features/shipping/api'
import { sortCouriers } from '@/features/shipping/shipping'
import { usePageShortcuts } from '@/features/web-orders/order-shortcuts'
import { DATE_PRESETS, datePresetRange, formatDateTime, matchingDatePreset, PAGE_SIZES, type DatePreset, type PageSize } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { saveBlob } from '@/lib/api/download'
import { fieldErrorMap } from '@/lib/forms'
import { compareDecimal, isZeroDecimal, subtractDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useBackTo, useListState } from '@/lib/use-url-filters'
import { cn } from '@/lib/utils'

const ALL = 'all'
const CUSTOM = 'custom'
/** Server cap per remittance. */
const MAX_ORDERS = 500
/** Orders shown at once in the new form (all of the courier's are loaded). */
const CANDIDATES_PER_PAGE = 100

// ── List ─────────────────────────────────────────────────────────────────────

/** /cod-remittances — money couriers paid over for cash-on-delivery orders. */
export function CodRemittancesPage() {
  const { t, money } = useI18n()
  const me = useAuth()
  const timeZone = me.organization?.timezone
  const currency = me.organization?.base_currency
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = remittanceFiltersFromSearchParams(searchParams)
  const [search, setSearch] = useState(filters.search ?? '')
  const term = useDebouncedValue(search.trim())
  const params = toRemittanceListParams({ ...filters, search: term || undefined })
  const { data, error, isPending, refetch } = useCodRemittancesQuery(params)
  const couriers = useCouriersQuery()
  const listState = useListState()
  const update = (patch: Partial<RemittanceFilters>) => setSearchParams(remittanceFiltersToSearchParams({ ...filters, search: search.trim() || undefined, page: 1, ...patch }), { replace: true })
  const filtered = !!(filters.courierId || filters.from || filters.to || term)
  const datePreset = matchingDatePreset(filters.from, filters.to, timeZone)
  const totals = data?.totals

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('cod.list.title')}
        description={t('cod.list.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="codRemittances" title={t('cod.list.title')} query={params} disabled={!data?.items.length} /></PageItem>
            <PageItem id="create">
              {(words) => <Button asChild><Link to="/cod-remittances/new" state={listState}><PlusIcon data-icon="inline-start" /> {words(t('cod.list.new'))}</Link></Button>}
            </PageItem>
          </>
        }
      />

      <PagePart id="outstanding"><OutstandingCards currency={currency} listState={listState} /></PagePart>

      <PagePart id="filters">
        <PageItems className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
          <PageItem id="search">
            {(words) => (
              <div className="relative col-span-2 min-w-0 sm:min-w-56 sm:flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  aria-label={words(t('cod.list.search'))}
                  placeholder={words(t('cod.list.searchPlaceholder'))}
                  className="pl-8"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value)
                    if (filters.page !== 1) update({ search: e.target.value.trim() || undefined })
                  }}
                />
              </div>
            )}
          </PageItem>
          <PageItem id="courier">
            <Select value={filters.courierId ?? ALL} onValueChange={(v) => update({ courierId: v === ALL ? null : v })}>
              <SelectTrigger className="w-full sm:w-44" aria-label={t('webOrders.filter.courier')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('webOrders.filter.allCouriers')}</SelectItem>
                {sortCouriers(couriers.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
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
            <Select value={filters.sort ?? '-number'} onValueChange={(v) => update({ sort: v === '-number' ? undefined : (v as RemittanceSort) })}>
              <SelectTrigger className="w-full sm:w-48" aria-label={t('webOrders.list.sort')}><SelectValue /></SelectTrigger>
              <SelectContent>
                {REMITTANCE_SORTS.map((o) => <SelectItem key={o} value={o}>{t(`cod.sort.${o}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="from">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rem-from">{words(t('cod.list.receivedFrom'))}</Label>
                <Input id="rem-from" type="date" className="w-full sm:w-40" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
              </div>
            )}
          </PageItem>
          <PageItem id="to">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="rem-to">{words(t('webOrders.filter.to'))}</Label>
                <Input id="rem-to" type="date" className="w-full sm:w-40" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
              </div>
            )}
          </PageItem>
          {filtered && (
            <PageItem id="clear">
              {(words) => (
                <Button
                  variant="ghost"
                  className="justify-self-start"
                  onClick={() => {
                    setSearch('')
                    setSearchParams(remittanceFiltersToSearchParams({ page: 1, courierId: null, from: '', to: '', sort: filters.sort, perPage: filters.perPage }), { replace: true })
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
        {isPending ? (
          <LoadingState rows={5} label={t('cod.list.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState
            title={filtered ? t('cod.list.noMatch') : t('cod.list.empty')}
            description={filtered ? undefined : t('cod.list.emptyHint')}
          />
        ) : (
          <>
            {totals && (
              <PagePart id="summary">
                <dl className="flex flex-wrap gap-x-6 gap-y-1 rounded-md border bg-card px-4 py-2 text-sm" aria-label={t('cod.list.totals')} data-testid="remittance-totals">
                  <InDesignOrder>
                    <PageItem id="count">{(words) => <div className="flex gap-1.5"><dt className="text-muted-foreground">{words(t('cod.list.count'))}</dt><dd className="font-medium tabular-nums">{totals.count}</dd></div>}</PageItem>
                    <PageItem id="gross">{(words) => <div className="flex gap-1.5"><dt className="text-muted-foreground">{words(t('cod.col.gross'))}</dt><dd className="font-mono">{money(totals.gross_amount, currency)}</dd></div>}</PageItem>
                    <PageItem id="fee">{(words) => <div className="flex gap-1.5"><dt className="text-muted-foreground">{words(t('cod.col.fee'))}</dt><dd className="font-mono">{money(totals.fee_amount, currency)}</dd></div>}</PageItem>
                    <PageItem id="net">{(words) => <div className="flex gap-1.5"><dt className="text-muted-foreground">{words(t('cod.col.net'))}</dt><dd className="font-mono font-semibold">{money(totals.net_amount, currency)}</dd></div>}</PageItem>
                  </InDesignOrder>
                </dl>
              </PagePart>
            )}
            <div className="overflow-x-auto rounded-md border bg-card">
              <Table aria-label={t('cod.list.title')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="remittance">{t('cod.col.remittance')}</TableHead>
                    <TableHead column="courier">{t('webOrders.detail.courier')}</TableHead>
                    <TableHead column="reference" className="hidden md:table-cell">{t('cod.col.reference')}</TableHead>
                    <TableHead column="received" className="hidden sm:table-cell">{t('cod.col.received')}</TableHead>
                    <TableHead column="gross" className="hidden text-right lg:table-cell">{t('cod.col.gross')}</TableHead>
                    <TableHead column="fee" className="hidden text-right lg:table-cell">{t('cod.col.fee')}</TableHead>
                    <TableHead column="net" className="text-right">{t('cod.col.net')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell column="remittance">
                        <Link to={`/cod-remittances/${r.id}`} state={listState} className="font-mono text-sm underline-offset-4 hover:underline">{r.number}</Link>
                        <div className="text-xs text-muted-foreground">
                          {remittanceMethodLabel(r.method, r.method_label)}
                          {r.order_count !== undefined && ` · ${t('cod.orders', { count: r.order_count })}`}
                        </div>
                      </TableCell>
                      <TableCell column="courier" className="text-sm">{courierName(r)}</TableCell>
                      <TableCell column="reference" className="hidden font-mono text-sm md:table-cell">{r.reference ?? '—'}</TableCell>
                      <TableCell column="received" className="hidden text-sm whitespace-nowrap sm:table-cell">{formatDay(r.received_at, timeZone)}</TableCell>
                      <TableCell column="gross" className="hidden text-right font-mono whitespace-nowrap lg:table-cell">{money(r.gross_amount)}</TableCell>
                      <TableCell column="fee" className="hidden text-right font-mono whitespace-nowrap lg:table-cell">{money(r.fee_amount)}</TableCell>
                      <TableCell column="net" className="text-right font-mono whitespace-nowrap">{money(r.net_amount, r.currency ?? currency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination">
              <div className="flex flex-col gap-2">
                <PaginationBar pagination={data.pagination} onPageChange={(page) => update({ page })} />
                <Select value={String(filters.perPage ?? PAGE_SIZES[0])} onValueChange={(v) => update({ perPage: Number(v) === PAGE_SIZES[0] ? undefined : (Number(v) as PageSize) })}>
                  <SelectTrigger size="sm" className="ms-auto w-36" aria-label={t('cod.list.perPage')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{t('webOrders.list.perPageOption', { count: n })}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

// ── New ──────────────────────────────────────────────────────────────────────

type Draft = { fee: string; feeMode: FeeMode; received: string; method: RemittanceMethod; reference: string; receivedAt: string; note: string }

const CANDIDATE_SORTS = ['delivered', '-delivered', '-amount', 'amount', 'number'] as const
type CandidateSort = (typeof CANDIDATE_SORTS)[number]

function sortCandidates(rows: CodCandidate[], sort: CandidateSort): CodCandidate[] {
  const by = {
    delivered: (a: CodCandidate, b: CodCandidate) => (a.delivered_at ?? '').localeCompare(b.delivered_at ?? ''),
    '-delivered': (a: CodCandidate, b: CodCandidate) => (b.delivered_at ?? '').localeCompare(a.delivered_at ?? ''),
    '-amount': (a: CodCandidate, b: CodCandidate) => compareDecimal(b.amount, a.amount),
    amount: (a: CodCandidate, b: CodCandidate) => compareDecimal(a.amount, b.amount),
    number: (a: CodCandidate, b: CodCandidate) => a.number.localeCompare(b.number),
  }[sort]
  return [...rows].sort(by)
}

function matches(o: CodCandidate, term: string): boolean {
  if (!term) return true
  const needle = term.toLowerCase()
  return [o.number, o.tracking_number, o.contact_name, o.contact_phone].some((v) => (v ?? '').toLowerCase().includes(needle))
}

/** /cod-remittances/new — courier → its delivered unpaid COD orders → amounts → check → record. */
export function NewCodRemittancePage() {
  const { t, money } = useI18n()
  const me = useAuth()
  const navigate = useNavigate()
  const back = useBackTo('/cod-remittances')
  const [searchParams] = useSearchParams()
  const timeZone = me.organization?.timezone
  const currency = me.organization?.base_currency
  const today = todayIn(timeZone)
  const couriers = useCouriersQuery()
  const create = useCreateCodRemittanceMutation()
  const idempotency = useIdempotencyKey()

  // CR1: "Record payment" on a courier's card opens the form with that courier chosen.
  const [courierId, setCourierId] = useState(() => searchParams.get('courier_id') ?? '')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<CandidateSort>('delivered')
  // Selected orders keep their amounts so the running total spans pages and searches.
  const [selected, setSelected] = useState<Map<string, CodCandidate>>(new Map())
  const [blankDraft] = useState<Draft>(() => ({ fee: '0.00', feeMode: 'amount', received: '', method: 'bank_transfer', reference: '', receivedAt: today, note: '' }))
  const [draft, setDraft] = useState<Draft>(blankDraft)
  // UX-WO-02: ticked orders are not cleared by a courier change or by leaving without a question.
  const [switchTo, setSwitchTo] = useState<string | null>(null)
  const leavingRef = useRef(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [invalid, setInvalid] = useState<InvalidOrder[]>([])
  const [tried, setTried] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [focus, setFocus] = useState(-1)

  const candidates = useCodCandidatesQuery(courierId || null)
  const showCandidates = !!courierId
  const all = candidates.data?.orders ?? []
  const shown = sortCandidates(all.filter((o) => matches(o, search.trim())), sort)
  const lastPage = Math.max(1, Math.ceil(shown.length / CANDIDATES_PER_PAGE))
  const currentPage = Math.min(page, lastPage)
  const rows = shown.slice((currentPage - 1) * CANDIDATES_PER_PAGE, currentPage * CANDIDATES_PER_PAGE)
  const gross = grossOf([...selected.values()].map((o) => o.amount))
  const feeValue = computedFee(draft.feeMode, draft.fee, gross, selected.size)
  const fee = feeValue === null ? (draft.feeMode === 'percent' ? t('cod.error.percent') : t('cod.error.fee')) : feeError(feeValue, gross)
  const net = netOf(gross, feeValue ?? '0')
  const difference = receivedDifference(draft.received, net)
  const invalidById = new Map(invalid.map((o) => [o.id, o]))
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))

  const dirty = selected.size > 0 || JSON.stringify(draft) !== JSON.stringify(blankDraft)
  const askCourier = (id: string) => {
    if (id === courierId) return
    if (selected.size > 0) setSwitchTo(id)
    else chooseCourier(id)
  }
  const chooseCourier = (id: string) => {
    setCourierId(id)
    setPage(1)
    setSearch('')
    setFocus(-1)
    setSelected(new Map())
    setInvalid([])
  }

  const toggle = (row: CodCandidate, on: boolean) =>
    setSelected((current) => {
      const next = new Map(current)
      if (on) next.set(row.id, row)
      else next.delete(row.id)
      return next
    })
  const selectMany = (list: CodCandidate[], on: boolean) =>
    setSelected((current) => {
      const next = new Map(current)
      for (const r of list) {
        if (on) next.set(r.id, r)
        else next.delete(r.id)
      }
      return next
    })

  const pageAllSelected = rows.length > 0 && rows.every((r) => selected.has(r.id))
  const pageSomeSelected = rows.some((r) => selected.has(r.id)) && !pageAllSelected
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.id))

  const dropInvalid = () => {
    setSelected((current) => {
      const next = new Map(current)
      for (const o of invalid) next.delete(o.id)
      return next
    })
    setInvalid([])
  }

  const tooMany = selected.size > MAX_ORDERS
  const dateError = !draft.receivedAt ? t('cod.error.required') : draft.receivedAt > today ? t('cod.error.future') : null
  const canSubmit = !!courierId && selected.size > 0 && !tooMany && !fee && !dateError && !create.isPending

  // CR1: Record first shows what will be booked; the remittance cannot be undone.
  const ask = (e?: FormEvent) => {
    e?.preventDefault()
    setTried(true)
    if (canSubmit) setConfirming(true)
  }
  const record = () => {
    if (!canSubmit || feeValue === null) return
    const input: CodRemittanceInput = {
      courier_id: courierId,
      reference: draft.reference.trim() || null,
      received_at: draft.receivedAt,
      method: draft.method,
      fee_amount: feeValue,
      order_ids: [...selected.keys()].sort(),
      note: draft.note.trim() || null,
    }
    setErrors({})
    setInvalid([])
    create.mutate(
      { input, idempotencyKey: idempotency.keyFor(input) },
      {
        onSuccess: (remittance) => {
          idempotency.settle()
          setConfirming(false)
          toast.success(t('cod.new.recorded', { number: remittance.number, count: selected.size }))
          leavingRef.current = true
          void navigate(`/cod-remittances/${remittance.id}`, { state: { back } })
        },
        onError: (error) => {
          idempotency.settle(error)
          setConfirming(false)
          const refused = invalidOrders(error)
          if (refused.length > 0) {
            setInvalid(refused)
            return
          }
          if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
            setErrors(fieldErrorMap(error))
            return
          }
          toast.error(errorMessage(error))
          if (isRetryable(error)) toast.message(t('webOrders.retrySafely'))
        },
      },
    )
  }

  // CR1: / search, J / K move through the orders, X ticks; Ctrl + Enter records (form below).
  usePageShortcuts((key, e) => {
    if (!showCandidates) return
    if (key === '/') {
      e.preventDefault()
      searchRef.current?.focus()
    } else if (key === 'j' || key === 'k') {
      if (rows.length === 0) return
      const next = key === 'j' ? Math.min(rows.length - 1, focus + 1) : Math.max(0, focus < 0 ? 0 : focus - 1)
      setFocus(next)
      document.querySelector<HTMLElement>(`[data-candidate-id="${rows[next]!.id}"]`)?.scrollIntoView?.({ block: 'nearest' })
    } else if (key === 'x' && focus >= 0 && rows[focus]) {
      const row = rows[focus]!
      toggle(row, !selected.has(row.id))
    }
  })
  const onFormKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      ask()
    }
  }

  const courierList = sortCouriers(couriers.data ?? [])
  const courier = courierList.find((c) => c.id === courierId)
  const offPage = invalid.filter((o) => !rows.some((r) => r.id === o.id))
  const feeFromReceived = draft.received.trim() && difference !== null ? subtractDecimal(gross, draft.received.trim(), 2) : null

  return (
    <form noValidate onSubmit={ask} onKeyDown={onFormKey} className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
      <ConfirmDialog
        open={switchTo !== null}
        onOpenChange={(open) => { if (!open) setSwitchTo(null) }}
        title={t('cod.new.switchTitle', { courier: courierList.find((c) => c.id === switchTo)?.name ?? '' })}
        description={t('cod.new.switchText', { count: selected.size })}
        confirmLabel={t('cod.new.switch')}
        onConfirm={() => { const id = switchTo; setSwitchTo(null); if (id) chooseCourier(id) }}
      />
      {courierId && <StatementDialog courierId={courierId} open={pasting} onOpenChange={setPasting} onApply={(ids) => {
        const byId = new Map(all.map((o) => [o.id, o]))
        selectMany(ids.map((id) => byId.get(id)).filter((o): o is CodCandidate => !!o), true)
        toast.success(t('cod.statement.ticked', { count: ids.length }))
      }} />}
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={t('cod.back')}><Link to={back}><ArrowLeftIcon /></Link></Button>
        <h1 className="text-2xl font-semibold tracking-tight"><PageTitle>{t('cod.new.title')}</PageTitle></h1>
      </div>

      <Card>
        <CardHeader><CardTitle>{t('cod.new.stepCourier')}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Label htmlFor="rem-courier">{t('cod.new.courierThatPaid')}</Label>
          {couriers.isPending ? (
            <LoadingState rows={1} label={t('webOrders.ship.loadingCouriers')} />
          ) : couriers.error ? (
            <ErrorState error={couriers.error} onRetry={() => couriers.refetch()} />
          ) : courierList.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('cod.new.noCouriers')}</p>
          ) : (
            <Select value={courierId} onValueChange={askCourier}>
              <SelectTrigger id="rem-courier" className="w-full sm:w-72"><SelectValue placeholder={t('webOrders.ship.chooseCourier')} /></SelectTrigger>
              <SelectContent>
                {courierList.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}{!c.is_active && ` ${t('webOrders.filter.inactive')}`}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </CardContent>
      </Card>

      {showCandidates && (
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{t('cod.new.stepOrders')}</CardTitle>
            <Button type="button" size="sm" variant="outline" onClick={() => setPasting(true)} disabled={all.length === 0}>
              <ClipboardPasteIcon data-icon="inline-start" /> {t('cod.statement.button')}
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">{t('cod.new.ordersHint')}</p>
            {invalid.length > 0 && (
              <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                <p className="font-medium">{t('cod.new.invalid', { count: invalid.length })}</p>
                {offPage.length > 0 && (
                  <ul className="list-inside list-disc">
                    {offPage.map((o) => <li key={o.id}>{o.number ?? o.id}: {reasonLabel(o.reason)}</li>)}
                  </ul>
                )}
                <Button type="button" size="sm" variant="outline" className="self-start" onClick={dropInvalid}>{t('cod.new.dropInvalid')}</Button>
              </div>
            )}
            {candidates.isPending ? (
              <LoadingState rows={4} label={t('cod.new.loadingOrders')} />
            ) : candidates.error ? (
              <ErrorState error={candidates.error} onRetry={() => candidates.refetch()} />
            ) : all.length === 0 ? (
              <EmptyState title={t('cod.new.nothing')} description={t('cod.new.nothingHint')} />
            ) : (
              <>
                {candidates.data.truncated && <p role="note" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">{t('cod.new.truncated', { shown: all.length, count: candidates.data.total })}</p>}
                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <div className="relative col-span-2 min-w-0 sm:min-w-56 sm:flex-1">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input
                      ref={searchRef}
                      aria-label={t('cod.new.search')}
                      aria-keyshortcuts="/"
                      placeholder={t('cod.new.searchPlaceholder')}
                      className="pl-8"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value)
                        setPage(1)
                        setFocus(-1)
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') e.currentTarget.blur()
                        // Enter in the search box never submits the form.
                        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) e.preventDefault()
                      }}
                    />
                  </div>
                  <Select value={sort} onValueChange={(v) => { setSort(v as CandidateSort); setPage(1); setFocus(-1) }}>
                    <SelectTrigger className="w-full sm:w-52" aria-label={t('cod.new.sort')}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {CANDIDATE_SORTS.map((o) => <SelectItem key={o} value={o}>{t(`cod.new.sortOption.${o}`)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button type="button" size="sm" variant="ghost" onClick={() => selectMany(shown, !allShownSelected)} disabled={shown.length === 0}>
                    {allShownSelected ? t('cod.new.unselectAll', { count: shown.length }) : t('cod.new.selectAll', { count: shown.length })}
                  </Button>
                </div>
                <div className="overflow-x-auto rounded-md border">
                  <Table aria-label={t('cod.new.ordersTable')}>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox aria-label={t('webOrders.board.selectPage')} checked={pageAllSelected ? true : pageSomeSelected ? 'indeterminate' : false} onCheckedChange={(v) => selectMany(rows, v === true)} />
                        </TableHead>
                        <TableHead>{t('webOrders.col.order')}</TableHead>
                        <TableHead className="hidden sm:table-cell">{t('cod.new.delivered')}</TableHead>
                        <TableHead className="hidden md:table-cell">{t('webOrders.col.customer')}</TableHead>
                        <TableHead className="text-right">{t('cod.new.due')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.length === 0 && (
                        <TableRow><TableCell colSpan={5} className="text-center text-sm text-muted-foreground">{t('cod.new.noMatch')}</TableCell></TableRow>
                      )}
                      {rows.map((o, i) => {
                        const refused = invalidById.get(o.id)
                        const focused = focus === i
                        const partly = !isZeroDecimal(o.paid_total)
                        return (
                          <TableRow key={o.id} data-candidate-id={o.id} data-focused={focused || undefined} data-state={selected.has(o.id) ? 'selected' : undefined} className={cn(focused && 'outline-2 -outline-offset-2 outline-primary')}>
                            <TableCell>
                              <Checkbox aria-label={t('webOrders.board.selectOrder', { number: o.number })} checked={selected.has(o.id)} onCheckedChange={(v) => toggle(o, v === true)} aria-describedby={refused ? `refused-${o.id}` : undefined} />
                            </TableCell>
                            <TableCell>
                              <span className="font-mono text-sm">{o.number}</span>
                              {o.tracking_number && <div className="font-mono text-xs text-muted-foreground">{o.tracking_number}</div>}
                              {refused && <div id={`refused-${o.id}`} className="text-xs font-medium text-destructive" data-testid="invalid-reason">{reasonLabel(refused.reason)}</div>}
                            </TableCell>
                            <TableCell className="hidden text-sm whitespace-nowrap sm:table-cell">{o.delivered_at ? formatDateTime(o.delivered_at, timeZone) : '—'}</TableCell>
                            <TableCell className="hidden text-sm md:table-cell">
                              {o.contact_name}
                              {o.contact_phone && <div className="text-xs text-muted-foreground">{o.contact_phone}</div>}
                            </TableCell>
                            <TableCell className="text-right font-mono whitespace-nowrap">
                              {money(o.amount, o.currency)}
                              {partly && <div className="text-xs font-normal whitespace-normal text-muted-foreground">{t('cod.new.ofTotal', { total: money(o.total, o.currency) })}</div>}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
                {lastPage > 1 && (
                  <PaginationBar pagination={{ current_page: currentPage, per_page: CANDIDATES_PER_PAGE, total: shown.length, last_page: lastPage }} onPageChange={(p) => { setPage(p); setFocus(-1) }} />
                )}
                <p className="text-xs text-muted-foreground max-md:hidden" data-testid="candidate-shortcuts">{t('cod.new.shortcuts')}</p>
              </>
            )}
            <p className="text-sm" aria-live="polite" data-testid="running-total">
              <span className="font-medium">{t('cod.new.selected', { count: selected.size })}</span> · {t('cod.new.collected')}{' '}
              <span className="font-mono font-semibold">{money(gross, currency)}</span>
            </p>
            {tooMany && <p role="alert" className="text-sm text-destructive">{t('cod.new.tooMany', { max: MAX_ORDERS })}</p>}
            {tried && selected.size === 0 && <p role="alert" className="text-sm text-destructive">{t('cod.new.selectOne')}</p>}
          </CardContent>
        </Card>
      )}

      {showCandidates && (
        <Card>
          <CardHeader><CardTitle>{t('cod.new.stepPayment')}</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rem-fee-mode">{t('cod.fee.mode')}</Label>
              <Select value={draft.feeMode} onValueChange={(v) => set({ feeMode: v as FeeMode, fee: v === 'amount' ? '0.00' : '' })}>
                <SelectTrigger id="rem-fee-mode" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {FEE_MODES.map((m) => <SelectItem key={m} value={m}>{t(`cod.fee.modeOption.${m}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <FormField
              label={draft.feeMode === 'percent' ? t('cod.fee.percent') : draft.feeMode === 'per_order' ? t('cod.fee.perOrder', { currency: currency ?? '' }) : currency ? t('cod.new.feeCurrency', { currency }) : t('cod.amounts.fee')}
              error={(tried || (draft.fee !== '0.00' && draft.fee !== '') ? fee : null) ?? errors.fee_amount}
              hint={draft.feeMode === 'amount' ? t('cod.new.feeHint') : feeValue !== null ? t('cod.fee.computed', { fee: money(feeValue, currency) }) : t('cod.new.feeHint')}
            >
              <Input inputMode="decimal" className="font-mono" value={draft.fee} onChange={(e) => set({ fee: e.target.value })} />
            </FormField>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rem-method">{t('cod.new.receivedBy')}</Label>
              <Select value={draft.method} onValueChange={(v) => set({ method: v as RemittanceMethod })}>
                <SelectTrigger id="rem-method" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {REMITTANCE_METHODS.map((m) => <SelectItem key={m} value={m}>{methodLabel(m)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <FormField label={t('cod.new.statementNo')} error={errors.reference}>
              <Input maxLength={60} value={draft.reference} onChange={(e) => set({ reference: e.target.value })} />
            </FormField>
            <FormField label={t('cod.new.receivedOn')} error={(tried ? dateError : null) ?? errors.received_at}>
              <Input type="date" max={today} value={draft.receivedAt} onChange={(e) => set({ receivedAt: e.target.value })} />
            </FormField>
            {/* CR1: what actually arrived, checked against the net before saving (not sent). */}
            <FormField label={t('cod.received.label', { currency: currency ?? '' })} hint={t('cod.received.hint')}>
              <Input inputMode="decimal" className="font-mono" value={draft.received} onChange={(e) => set({ received: e.target.value })} />
            </FormField>
            <FormField label={t('webOrders.form.noteOptional')} error={errors.note} className="sm:col-span-2">
              <Textarea rows={2} maxLength={500} value={draft.note} onChange={(e) => set({ note: e.target.value })} />
            </FormField>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm sm:max-w-sm" aria-label={t('cod.amounts.label')}>
                <dt className="text-muted-foreground">{t('cod.amounts.gross')}</dt><dd className="text-right font-mono">{money(gross)}</dd>
                <dt className="text-muted-foreground">{t('cod.amounts.fee')}</dt><dd className="text-right font-mono" data-testid="fee-amount">−{money(fee || feeValue === null ? '0' : feeValue)}</dd>
                <dt className="font-semibold">{t('cod.amounts.net')}</dt><dd className="text-right font-mono font-semibold" data-testid="net-amount">{money(fee ? gross : net, currency)}</dd>
              </dl>
              {difference !== null && !fee && (
                <div role="status" data-testid="received-check" className={cn('flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm sm:max-w-xl', isZeroDecimal(difference) ? 'border-success/40 bg-success/10' : 'border-warning/40 bg-warning/10')}>
                  <span>
                    {isZeroDecimal(difference)
                      ? t('cod.received.matches')
                      : difference.startsWith('-')
                        ? t('cod.received.short', { amount: money(difference.slice(1), currency) })
                        : t('cod.received.more', { amount: money(difference, currency) })}
                  </span>
                  {!isZeroDecimal(difference) && feeFromReceived && !feeFromReceived.startsWith('-') && (
                    <Button type="button" size="sm" variant="outline" onClick={() => set({ feeMode: 'amount', fee: feeFromReceived })}>
                      {t('cod.received.useAsFee', { fee: money(feeFromReceived, currency) })}
                    </Button>
                  )}
                </div>
              )}
            </div>
            {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
            {Object.entries(errors).filter(([k]) => k.startsWith('order_ids')).slice(0, 1).map(([k, m]) => <p key={k} role="alert" className="text-sm text-destructive sm:col-span-2">{m}</p>)}
            <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-2">
              <span className="me-auto text-xs text-muted-foreground max-md:hidden">{t('cod.new.saveKey')}</span>
              <Button asChild variant="outline"><Link to="/cod-remittances">{t('common.cancel')}</Link></Button>
              <Button type="submit" disabled={create.isPending || selected.size === 0} aria-keyshortcuts="Control+Enter">
                {create.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {t('cod.new.submit')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={confirming} onOpenChange={(open) => { if (!open && !create.isPending) setConfirming(false) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('cod.confirm.title')}</DialogTitle>
            <DialogDescription>{t('cod.confirm.description')}</DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm" data-testid="confirm-summary">
            <dt className="text-muted-foreground">{t('webOrders.detail.courier')}</dt><dd className="text-right">{courier?.name ?? '—'}</dd>
            <dt className="text-muted-foreground">{t('webOrders.col.order')}</dt><dd className="text-right tabular-nums">{t('cod.orders', { count: selected.size })}</dd>
            <dt className="text-muted-foreground">{t('cod.amounts.gross')}</dt><dd className="text-right font-mono">{money(gross, currency)}</dd>
            <dt className="text-muted-foreground">{t('cod.amounts.fee')}</dt><dd className="text-right font-mono">−{money(feeValue ?? '0', currency)}</dd>
            <dt className="font-semibold">{t('cod.amounts.net')}</dt><dd className="text-right font-mono font-semibold">{money(net, currency)}</dd>
            {difference !== null && !isZeroDecimal(difference) && (
              <>
                <dt className="text-muted-foreground">{t('cod.confirm.received')}</dt>
                <dd className="text-right font-mono text-warning-foreground">{money(draft.received.trim(), currency)}</dd>
              </>
            )}
          </dl>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={create.isPending}>{t('common.cancel')}</Button>
            <Button onClick={record} disabled={create.isPending}>
              {create.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('cod.new.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  )
}

// ── Detail ───────────────────────────────────────────────────────────────────

/** A label and its value. The `<div>` around them is the item's own: a page design sets its width there. */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium break-words">{children}</dd>
    </>
  )
}

/** /cod-remittances/:remittanceId — a recorded remittance and the orders it paid. */
export function CodRemittancePage() {
  const { t, money } = useI18n()
  const { remittanceId } = useParams()
  const back = useBackTo('/cod-remittances', ['/web-orders/'])
  const me = useAuth()
  const timeZone = me.organization?.timezone
  const currency = me.organization?.base_currency
  const { data: r, error, isPending, refetch } = useCodRemittanceQuery(remittanceId)

  if (isPending) return <PagePart id="orders"><LoadingState rows={6} label={t('cod.detail.loading')} /></PagePart>
  if (error) return <PagePart id="orders"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  const c = r.currency ?? currency
  const { expense } = r
  const by = r.created_by ? (typeof r.created_by === 'string' ? r.created_by : r.created_by.name) : null
  const download = () =>
    saveBlob(
      new Blob([remittanceCsv(r, { order: t('webOrders.col.order'), tracking: t('cod.detail.tracking'), customer: t('webOrders.col.customer'), phone: t('webOrders.detail.phone'), delivered: t('cod.new.delivered'), amount: t('webOrders.col.amount'), total: t('cod.detail.total') })], { type: 'text/csv;charset=utf-8' }),
      `${r.number}.csv`,
    )

  return (
    <PageLayout className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('cod.back')}><Link to={back}><ArrowLeftIcon /></Link></Button></PageItem>
            <h1 className="font-mono text-2xl font-semibold tracking-tight">{r.number}</h1>
            <PageItem id="recorded">{(words) => <Badge variant="success">{words(t('cod.detail.recorded'))}</Badge>}</PageItem>
          </div>
          <PageItems className="flex flex-wrap gap-2">
            <PageItem id="print">{(words) => <Button asChild variant="outline"><Link to={`/cod-remittances/${r.id}/print`}><PrinterIcon data-icon="inline-start" /> {words(t('cod.print.button'))}</Link></Button>}</PageItem>
            <PageItem id="csv">{(words) => <Button variant="outline" onClick={download}><DownloadIcon data-icon="inline-start" /> {words(t('cod.detail.csv'))}</Button>}</PageItem>
          </PageItems>
        </div>
      </PagePart>
      <PageLayout className="grid gap-6 md:grid-cols-2">
        <PagePart id="details">
          <Card>
            <CardHead title={t('cod.col.remittance')} />
            <CardContent>
              <PageFields as="dl" className="flex flex-col gap-2 text-sm">
                <PageItem id="courier">{(words) => <div><Field label={words(t('webOrders.detail.courier'))}>{courierName(r)}</Field></div>}</PageItem>
                <PageItem id="statement_no">{(words) => <div><Field label={words(t('cod.detail.statementNo'))}>{r.reference ?? '—'}</Field></div>}</PageItem>
                <PageItem id="received">{(words) => <div><Field label={words(t('cod.col.received'))}>{formatDay(r.received_at, timeZone)} · {remittanceMethodLabel(r.method, r.method_label)}</Field></div>}</PageItem>
                {(by || r.created_at) && (
                  <PageItem id="recorded">{(words) => <div><Field label={words(t('cod.detail.recorded'))}>{[r.created_at ? formatDateTime(r.created_at, timeZone) : null, by].filter(Boolean).join(' · ')}</Field></div>}</PageItem>
                )}
                {r.note && <PageItem id="note">{(words) => <div><Field label={words(t('cod.detail.note'))}>{r.note}</Field></div>}</PageItem>}
                {expense && <PageItem id="fee_expense">{(words) => <div><Field label={words(t('cod.detail.feeExpense'))}><span className="font-mono">{expense.number ?? '—'}</span></Field></div>}</PageItem>}
              </PageFields>
            </CardContent>
          </Card>
        </PagePart>
        <PagePart id="amounts">
          <Card>
            <CardHead title={t('cod.detail.amounts')} />
            <CardContent>
              <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm" aria-label={t('cod.amounts.label')}>
                <InDesignOrder>
                  <PageItem id="gross">{(words) => <><dt className="text-muted-foreground">{words(t('cod.amounts.gross'))}</dt><dd className="text-right font-mono">{money(r.gross_amount)}</dd></>}</PageItem>
                  <PageItem id="fee">{(words) => <><dt className="text-muted-foreground">{words(t('cod.amounts.fee'))}</dt><dd className="text-right font-mono">−{money(r.fee_amount)}</dd></>}</PageItem>
                  <PageItem id="net">{(words) => <><dt className="font-semibold">{words(t('cod.amounts.net'))}</dt><dd className="text-right font-mono font-semibold" data-testid="net-amount">{money(r.net_amount, c)}</dd></>}</PageItem>
                </InDesignOrder>
              </dl>
              <PageItem id="note">{(words) => <p className="mt-3 text-xs text-muted-foreground">{words(t('cod.detail.final'))}</p>}</PageItem>
            </CardContent>
          </Card>
        </PagePart>
      </PageLayout>
      <PagePart id="orders">
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={t('cod.detail.orders')}>
            <TableHeader>
              <TableRow>
                <TableHead column="order">{t('webOrders.col.order')}</TableHead>
                <TableHead column="tracking" className="hidden lg:table-cell">{t('cod.detail.tracking')}</TableHead>
                <TableHead column="customer" className="hidden sm:table-cell">{t('webOrders.col.customer')}</TableHead>
                <TableHead column="delivered" className="hidden md:table-cell">{t('webOrders.status.delivered')}</TableHead>
                <TableHead column="amount" className="text-right">{t('webOrders.col.amount')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.lines.map((l) => (
                <TableRow key={l.order_id ?? `deleted-${lineNumber(l)}`}>
                  <TableCell column="order">
                    {l.order_id ? (
                      <Link to={`/web-orders/${l.order_id}`} className="font-mono text-sm underline-offset-4 hover:underline">{lineNumber(l)}</Link>
                    ) : (
                      <span className="font-mono text-sm">{lineNumber(l)} <span className="font-sans text-xs text-muted-foreground">({t('cod.detail.orderDeleted')})</span></span>
                    )}
                  </TableCell>
                  <TableCell column="tracking" className="hidden font-mono text-xs lg:table-cell">{l.tracking_number ?? '—'}</TableCell>
                  <TableCell column="customer" className="hidden text-sm sm:table-cell">
                    {l.contact_name ?? '—'}
                    {l.contact_phone && <div className="text-xs text-muted-foreground">{l.contact_phone}</div>}
                  </TableCell>
                  <TableCell column="delivered" className="hidden text-sm whitespace-nowrap md:table-cell">{formatDateTime(l.delivered_at, timeZone)}</TableCell>
                  <TableCell column="amount" className="text-right font-mono">{money(l.amount, c)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </PagePart>
    </PageLayout>
  )
}
