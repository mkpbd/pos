import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeftIcon, BanIcon, ClipboardCheckIcon, EyeOffIcon, Loader2Icon, PlayIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ExportMenu } from '@/components/common/export-menu'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { AddCountDialog, BatchCountDialog, CountInput, PostStocktakeDialog, ScanBox, type BatchRequest } from '@/features/inventory/components/stocktake-count'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import {
  linesQuery,
  SCOPE_LABELS,
  STOCKTAKE_STATUS,
  stocktakeVariantLabel,
  useClearCountMutation,
  useCreateStocktakeMutation,
  useStocktakeActionMutation,
  useStocktakeLinesQuery,
  useStocktakeQuery,
  useStocktakesQuery,
  type LinesFilter,
  type Stocktake,
  type StocktakeLine,
  type StocktakeScope,
  type StocktakeStatus,
} from '@/features/inventory/stocktake-api'
import type { Product } from '@/features/products/api'
import { useLocationsQuery } from '@/features/inventory/locations-api'
import { api, ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import type { AdminTranslate } from '@/i18n/types'
import { currentI18n, useI18n, useT } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'

const ALL = 'all'
const STATUSES = Object.keys(STOCKTAKE_STATUS) as StocktakeStatus[]
const formatDate = (value: string | null) => (value ? currentI18n().dateTime(value) : '—')
const statusLabel = (t: AdminTranslate, status: StocktakeStatus) => enumLabel(t, 'inventory.stocktakes.status', status, STOCKTAKE_STATUS[status].label)
const scopeLabel = (t: AdminTranslate, scope: StocktakeScope) => enumLabel(t, 'inventory.stocktakes.scope', scope, SCOPE_LABELS[scope])

/** /inventory/stocktakes — counting sessions of each store. */
export function StocktakesPage() {
  const t = useT()
  const can = useCan()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<string>(ALL)
  const [storeId, setStoreId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const { data, error, isPending, refetch } = useStocktakesQuery({ page, status: status === ALL ? undefined : (status as StocktakeStatus), store_id: storeId ?? undefined })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('inventory.title')}
        description={t('inventory.stocktakes.description')}
        actions={can('inventory.stocktake') && <PageItem id="create">{(words) => <Button onClick={() => setCreating(true)}><PlusIcon data-icon="inline-start" /> {words(t('inventory.stocktakes.new'))}</Button>}</PageItem>}
      />
      <SectionTabs tabs={INVENTORY_TABS} label={t('inventory.sections')} />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center gap-2">
          <PageItem id="status">
            <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
              <SelectTrigger className="w-40" aria-label={t('inventory.filterStatus')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('inventory.adjustments.allStatuses')}</SelectItem>
                {STATUSES.map((s) => <SelectItem key={s} value={s}>{statusLabel(t, s)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="store">
            <div className="w-56 max-w-full">
              <StoreSelect value={storeId} onChange={(v) => { setStoreId(v); setPage(1) }} placeholder={t('inventory.allStores')} aria-label={t('inventory.filterStore')} />
            </div>
          </PageItem>
          {storeId && <PageItem id="clear">{(words) => <Button variant="ghost" size="sm" onClick={() => { setStoreId(null); setPage(1) }}><XIcon data-icon="inline-start" /> {words(t('inventory.allStores'))}</Button>}</PageItem>}
        </PageItems>
      </PagePart>
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={4} label={t('inventory.stocktakes.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('inventory.stocktakes.empty')} description={t('inventory.stocktakes.emptyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('inventory.col.number')}</TableHead>
                    <TableHead column="status">{t('inventory.col.status')}</TableHead>
                    <TableHead column="store">{t('inventory.col.store')}</TableHead>
                    <TableHead column="scope" className="hidden sm:table-cell">{t('inventory.stocktakes.scopeCol')}</TableHead>
                    <TableHead column="counted" className="hidden text-right sm:table-cell">{t('inventory.adjustments.counted')}</TableHead>
                    <TableHead column="started" className="hidden md:table-cell">{t('inventory.stocktakes.started')}</TableHead>
                    <TableHead column="posted" className="hidden md:table-cell">{t('inventory.col.posted')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell column="number" className="font-mono text-sm">
                        <Link to={`/inventory/stocktakes/${s.id}`} className="underline-offset-4 hover:underline">{s.number}</Link>
                      </TableCell>
                      <TableCell column="status"><Badge variant={STOCKTAKE_STATUS[s.status].variant}>{statusLabel(t, s.status)}</Badge></TableCell>
                      <TableCell column="store" className="text-sm">{s.store?.name ?? '—'}</TableCell>
                      <TableCell column="scope" className="hidden text-sm sm:table-cell">{scopeLabel(t, s.scope)}{s.blind && <span className="text-muted-foreground"> · {t('inventory.stocktakes.blindLower')}</span>}</TableCell>
                      <TableCell column="counted" className="hidden text-right font-mono text-sm sm:table-cell">{s.lines_count != null && s.status !== 'draft' ? `${s.counted_count ?? 0} / ${s.lines_count}` : '—'}</TableCell>
                      <TableCell column="started" className="hidden text-sm text-muted-foreground md:table-cell">{formatDate(s.started_at)}</TableCell>
                      <TableCell column="posted" className="hidden text-sm text-muted-foreground md:table-cell">{formatDate(s.posted_at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
      {can('inventory.stocktake') && <NewStocktakeDialog open={creating} onOpenChange={setCreating} />}
    </div>
  )
}

function NewStocktakeDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">{open && <NewStocktakeForm onCancel={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

type Picked = { id: string; name: string }

function NewStocktakeForm({ onCancel }: { onCancel: () => void }) {
  const t = useT()
  const navigate = useNavigate()
  const create = useCreateStocktakeMutation()
  const start = useStocktakeActionMutation()
  const [storeId, setStoreId] = useState<string | null>(null)
  const [scope, setScope] = useState<StocktakeScope>('all')
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [products, setProducts] = useState<Picked[]>([])
  const [locationIds, setLocationIds] = useState<string[]>([])
  const [blind, setBlind] = useState(false)
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [openId, setOpenId] = useState<string | null>(null)
  const busy = create.isPending || start.isPending

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!storeId) local.store_id = t('inventory.validation.store')
    if (scope === 'categories' && categoryIds.length === 0) local.scope_ids = t('inventory.stocktakes.v.category')
    if (scope === 'products' && products.length === 0) local.scope_ids = t('inventory.stocktakes.v.product')
    if (scope === 'location' && locationIds.length === 0) local.scope_ids = t('inventory.stocktakes.v.location')
    setOpenId(null)
    if (Object.keys(local).length > 0 || !storeId) return setErrors(local)
    setErrors({})

    const scopeIds = scope === 'categories' ? categoryIds : scope === 'products' ? products.map((p) => p.id) : scope === 'location' ? locationIds : undefined
    create.mutate({ store_id: storeId, scope, ...(scopeIds ? { scope_ids: scopeIds } : {}), blind, notes: notes.trim() || null }, {
      onSuccess: (draft) =>
        start.mutate({ id: draft.id, action: 'start' }, {
          onSuccess: (s) => {
            toast.success(t('inventory.stocktakes.startedToast', { number: s.number }))
            navigate(`/inventory/stocktakes/${s.id}`)
          },
          onError: (err) => {
            toast.error(t('inventory.stocktakes.draftNotStarted', { number: draft.number, message: errorMessage(err) }))
            navigate(`/inventory/stocktakes/${draft.id}`)
          },
        }),
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'STOCKTAKE_OPEN') {
          const id = err.details.stocktake_id ?? err.details.id
          setOpenId(typeof id === 'string' ? id : null)
          return setErrors({ form: errorMessage(err) })
        }
        if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') {
          const mapped: Record<string, string> = {}
          for (const [key, messages] of Object.entries(err.fieldErrors)) mapped[key.split('.')[0] as string] = messages[0] ?? err.message
          return setErrors(mapped.store_id || mapped.scope_ids || mapped.notes || mapped.scope ? mapped : { form: errorMessage(err) })
        }
        setErrors({ form: errorMessage(err) })
      },
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('inventory.stocktakes.new')}</DialogTitle>
        <DialogDescription>{t('inventory.stocktakes.newDescription')}</DialogDescription>
      </DialogHeader>
      <form id="new-stocktake-form" onSubmit={submit} noValidate className="grid min-w-0 gap-4">
        <FormField label={t('inventory.col.store')} error={errors.store_id}>
          <StoreSelect value={storeId} onChange={(id) => { setStoreId(id); setLocationIds([]) }} invalid={!!errors.store_id} />
        </FormField>
        <FormField label={t('inventory.stocktakes.whatToCount')} error={errors.scope}>
          <Select value={scope} onValueChange={(v) => setScope(v as StocktakeScope)}>
            <SelectTrigger className="w-full" aria-label={t('inventory.stocktakes.whatToCount')}><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(SCOPE_LABELS) as StocktakeScope[]).map((s) => <SelectItem key={s} value={s}>{scopeLabel(t, s)}</SelectItem>)}</SelectContent>
          </Select>
        </FormField>
        {scope === 'categories' && <CategoryScope value={categoryIds} onChange={setCategoryIds} error={errors.scope_ids} />}
        {scope === 'products' && <ProductScope value={products} onChange={setProducts} error={errors.scope_ids} />}
        {scope === 'location' && <LocationScope storeId={storeId} value={locationIds} onChange={setLocationIds} error={errors.scope_ids} />}
        <div className="flex items-start gap-3">
          <Switch id="stocktake-blind" checked={blind} onCheckedChange={setBlind} />
          <div className="grid gap-0.5">
            <Label htmlFor="stocktake-blind">{t('inventory.stocktakes.blindCount')}</Label>
            <p className="text-sm text-muted-foreground">{t('inventory.stocktakes.blindHint')}</p>
          </div>
        </div>
        <FormField label={t('inventory.notes')} error={errors.notes}>
          <Textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
        {errors.form && (
          <p role="alert" className="text-sm text-destructive">
            {errors.form}
            {openId && <> <Link to={`/inventory/stocktakes/${openId}`} className="underline">{t('inventory.stocktakes.openIt')}</Link></>}
          </p>
        )}
      </form>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
        <Button type="submit" form="new-stocktake-form" disabled={busy}>
          {busy && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('inventory.stocktakes.start')}
        </Button>
      </DialogFooter>
    </>
  )
}

/** SC7: count the products homed at some shelves / bins of the chosen store; the sheet follows the walking order. */
function LocationScope({ storeId, value, onChange, error }: { storeId: string | null; value: string[]; onChange: (ids: string[]) => void; error?: string }) {
  const t = useT()
  const locations = useLocationsQuery(storeId)
  const rows = (locations.data ?? []).filter((l) => l.is_active)
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((v) => v !== id))

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1 text-sm font-medium">{t('inventory.locations.table')}</legend>
      <div className="max-h-48 overflow-y-auto rounded-md border p-2" aria-invalid={error ? true : undefined}>
        {!storeId ? (
          <p className="text-sm text-muted-foreground">{t('inventory.stocktakes.storeFirst')}</p>
        ) : locations.isPending ? (
          <p className="text-sm text-muted-foreground">{t('inventory.stocktakes.loadingLocations')}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('inventory.variantLocations.none')}</p>
        ) : (
          rows.map((l) => (
            <div key={l.id} className="flex items-center gap-2 py-1">
              <Checkbox id={`scope-loc-${l.id}`} checked={value.includes(l.id)} onCheckedChange={(on) => toggle(l.id, on === true)} />
              <Label htmlFor={`scope-loc-${l.id}`} className="font-normal"><span className="font-mono">{l.code}</span>{l.name && <span className="text-muted-foreground"> · {l.name}</span>}</Label>
            </div>
          ))
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </fieldset>
  )
}

