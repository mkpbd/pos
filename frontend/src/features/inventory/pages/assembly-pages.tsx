import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, Loader2Icon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageTitle } from '@/components/common/page-head'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { VariantPicker } from '@/components/common/variant-picker'
import type { VariantOption } from '@/components/common/variant-options'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useStockOnHandQuery, variantLabel, type UserRef } from '@/features/inventory/api'
import {
  ASSEMBLE_PERMISSION, ASSEMBLY_KIND, shortComponents, useAssembliesQuery, useAssemblyPreviewQuery, useAssemblyQuery, usePostAssemblyMutation,
  type Assembly, type AssemblyKind, type AssemblyPreviewRow, type ShortComponent,
} from '@/features/inventory/assembly-api'
import { BatchLink } from '@/features/inventory/components/batch-link'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { isPositiveQuantity, isWholeQuantity, normalizeQuantity } from '@/features/supply-chain/quantities'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import type { AdminTranslate } from '@/i18n/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { compareDecimal, trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const KINDS = Object.keys(ASSEMBLY_KIND) as AssemblyKind[]
const ALL = 'all'
const isKit = (o: VariantOption) => !!o.is_kit

const kindLabel = (t: AdminTranslate, kind: AssemblyKind) => enumLabel(t, 'inventory.assemblies.kind', kind, ASSEMBLY_KIND[kind].label)
const kindAction = (t: AdminTranslate, kind: AssemblyKind) => enumLabel(t, 'inventory.assemblies.action', kind, ASSEMBLY_KIND[kind].action)

function KindBadge({ kind }: { kind: AssemblyKind }) {
  const t = useT()
  return <Badge variant={ASSEMBLY_KIND[kind].variant}>{kindLabel(t, kind)}</Badge>
}

const personName = (ref: UserRef | undefined): string | null => (ref && typeof ref === 'object' ? ref.name : null)

/** /inventory/assemblies — posted kit assemblies and break-downs. */
export function AssembliesPage() {
  const { t, money, dateTime } = useI18n()
  const can = useCan()
  const me = useAuth()
  const [page, setPage] = useState(1)
  const [storeId, setStoreId] = useState<string | null>(null)
  const [kind, setKind] = useState<AssemblyKind | typeof ALL>(ALL)
  const [kit, setKit] = useState<VariantOption | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim(), 300)
  const filters = {
    store_id: storeId ?? undefined,
    kind: kind === ALL ? undefined : kind,
    variant_id: kit?.id,
    from: from || undefined,
    to: to || undefined,
    search: term || undefined,
  }
  const { data, error, isPending, refetch } = useAssembliesQuery({ page, ...filters })
  const filtered = Object.values(filters).some((v) => v !== undefined)
  const withCost = data?.items.some((a) => a.total_cost !== null) ?? false
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1) }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('inventory.title')}
        description={t('inventory.assemblies.description')}
        actions={can(ASSEMBLE_PERMISSION) && <PageItem id="create">{(words) => <Button asChild><Link to="/inventory/assemblies/new"><PlusIcon data-icon="inline-start" /> {words(t('inventory.assemblies.new'))}</Link></Button>}</PageItem>}
      />
      <SectionTabs tabs={INVENTORY_TABS} label={t('inventory.sections')} />
      <PagePart id="filters">
        <PageItems className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <PageItem id="store">
            <div className="flex items-end gap-1">
              <div className="min-w-0 flex-1"><StoreSelect value={storeId} onChange={reset(setStoreId)} placeholder={t('inventory.allStores')} aria-label={t('inventory.filterStore')} /></div>
              {storeId && <Button type="button" variant="ghost" size="icon" aria-label={t('inventory.stock.clearStore')} onClick={() => reset(setStoreId)(null)}><XIcon /></Button>}
            </div>
          </PageItem>
          <PageItem id="kind">
            <Select value={kind} onValueChange={(v) => reset(setKind)(v as AssemblyKind | typeof ALL)}>
              <SelectTrigger className="w-full" aria-label={t('inventory.assemblies.filterKind')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('inventory.assemblies.allKinds')}</SelectItem>
                {KINDS.map((k) => <SelectItem key={k} value={k}>{kindLabel(t, k)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="kit">
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1"><VariantPicker value={kit} onChange={reset(setKit)} filter={isKit} aria-label={t('inventory.assemblies.filterKit')} /></div>
              {kit && <Button type="button" variant="ghost" size="icon" aria-label={t('inventory.assemblies.clearKit')} onClick={() => reset(setKit)(null)}><XIcon /></Button>}
            </div>
          </PageItem>
          <PageItem id="dates">
            <div className="flex items-center gap-2">
              <Label htmlFor="asm-from" className="shrink-0">{t('inventory.dateFrom')}</Label>
              <Input id="asm-from" type="date" value={from} max={to || undefined} onChange={(e) => reset(setFrom)(e.target.value)} />
              <Label htmlFor="asm-to" className="shrink-0">{t('inventory.dateTo')}</Label>
              <Input id="asm-to" type="date" value={to} min={from || undefined} onChange={(e) => reset(setTo)(e.target.value)} />
            </div>
          </PageItem>
          <PageItem id="search">
            {(words) => (
              <div className="relative">
                <SearchIcon className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input className="pl-8" placeholder={words(t('inventory.assemblies.search'))} aria-label={words(t('inventory.assemblies.search'))} value={search} onChange={(e) => reset(setSearch)(e.target.value)} />
              </div>
            )}
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('inventory.assemblies.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filtered
            ? <EmptyState title={t('inventory.assemblies.noMatch')} />
            : <EmptyState title={t('inventory.assemblies.empty')} description={t('inventory.assemblies.emptyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('inventory.assemblies.table')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('inventory.col.number')}</TableHead>
                    <TableHead column="date" className="hidden md:table-cell">{t('inventory.col.date')}</TableHead>
                    <TableHead column="store" className="hidden sm:table-cell">{t('inventory.col.store')}</TableHead>
                    <TableHead column="kind">{t('inventory.assemblies.kindCol')}</TableHead>
                    <TableHead column="kit">{t('inventory.assemblies.kit')}</TableHead>
                    <TableHead column="quantity" className="text-right">{t('inventory.col.quantity')}</TableHead>
                    {withCost && <TableHead column="total_cost" className="hidden text-right lg:table-cell">{t('inventory.assemblies.totalCost')}</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell column="number" className="font-mono text-sm"><Link to={`/inventory/assemblies/${a.id}`} className="underline-offset-4 hover:underline">{a.number}</Link></TableCell>
                      <TableCell column="date" className="hidden text-sm text-muted-foreground md:table-cell">{dateTime(a.posted_at ?? a.created_at)}</TableCell>
                      <TableCell column="store" className="hidden text-sm sm:table-cell">{a.store?.name ?? '—'}</TableCell>
                      <TableCell column="kind"><KindBadge kind={a.kind} /></TableCell>
                      <TableCell column="kit" className="text-sm">{variantLabel(a.kit_variant)}<div className="font-mono text-xs text-muted-foreground">{a.kit_variant?.sku}</div></TableCell>
                      <TableCell column="quantity" className="text-right font-mono">{trimDecimal(a.quantity)} {a.kit_variant?.unit_code}</TableCell>
                      {withCost && <TableCell column="total_cost" className="hidden text-right font-mono lg:table-cell">{a.total_cost !== null ? money(a.total_cost, me.organization?.base_currency) : '—'}</TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

/** /inventory/assemblies/:assemblyId — header, the component lines and the batches they used. */
export function AssemblyPage() {
  const t = useT()
  const { assemblyId } = useParams()
  const { data, error, isPending, refetch } = useAssemblyQuery(assemblyId)

  if (isPending) return <PagePart id="lines"><LoadingState rows={5} label={t('inventory.assemblies.loadingOne')} /></PagePart>
  if (error) return <PagePart id="lines"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>
  return <AssemblyView assembly={data} />
}

function AssemblyView({ assembly }: { assembly: Assembly }) {
  const { t, money, dateTime } = useI18n()
  const me = useAuth()
  const currency = me.organization?.base_currency
  const lines = assembly.lines ?? []
  const withCost = lines.some((l) => l.unit_cost !== null)
  // Assembling takes components out; breaking down puts them back.
  const sign = assembly.kind === 'assemble' ? '−' : '+'
  const kitBatch = assembly.kit_batch
  const kitAllocations = assembly.kit_allocations

  return (
    <PageLayout className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <PageItems className="flex flex-wrap items-center gap-2">
          <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('inventory.assemblies.back')}><Link to="/inventory/assemblies"><ArrowLeftIcon /></Link></Button></PageItem>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{t('inventory.assemblies.heading', { number: assembly.number })}</h1>
          <PageItem id="kind"><KindBadge kind={assembly.kind} /></PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="details">
        <Card>
          <CardContent className="pt-6">
            <PageFields as="dl" className="grid gap-3 text-sm sm:grid-cols-3">
              <PageItem id="kit">{(words) => <div><dt className="text-muted-foreground">{words(t('inventory.assemblies.kit'))}</dt><dd>{variantLabel(assembly.kit_variant)} <span className="font-mono text-xs text-muted-foreground">{assembly.kit_variant?.sku}</span></dd></div>}</PageItem>
              <PageItem id="quantity">
                {(words) => (
                  <div>
                    <dt className="text-muted-foreground">{assembly.kind === 'assemble' ? words(t('inventory.assemblies.kitsMade')) : t('inventory.assemblies.kitsBroken')}</dt>
                    <dd className="font-mono">{trimDecimal(assembly.quantity)} {assembly.kit_variant?.unit_code}</dd>
                  </div>
                )}
              </PageItem>
              <PageItem id="store">{(words) => <div><dt className="text-muted-foreground">{words(t('inventory.col.store'))}</dt><dd>{assembly.store?.name ?? '—'}</dd></div>}</PageItem>
              <PageItem id="posted">{(words) => <div><dt className="text-muted-foreground">{words(t('inventory.col.posted'))}</dt><dd>{dateTime(assembly.posted_at ?? assembly.created_at)}{personName(assembly.created_by) && ` · ${personName(assembly.created_by)}`}</dd></div>}</PageItem>
              {kitBatch && (
                <PageItem id="kit_batch">
                  {(words) => (
                    <div>
                      <dt className="text-muted-foreground">{words(t('inventory.assemblies.kitBatch'))}</dt>
                      <dd><BatchLink id={kitBatch.id} className="font-mono">{kitBatch.batch_number}</BatchLink>{kitBatch.expires_on ? ` · ${t('inventory.lines.exp', { date: kitBatch.expires_on })}` : ''}</dd>
                    </div>
                  )}
                </PageItem>
              )}
              {assembly.kind === 'disassemble' && !!kitAllocations?.some((k) => k.batch_id) && (
                <PageItem id="kit_batches">
                  {(words) => (
                    <div>
                      <dt className="text-muted-foreground">{words(t('inventory.assemblies.kitBatches'))}</dt>
                      <dd>{kitAllocations.filter((k) => k.batch_id).map((k, i) => (
                        <span key={k.batch_id ?? i}>{i > 0 && ', '}<BatchLink id={k.batch_id} className="font-mono">{k.batch_number ?? t('inventory.col.batch')}</BatchLink> × {trimDecimal(k.quantity)}</span>
                      ))}</dd>
                    </div>
                  )}
                </PageItem>
              )}
              {assembly.kit_unit_cost !== null && <PageItem id="kit_unit_cost">{(words) => <div><dt className="text-muted-foreground">{words(t('inventory.assemblies.kitUnitCost'))}</dt><dd className="font-mono">{money(assembly.kit_unit_cost, currency, 4)}</dd></div>}</PageItem>}
              {assembly.total_cost !== null && <PageItem id="total_cost">{(words) => <div><dt className="text-muted-foreground">{words(t('inventory.assemblies.totalCost'))}</dt><dd className="font-mono" data-testid="assembly-total">{money(assembly.total_cost, currency)}</dd></div>}</PageItem>}
              {assembly.notes && <PageItem id="notes">{(words) => <div className="sm:col-span-3"><dt className="text-muted-foreground">{words(t('inventory.notes'))}</dt><dd className="whitespace-pre-line">{assembly.notes}</dd></div>}</PageItem>}
            </PageFields>
          </CardContent>
        </Card>
      </PagePart>
      <PagePart id="lines">
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={t('inventory.assemblies.lines')}>
            <TableHeader>
              <TableRow>
                <TableHead column="component">{t('inventory.assemblies.component')}</TableHead>
                <TableHead column={assembly.kind === 'assemble' ? 'used' : 'returned'} className="text-right">{assembly.kind === 'assemble' ? t('inventory.assemblies.used') : t('inventory.assemblies.returned')}</TableHead>
                <TableHead column="batches" className="hidden sm:table-cell">{t('inventory.assemblies.batches')}</TableHead>
                {withCost && <TableHead column="unit_cost" className="hidden text-right md:table-cell">{t('inventory.lines.unitCost')}</TableHead>}
                {withCost && <TableHead column="total" className="text-right">{t('inventory.total')}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell column="component">
                    <div className="font-medium">{variantLabel(l.component_variant)}</div>
                    <div className="font-mono text-xs text-muted-foreground">{l.component_variant?.sku}</div>
                  </TableCell>
                  <TableCell column={assembly.kind === 'assemble' ? 'used' : 'returned'} className={`text-right font-mono ${assembly.kind === 'assemble' ? 'text-destructive-soft-foreground' : 'text-success-soft-foreground'}`}>
                    {sign}{trimDecimal(l.quantity)} {l.component_variant?.unit_code}
                  </TableCell>
                  <TableCell column="batches" className="hidden text-sm sm:table-cell">
                    {l.allocations?.some((b) => b.batch_id) ? (
                      <ul className="flex flex-col gap-0.5">
                        {l.allocations.filter((b) => b.batch_id).map((b, i) => (
                          <li key={b.batch_id ?? i}>
                            <BatchLink id={b.batch_id} className="font-mono">{b.batch_number ?? t('inventory.col.batch')}</BatchLink> × {trimDecimal(b.quantity)}
                            {b.expires_on ? <span className="text-muted-foreground"> · {t('inventory.lines.exp', { date: b.expires_on })}</span> : null}
                            {b.unit_cost ? <span className="text-muted-foreground"> @ {money(b.unit_cost, undefined, 4)}</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : '—'}
                  </TableCell>
                  {withCost && <TableCell column="unit_cost" className="hidden text-right font-mono md:table-cell">{l.unit_cost !== null ? money(l.unit_cost, undefined, 4) : '—'}</TableCell>}
                  {withCost && <TableCell column="total" className="text-right font-mono">{l.total_cost !== null ? money(l.total_cost, currency) : '—'}</TableCell>}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </PagePart>
    </PageLayout>
  )
}

/** Error from a failed post: the components (or kit) that are short, or a message. */
type PostFailure = { short: ShortComponent[] } | { message: string }

/** /inventory/assemblies/new — assemble kits from components, or break kits back down. */
export function NewAssemblyPage() {
  const { t, money } = useI18n()
  const navigate = useNavigate()
  const me = useAuth()
  const currency = me.organization?.base_currency
  const post = usePostAssemblyMutation()
  const [storeId, setStoreId] = useState<string | null>(null)
  const [kind, setKind] = useState<AssemblyKind>('assemble')
  const [kit, setKit] = useState<VariantOption | null>(null)
  const [quantity, setQuantity] = useState('1')
  const [notes, setNotes] = useState('')
  const [failure, setFailure] = useState<PostFailure | null>(null)

  const qty = quantity.trim()
  const qtyError = !qty ? t('inventory.assemblies.v.howMany') : !isPositiveQuantity(qty) ? t('inventory.assemblies.v.positive') : kit && !kit.allow_decimal && !isWholeQuantity(qty) ? t('inventory.validation.wholeUnits') : null
  const debouncedQty = useDebouncedValue(qty, 300)
  const ready = !!storeId && !!kit && !qtyError && isPositiveQuantity(debouncedQty)
  const preview = useAssemblyPreviewQuery(ready ? { store_id: storeId, kit_variant_id: kit.id, quantity: normalizeQuantity(debouncedQty), kind } : null)
  // Breaking down takes the kit itself out: compare with the kit's stock in the store.
  const kitStock = useStockOnHandQuery(kind === 'disassemble' ? kit?.id : undefined, storeId, null, false)

  const rows = preview.data?.components ?? []
  const assembling = kind === 'assemble'
  const componentsShort = assembling && rows.some((r) => compareDecimal(r.short, '0') > 0)
  const kitShort = !assembling && kitStock.quantity !== null && isPositiveQuantity(qty) && compareDecimal(normalizeQuantity(qty), kitStock.quantity.replace(/^-.*/, '0')) > 0
  const settled = ready && qty === debouncedQty && !!preview.data && !preview.isFetching && !preview.error && (assembling || kitStock.quantity !== null)
  const canSubmit = settled && !componentsShort && !kitShort && !post.isPending
  const showCost = rows.some((r) => r.estimated_cost != null)
  const previewError = preview.error instanceof ApiError && preview.error.code === 'DISASSEMBLY_BATCH_TRACKED' ? t('inventory.assemblies.batchTracked') : null

  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setFailure(null) }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!canSubmit || !storeId || !kit) return
    setFailure(null)
    post.mutate({ store_id: storeId, kind, kit_variant_id: kit.id, quantity: normalizeQuantity(qty), notes: notes.trim() || null }, {
      onSuccess: (assembly) => {
        toast.success(assembling ? t('inventory.assemblies.posted', { number: assembly.number }) : t('inventory.assemblies.postedBreakDown', { number: assembly.number }))
        navigate(`/inventory/assemblies/${assembly.id}`)
      },
      onError: (error) => {
        if (!(error instanceof ApiError)) return setFailure({ message: t('inventory.tryAgain') })
        const short = error.code === 'INSUFFICIENT_STOCK' ? shortComponents(error.details) : null
        if (short) return setFailure({ short })
        if (error.code === 'DISASSEMBLY_BATCH_TRACKED') return setFailure({ message: t('inventory.assemblies.batchTracked') })
        setFailure({ message: Object.values(error.fieldErrors)[0]?.[0] ?? errorMessage(error) })
      },
    })
  }

  const nameOf = (variantId: string) => {
    if (kit && variantId === kit.id) return kit.label
    const row = rows.find((r) => r.component_variant_id === variantId)
    return row ? previewLabel(row) : t('inventory.assemblies.aComponent')
  }

  return (
    <form onSubmit={submit} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={t('inventory.assemblies.back')}><Link to="/inventory/assemblies"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight"><PageTitle>{t('inventory.assemblies.new')}</PageTitle></h1>
      </div>

      <Card>
        <CardHeader><CardTitle>{t('inventory.details')}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('inventory.col.store')}><StoreSelect value={storeId} onChange={change(setStoreId)} /></FormField>
          <FormField label={t('inventory.assemblies.whatToDo')} hint={assembling ? t('inventory.assemblies.hintAssemble') : t('inventory.assemblies.hintBreak')}>
            <Select value={kind} onValueChange={(v) => change(setKind)(v as AssemblyKind)}>
              <SelectTrigger className="w-full" aria-label={t('inventory.assemblies.whatToDo')}><SelectValue /></SelectTrigger>
              <SelectContent>{KINDS.map((k) => <SelectItem key={k} value={k}>{kindAction(t, k)}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
          <FormField label={t('inventory.assemblies.kit')} hint={t('inventory.assemblies.kitHint')}>
            <VariantPicker value={kit} onChange={change(setKit)} stockedOnly filter={isKit} aria-label={t('inventory.assemblies.kit')} />
          </FormField>
          <FormField label={t('inventory.col.quantity')} error={qtyError ?? undefined}>
            <Input inputMode="decimal" value={quantity} onChange={(e) => change(setQuantity)(e.target.value)} />
          </FormField>
          <FormField label={t('inventory.notes')} className="sm:col-span-2"><Textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{assembling ? t('inventory.assemblies.needed') : t('inventory.assemblies.comeBack')}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3">
          {!ready ? (
            <p className="text-sm text-muted-foreground">{t('inventory.assemblies.choose')}</p>
          ) : previewError ? (
            <p role="alert" className="text-sm text-destructive">{previewError}</p>
          ) : preview.error ? (
            <ErrorState error={preview.error} onRetry={() => preview.refetch()} />
          ) : !preview.data ? (
            <LoadingState rows={3} label={t('inventory.assemblies.loadingComponents')} />
          ) : (
            <>
              <div className="overflow-x-auto rounded-md border">
                <Table aria-label={t('inventory.assemblies.preview')}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('inventory.assemblies.component')}</TableHead>
                      <TableHead className="text-right">{assembling ? t('inventory.assemblies.neededCol') : t('inventory.assemblies.comesBackCol')}</TableHead>
                      <TableHead className="text-right">{t('inventory.col.onHand')}</TableHead>
                      {assembling && <TableHead className="text-right">{t('inventory.transfers.short')}</TableHead>}
                      {showCost && <TableHead className="hidden text-right sm:table-cell">{t('inventory.assemblies.estCost')}</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => {
                      const short = compareDecimal(r.short, '0') > 0
                      return (
                        <TableRow key={r.component_variant_id}>
                          <TableCell><div className="font-medium">{previewLabel(r)}</div><div className="font-mono text-xs text-muted-foreground">{r.sku}</div></TableCell>
                          <TableCell className="text-right font-mono">{trimDecimal(r.needed)} {r.unit}</TableCell>
                          <TableCell className="text-right font-mono">{trimDecimal(r.on_hand)}</TableCell>
                          {assembling && (
                            <TableCell className={`text-right font-mono ${short ? 'font-semibold text-destructive' : 'text-muted-foreground'}`} data-short={short || undefined}>
                              {short ? trimDecimal(r.short) : '—'}
                            </TableCell>
                          )}
                          {showCost && <TableCell className="hidden text-right font-mono sm:table-cell">{r.estimated_cost != null ? money(r.estimated_cost, currency) : '—'}</TableCell>}
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
              <div role="status" className="flex flex-col gap-1 text-sm">
                {assembling
                  ? <p className={componentsShort ? 'font-medium text-destructive' : undefined}>{t(componentsShort ? 'inventory.assemblies.canMakeShort' : 'inventory.assemblies.canMake', { quantity: trimDecimal(preview.data.max_buildable), unit: kit?.unit_code ?? '' })}</p>
                  : kitStock.quantity !== null && <p className={kitShort ? 'font-medium text-destructive' : undefined}>{t(kitShort ? 'inventory.assemblies.canBreakShort' : 'inventory.assemblies.canBreak', { quantity: trimDecimal(kitStock.quantity), unit: kit?.unit_code ?? '' })}</p>}
                {preview.data.estimated_kit_unit_cost != null && <p className="text-muted-foreground">{t('inventory.assemblies.estKitCost')} <span className="font-mono">{money(preview.data.estimated_kit_unit_cost, currency, 4)}</span></p>}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {failure && (
        <div role="alert" className="rounded-md bg-destructive/15 p-3 text-sm text-destructive-soft-foreground">
          {'short' in failure ? (
            <>
              <p className="font-medium">{t('inventory.assemblies.notEnough')}</p>
              <ul className="mt-1 list-disc pl-5">
                {failure.short.map((s) => <li key={s.variant_id}>{t('inventory.assemblies.shortLine', { name: nameOf(s.variant_id), needed: trimDecimal(s.needed), available: trimDecimal(s.available) })}</li>)}
              </ul>
            </>
          ) : failure.message}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => navigate('/inventory/assemblies')}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={!canSubmit}>
          {post.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {kindAction(t, kind)}
        </Button>
      </div>
    </form>
  )
}

const previewLabel = (r: Pick<AssemblyPreviewRow, 'product_name' | 'variant_name'>) => (r.variant_name ? `${r.product_name} — ${r.variant_name}` : r.product_name)