function CategoryScope({ value, onChange, error }: { value: string[]; onChange: (ids: string[]) => void; error?: string }) {
  const t = useT()
  const categories = useCatalogList('categories')
  const rows = flattenCategoryTree((categories.data ?? []).filter((c) => c.is_active))
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((v) => v !== id))

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1 text-sm font-medium">{t('inventory.stocktakes.categories')}</legend>
      <p className="text-xs text-muted-foreground">{t('inventory.stocktakes.subCategories')}</p>
      <div className="max-h-48 overflow-y-auto rounded-md border p-2" aria-invalid={error ? true : undefined}>
        {categories.isPending ? (
          <p className="text-sm text-muted-foreground">{t('inventory.stocktakes.loadingCategories')}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('inventory.stocktakes.noCategories')}</p>
        ) : (
          rows.map((c) => (
            <div key={c.id} className="flex items-center gap-2 py-1" style={{ paddingLeft: `${c.depth * 1}rem` }}>
              <Checkbox id={`scope-cat-${c.id}`} checked={value.includes(c.id)} onCheckedChange={(on) => toggle(c.id, on === true)} />
              <Label htmlFor={`scope-cat-${c.id}`} className="font-normal">{c.name}</Label>
            </div>
          ))
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </fieldset>
  )
}

function ProductScope({ value, onChange, error }: { value: Picked[]; onChange: (products: Picked[]) => void; error?: string }) {
  const t = useT()
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim(), 250)
  const results = useQuery({
    queryKey: ['stocktake-scope-products', term],
    queryFn: ({ signal }) => api.get<Product[]>('/products', { signal, query: { search: term, is_active: 1, per_page: 10 } }).then((r) => r.data),
    enabled: term.length > 0,
    staleTime: 30_000,
  })
  const options = (results.data ?? []).filter((p) => p.type === 'standard' && p.track_stock && !value.some((v) => v.id === p.id))

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1 text-sm font-medium">{t('inventory.col.products')}</legend>
      {value.length > 0 && (
        <ul aria-label={t('inventory.stocktakes.chosen')} className="flex flex-wrap gap-1.5">
          {value.map((p) => (
            <li key={p.id}>
              <Badge variant="soft" className="gap-1 pr-0.5">
                {p.name}
                <button type="button" aria-label={t('inventory.stocktakes.removeProduct', { name: p.name })} className="rounded p-0.5 hover:bg-primary/20" onClick={() => onChange(value.filter((v) => v.id !== p.id))}><XIcon className="size-3" /></button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input aria-label={t('inventory.stocktakes.findProducts')} className="pl-8" placeholder={t('inventory.stocktakes.searchPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} aria-invalid={error ? true : undefined} />
      </div>
      {term && (
        <ul aria-label={t('inventory.stocktakes.matching')} className="max-h-40 overflow-y-auto rounded-md border">
          {results.isFetching && !results.data ? (
            <li className="p-2 text-sm text-muted-foreground">{t('inventory.stocktakes.searching')}</li>
          ) : options.length === 0 ? (
            <li className="p-2 text-sm text-muted-foreground">{t('inventory.stocktakes.noMatchProducts')}</li>
          ) : (
            options.map((p) => (
              <li key={p.id}>
                <button type="button" className="w-full truncate px-2 py-1.5 text-left text-sm hover:bg-muted" onClick={() => { onChange([...value, { id: p.id, name: p.name }]); setSearch('') }}>
                  <PlusIcon className="mr-1 inline size-3.5" aria-hidden />{p.name}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </fieldset>
  )
}

/** /inventory/stocktakes/:stocktakeId — start, count (scan or type), post; read-only once closed. */
export function StocktakePage() {
  const t = useT()
  const { stocktakeId } = useParams()
  const { data, error, isPending, refetch } = useStocktakeQuery(stocktakeId)

  if (isPending) return <LoadingState rows={5} label={t('inventory.stocktakes.loadingOne')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  return <StocktakeView stocktake={data} />
}

const FILTERS: LinesFilter[] = ['all', 'uncounted', 'counted', 'variance']

function StocktakeView({ stocktake }: { stocktake: Stocktake }) {
  const t = useT()
  const can = useCan()
  const currency = useAuth().organization?.base_currency
  const action = useStocktakeActionMutation()
  const [posting, setPosting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [adding, setAdding] = useState(false)
  const [batchRequest, setBatchRequest] = useState<BatchRequest | null>(null)
  const counting = stocktake.status === 'counting'
  const open = counting || stocktake.status === 'draft'
  const canCount = can('inventory.stocktake')
  // The server says whether this user sees system quantities (blind stocktakes hide them from counters).
  const showSystem = stocktake.can_see_system_quantity ?? (!stocktake.blind || can('inventory.adjust'))
  const summary = stocktake.summary
  const status = STOCKTAKE_STATUS[stocktake.status]

  const start = () =>
    action.mutate({ id: stocktake.id, action: 'start' }, {
      onSuccess: (s) => toast.success(t('inventory.stocktakes.countingStarted', { number: s.number })),
      onError: (e) => toast.error(errorMessage(e)),
    })
  const cancel = () =>
    action.mutate({ id: stocktake.id, action: 'cancel' }, {
      onSuccess: (s) => {
        toast.success(t('inventory.stocktakes.cancelled', { number: s.number }))
        setCancelling(false)
      },
      onError: (e) => toast.error(errorMessage(e)),
    })

  return (
    <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={t('inventory.stocktakes.back')}><Link to="/inventory/stocktakes"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{t('inventory.stocktakes.heading', { number: stocktake.number })}</h1>
        <Badge variant={status.variant}>{statusLabel(t, stocktake.status)}</Badge>
        {stocktake.blind && <Badge variant="outline"><EyeOffIcon aria-hidden /> {t('inventory.stocktakes.blind')}</Badge>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {counting && can('inventory.adjust') && <Button onClick={() => setPosting(true)}><ClipboardCheckIcon data-icon="inline-start" /> {t('inventory.stocktakes.post')}</Button>}
          {open && canCount && <Button variant="outline" onClick={() => setCancelling(true)}><BanIcon data-icon="inline-start" /> {t('inventory.stocktakes.cancel')}</Button>}
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted-foreground">{t('inventory.col.store')}</dt><dd>{stocktake.store?.name ?? '—'}</dd></div>
            <div>
              <dt className="text-muted-foreground">{t('inventory.stocktakes.scopeCol')}</dt>
              <dd>
                {scopeLabel(t, stocktake.scope)}
                {stocktake.scope_items && stocktake.scope_items.length > 0 && <span className="text-muted-foreground">: {stocktake.scope_items.map((i) => i.name ?? '—').join(', ')}</span>}
              </dd>
            </div>
            <div><dt className="text-muted-foreground">{t('inventory.stocktakes.started')}</dt><dd>{formatDate(stocktake.started_at)}</dd></div>
            {stocktake.status === 'posted' && (
              <>
                <div><dt className="text-muted-foreground">{t('inventory.col.posted')}</dt><dd>{formatDate(stocktake.posted_at)}{stocktake.posted_by?.name && ` ${t('inventory.byName', { name: stocktake.posted_by.name })}`}</dd></div>
                <div><dt className="text-muted-foreground">{t('inventory.stocktakes.uncountedItems')}</dt><dd>{stocktake.uncounted_policy === 'zero' ? t('inventory.stocktakes.setZero') : t('inventory.stocktakes.leftAsIs')}</dd></div>
                <div>
                  <dt className="text-muted-foreground">{t('inventory.stocktakes.adjustment')}</dt>
                  <dd>
                    {stocktake.adjustment ? (
                      <Link to={`/inventory/adjustments/${stocktake.adjustment.id}`} className="font-mono underline underline-offset-4">{stocktake.adjustment.number ?? t('inventory.stocktakes.viewAdjustment')}</Link>
                    ) : (
                      t('inventory.stocktakes.noAdjustment')
                    )}
                  </dd>
                </div>
              </>
            )}
            {stocktake.notes && <div className="sm:col-span-3"><dt className="text-muted-foreground">{t('inventory.notes')}</dt><dd className="whitespace-pre-line">{stocktake.notes}</dd></div>}
          </dl>
        </CardContent>
      </Card>

      {stocktake.status === 'draft' ? (
        <Card>
          <CardHeader><CardTitle>{t('inventory.stocktakes.notStarted')}</CardTitle></CardHeader>
          <CardContent className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
            <p>{t('inventory.stocktakes.notStartedHint')}</p>
            {canCount && (
              <Button onClick={start} disabled={action.isPending}>
                {action.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <PlayIcon data-icon="inline-start" />}
                {t('inventory.stocktakes.start')}
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {summary && <Progress stocktake={stocktake} showSystem={showSystem} currency={currency} />}
          {counting && canCount && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle>{t('inventory.stocktakes.count')}</CardTitle>
                <Button variant="outline" size="sm" onClick={() => setAdding(true)}><PlusIcon data-icon="inline-start" /> {t('inventory.stocktakes.countItem')}</Button>
              </CardHeader>
              <CardContent>
                <ScanBox stocktake={stocktake} showSystem={showSystem} onBatchRequired={setBatchRequest} />
              </CardContent>
            </Card>
          )}
          <LinesSection stocktake={stocktake} editable={counting && canCount} showSystem={showSystem} currency={currency} />
        </>
      )}

      {counting && can('inventory.adjust') && <PostStocktakeDialog stocktake={stocktake} open={posting} onOpenChange={setPosting} />}
      {counting && canCount && <AddCountDialog stocktake={stocktake} open={adding} onOpenChange={setAdding} />}
      {counting && canCount && <BatchCountDialog stocktake={stocktake} request={batchRequest} onOpenChange={(o) => { if (!o) setBatchRequest(null) }} />}
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={t('inventory.stocktakes.cancelTitle', { number: stocktake.number })}
        description={t('inventory.stocktakes.cancelDescription')}
        confirmLabel={t('inventory.stocktakes.cancel')}
        pending={action.isPending}
        onConfirm={cancel}
      />
    </div>
  )
}

function Progress({ stocktake, showSystem, currency }: { stocktake: Stocktake; showSystem: boolean; currency?: string }) {
  const { t, money } = useI18n()
  const s = stocktake.summary
  if (!s) return null
  const percent = s.lines > 0 ? Math.round((s.counted / s.lines) * 100) : 0

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span id="stocktake-progress-label" className="font-medium">{t('inventory.stocktakes.progress', { counted: s.counted, lines: s.lines })}</span>
          <span className="text-muted-foreground">{t('inventory.stocktakes.notCountedYet', { count: s.uncounted })}</span>
        </div>
        <div
          role="progressbar"
          aria-labelledby="stocktake-progress-label"
          aria-valuemin={0}
          aria-valuemax={s.lines}
          aria-valuenow={s.counted}
          aria-valuetext={`${percent}%`}
          className="h-2.5 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
        </div>
        {showSystem && (
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            {s.with_variance != null && <div><dt className="text-muted-foreground">{t('inventory.stocktakes.withDifference')}</dt><dd className="font-mono">{s.with_variance}</dd></div>}
            {s.variance_quantity_in != null && <div><dt className="text-muted-foreground">{t('inventory.stocktakes.found')}</dt><dd className="font-mono text-success-soft-foreground">+{trimDecimal(s.variance_quantity_in)}</dd></div>}
            {s.variance_quantity_out != null && <div><dt className="text-muted-foreground">{t('inventory.stocktakes.missing')}</dt><dd className="font-mono text-destructive-soft-foreground">−{trimDecimal(s.variance_quantity_out.replace('-', ''))}</dd></div>}
            {s.variance_value != null && <div><dt className="text-muted-foreground">{t('inventory.stocktakes.differenceValue')}</dt><dd className="font-mono">{money(s.variance_value, currency)}</dd></div>}
          </dl>
        )}
      </CardContent>
    </Card>
  )
}

function signed(value: string | null): { text: string; tone: string } {
  if (value == null) return { text: '—', tone: 'text-muted-foreground' }
  const t = trimDecimal(value)
  if (t === '0') return { text: '0', tone: 'text-muted-foreground' }
  return t.startsWith('-') ? { text: `−${t.slice(1)}`, tone: 'text-destructive-soft-foreground' } : { text: `+${t}`, tone: 'text-success-soft-foreground' }
}

function LinesSection({ stocktake, editable, showSystem, currency }: { stocktake: Stocktake; editable: boolean; showSystem: boolean; currency?: string }) {
  const t = useT()
  const [filter, setFilter] = useState<LinesFilter>('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const term = useDebouncedValue(search.trim(), 300)
  const params = { page, filter, search: term || undefined }
  const { data, error, isPending, refetch } = useStocktakeLinesQuery(stocktake.id, params)
  const filters = showSystem ? FILTERS : FILTERS.filter((f) => f !== 'variance')

  return (
    <section aria-labelledby="stocktake-lines-heading" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="stocktake-lines-heading" className="font-heading text-lg font-semibold">{t('inventory.stocktakes.items')}</h2>
        <ExportMenu list="stocktakeLines" title={t('inventory.export.stocktakeLines')} pathParams={{ id: stocktake.id }} query={linesQuery({ filter, search: term || undefined })} disabled={!data?.items.length} size="sm" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t('inventory.stocktakes.showItems')} className="flex flex-wrap gap-1">
          {filters.map((f) => (
            <Button key={f} size="sm" variant={filter === f ? 'default' : 'outline'} aria-pressed={filter === f} onClick={() => { setFilter(f); setPage(1) }}>
              {t(`inventory.stocktakes.filter.${f}`)}
            </Button>
          ))}
        </div>
        <div className="relative min-w-0 flex-1 basis-48">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label={t('inventory.stocktakes.searchItems')} className="pl-8" placeholder={t('inventory.stocktakes.searchPlaceholder')} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        </div>
      </div>
      {isPending ? (
        <LoadingState rows={5} label={t('inventory.stocktakes.loadingItems')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title={filter === 'all' && !term ? t('inventory.stocktakes.nothing') : t('inventory.stocktakes.noMatch')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('inventory.stocktakes.itemsTable')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inventory.col.product')}</TableHead>
                  <TableHead className="text-right">{t('inventory.adjustments.counted')}</TableHead>
                  {showSystem && <TableHead className="hidden text-right sm:table-cell">{t('inventory.adjustments.system')}</TableHead>}
                  {showSystem && <TableHead className="text-right">{t('inventory.lines.difference')}</TableHead>}
                  {showSystem && <TableHead className="hidden text-right md:table-cell">{t('inventory.col.value')}</TableHead>}
                  <TableHead className="hidden lg:table-cell">{t('inventory.stocktakes.countedBy')}</TableHead>
                  {editable && <TableHead><span className="sr-only">{t('inventory.actions')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((line) => (
                  <LineRow key={line.id} stocktakeId={stocktake.id} line={line} editable={editable} showSystem={showSystem} currency={currency} />
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}
    </section>
  )
}

function LineRow({ stocktakeId, line, editable, showSystem, currency }: { stocktakeId: string; line: StocktakeLine; editable: boolean; showSystem: boolean; currency?: string }) {
  const { t, money, time } = useI18n()
  const clear = useClearCountMutation(stocktakeId)
  const diff = signed(line.difference)
  const name = stocktakeVariantLabel(line.variant)

  return (
    <TableRow>
      <TableCell className="max-w-48 sm:max-w-none">
        <div className="truncate font-medium whitespace-normal">{name}</div>
        <div className="truncate font-mono text-xs text-muted-foreground">
          {line.location && `${line.location} · `}
          {line.variant?.sku}
          {line.batch && ` · ${t('inventory.stocktakes.batch', { number: line.batch.number })}${line.batch.expires_on ? ` (${t('inventory.lines.exp', { date: line.batch.expires_on })})` : ''}`}
        </div>
      </TableCell>
      <TableCell className="text-right font-mono">
        {editable ? <CountInput key={`${line.id}:${line.counted_quantity ?? ''}`} stocktakeId={stocktakeId} line={line} /> : line.counted_quantity != null ? trimDecimal(line.counted_quantity) : <span className="text-muted-foreground">—</span>}
      </TableCell>
      {showSystem && <TableCell className="hidden text-right font-mono sm:table-cell">{line.system_quantity != null ? trimDecimal(line.system_quantity) : '—'}</TableCell>}
      {showSystem && <TableCell className={cn('text-right font-mono', diff.tone)}>{diff.text}</TableCell>}
      {showSystem && <TableCell className="hidden text-right font-mono md:table-cell">{line.value_difference != null ? money(line.value_difference, currency) : '—'}</TableCell>}
      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{line.counted_by?.name ?? '—'}{line.counted_at && <div className="text-xs">{time(line.counted_at)}</div>}</TableCell>
      {editable && (
        <TableCell className="text-right">
          {line.counted_quantity != null && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={line.batch ? t('inventory.stocktakes.clearBatch', { name, batch: line.batch.number }) : t('inventory.stocktakes.clear', { name })}
              disabled={clear.isPending}
              onClick={() => clear.mutate(line.id, { onSuccess: () => toast.success(t('inventory.stocktakes.cleared', { name })), onError: (e) => toast.error(errorMessage(e)) })}
            >
              <XIcon />
            </Button>
          )}
        </TableCell>
      )}
    </TableRow>
  )
}
