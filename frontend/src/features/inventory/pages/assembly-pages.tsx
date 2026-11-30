import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, Loader2Icon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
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
import { compareDecimal, formatMoney, trimDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const KINDS = Object.keys(ASSEMBLY_KIND) as AssemblyKind[]
const ALL = 'all'
const isKit = (o: VariantOption) => !!o.is_kit

function KindBadge({ kind }: { kind: AssemblyKind }) {
  return <Badge variant={ASSEMBLY_KIND[kind].variant}>{ASSEMBLY_KIND[kind].label}</Badge>
}

const personName = (ref: UserRef | undefined): string | null => (ref && typeof ref === 'object' ? ref.name : null)

/** /inventory/assemblies — posted kit assemblies and break-downs. */
export function AssembliesPage() {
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
        title="Inventory"
        description="Kits built from their components, and kits broken back down."
        actions={can(ASSEMBLE_PERMISSION) && <Button asChild><Link to="/inventory/assemblies/new"><PlusIcon data-icon="inline-start" /> New assembly</Link></Button>}
      />
      <SectionTabs tabs={INVENTORY_TABS} label="Inventory sections" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="flex items-end gap-1">
          <div className="min-w-0 flex-1"><StoreSelect value={storeId} onChange={reset(setStoreId)} placeholder="All stores" aria-label="Filter by store" /></div>
          {storeId && <Button type="button" variant="ghost" size="icon" aria-label="Clear store" onClick={() => reset(setStoreId)(null)}><XIcon /></Button>}
        </div>
        <Select value={kind} onValueChange={(v) => reset(setKind)(v as AssemblyKind | typeof ALL)}>
          <SelectTrigger className="w-full" aria-label="Filter by kind"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Assemble and break down</SelectItem>
            {KINDS.map((k) => <SelectItem key={k} value={k}>{ASSEMBLY_KIND[k].label}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1"><VariantPicker value={kit} onChange={reset(setKit)} filter={isKit} aria-label="Filter by kit" /></div>
          {kit && <Button type="button" variant="ghost" size="icon" aria-label="Clear kit" onClick={() => reset(setKit)(null)}><XIcon /></Button>}
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="asm-from" className="shrink-0">From</Label>
          <Input id="asm-from" type="date" value={from} max={to || undefined} onChange={(e) => reset(setFrom)(e.target.value)} />
          <Label htmlFor="asm-to" className="shrink-0">to</Label>
          <Input id="asm-to" type="date" value={to} min={from || undefined} onChange={(e) => reset(setTo)(e.target.value)} />
        </div>
        <div className="relative">
          <SearchIcon className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search by number" aria-label="Search by number" value={search} onChange={(e) => reset(setSearch)(e.target.value)} />
        </div>
      </div>

      {isPending ? (
        <LoadingState rows={5} label="Loading assemblies" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        filtered
          ? <EmptyState title="No assemblies match these filters" />
          : <EmptyState title="No assemblies yet" description="Give a product its kit components on the product page, then assemble kits here." />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label="Assemblies">
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead className="hidden md:table-cell">Date</TableHead>
                  <TableHead className="hidden sm:table-cell">Store</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Kit</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  {withCost && <TableHead className="hidden text-right lg:table-cell">Total cost</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-mono text-sm"><Link to={`/inventory/assemblies/${a.id}`} className="underline-offset-4 hover:underline">{a.number}</Link></TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{new Date(a.posted_at ?? a.created_at).toLocaleString()}</TableCell>
                    <TableCell className="hidden text-sm sm:table-cell">{a.store?.name ?? '—'}</TableCell>
                    <TableCell><KindBadge kind={a.kind} /></TableCell>
                    <TableCell className="text-sm">{variantLabel(a.kit_variant)}<div className="font-mono text-xs text-muted-foreground">{a.kit_variant?.sku}</div></TableCell>
                    <TableCell className="text-right font-mono">{trimDecimal(a.quantity)} {a.kit_variant?.unit_code}</TableCell>
                    {withCost && <TableCell className="hidden text-right font-mono lg:table-cell">{a.total_cost !== null ? formatMoney(a.total_cost, me.organization?.base_currency) : '—'}</TableCell>}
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

/** /inventory/assemblies/:assemblyId — header, the component lines and the batches they used. */
export function AssemblyPage() {
  const { assemblyId } = useParams()
  const { data, error, isPending, refetch } = useAssemblyQuery(assemblyId)

  if (isPending) return <LoadingState rows={5} label="Loading assembly" />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />
  return <AssemblyView assembly={data} />
}

function AssemblyView({ assembly }: { assembly: Assembly }) {
  const me = useAuth()
  const currency = me.organization?.base_currency
  const lines = assembly.lines ?? []
  const withCost = lines.some((l) => l.unit_cost !== null)
  // Assembling takes components out; breaking down puts them back.
  const sign = assembly.kind === 'assemble' ? '−' : '+'

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Back to assemblies"><Link to="/inventory/assemblies"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Assembly {assembly.number}</h1>
        <KindBadge kind={assembly.kind} />
      </div>
      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted-foreground">Kit</dt><dd>{variantLabel(assembly.kit_variant)} <span className="font-mono text-xs text-muted-foreground">{assembly.kit_variant?.sku}</span></dd></div>
            <div>
              <dt className="text-muted-foreground">{assembly.kind === 'assemble' ? 'Kits made' : 'Kits broken down'}</dt>
              <dd className="font-mono">{trimDecimal(assembly.quantity)} {assembly.kit_variant?.unit_code}</dd>
            </div>
            <div><dt className="text-muted-foreground">Store</dt><dd>{assembly.store?.name ?? '—'}</dd></div>
            <div><dt className="text-muted-foreground">Posted</dt><dd>{new Date(assembly.posted_at ?? assembly.created_at).toLocaleString()}{personName(assembly.created_by) && ` · ${personName(assembly.created_by)}`}</dd></div>
            {assembly.kit_batch && (
              <div>
                <dt className="text-muted-foreground">Kit batch</dt>
                <dd><BatchLink id={assembly.kit_batch.id} className="font-mono">{assembly.kit_batch.batch_number}</BatchLink>{assembly.kit_batch.expires_on ? ` · exp ${assembly.kit_batch.expires_on}` : ''}</dd>
              </div>
            )}
            {assembly.kind === 'disassemble' && !!assembly.kit_allocations?.some((k) => k.batch_id) && (
              <div>
                <dt className="text-muted-foreground">Kit batches</dt>
                <dd>{assembly.kit_allocations.filter((k) => k.batch_id).map((k, i) => (
                  <span key={k.batch_id ?? i}>{i > 0 && ', '}<BatchLink id={k.batch_id} className="font-mono">{k.batch_number ?? 'Batch'}</BatchLink> × {trimDecimal(k.quantity)}</span>
                ))}</dd>
              </div>
            )}
            {assembly.kit_unit_cost !== null && <div><dt className="text-muted-foreground">Kit unit cost</dt><dd className="font-mono">{formatMoney(assembly.kit_unit_cost, currency, 4)}</dd></div>}
            {assembly.total_cost !== null && <div><dt className="text-muted-foreground">Total cost</dt><dd className="font-mono" data-testid="assembly-total">{formatMoney(assembly.total_cost, currency)}</dd></div>}
            {assembly.notes && <div className="sm:col-span-3"><dt className="text-muted-foreground">Notes</dt><dd className="whitespace-pre-line">{assembly.notes}</dd></div>}
          </dl>
        </CardContent>
      </Card>
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label="Assembly lines">
          <TableHeader>
            <TableRow>
              <TableHead>Component</TableHead>
              <TableHead className="text-right">{assembly.kind === 'assemble' ? 'Used' : 'Returned'}</TableHead>
              <TableHead className="hidden sm:table-cell">Batches</TableHead>
              {withCost && <TableHead className="hidden text-right md:table-cell">Unit cost</TableHead>}
              {withCost && <TableHead className="text-right">Total</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  <div className="font-medium">{variantLabel(l.component_variant)}</div>
                  <div className="font-mono text-xs text-muted-foreground">{l.component_variant?.sku}</div>
                </TableCell>
                <TableCell className={`text-right font-mono ${assembly.kind === 'assemble' ? 'text-destructive-soft-foreground' : 'text-success-soft-foreground'}`}>
                  {sign}{trimDecimal(l.quantity)} {l.component_variant?.unit_code}
                </TableCell>
                <TableCell className="hidden text-sm sm:table-cell">
                  {l.allocations?.some((b) => b.batch_id) ? (
                    <ul className="flex flex-col gap-0.5">
                      {l.allocations.filter((b) => b.batch_id).map((b, i) => (
                        <li key={b.batch_id ?? i}>
                          <BatchLink id={b.batch_id} className="font-mono">{b.batch_number ?? 'Batch'}</BatchLink> × {trimDecimal(b.quantity)}
                          {b.expires_on ? <span className="text-muted-foreground"> · exp {b.expires_on}</span> : null}
                          {b.unit_cost ? <span className="text-muted-foreground"> @ {formatMoney(b.unit_cost, undefined, 4)}</span> : null}
                        </li>
                      ))}
                    </ul>
                  ) : '—'}
                </TableCell>
                {withCost && <TableCell className="hidden text-right font-mono md:table-cell">{l.unit_cost !== null ? formatMoney(l.unit_cost, undefined, 4) : '—'}</TableCell>}
                {withCost && <TableCell className="text-right font-mono">{l.total_cost !== null ? formatMoney(l.total_cost, currency) : '—'}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

/** Error from a failed post: the components (or kit) that are short, or a message. */
type PostFailure = { short: ShortComponent[] } | { message: string }

const BATCH_TRACKED_MESSAGE = "This kit has batch-tracked components, so it can't be broken down here. Use a stock adjustment instead."

/** /inventory/assemblies/new — assemble kits from components, or break kits back down. */
export function NewAssemblyPage() {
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
  const qtyError = !qty ? 'Enter how many kits.' : !isPositiveQuantity(qty) ? 'Enter a quantity above zero (up to 3 decimals).' : kit && !kit.allow_decimal && !isWholeQuantity(qty) ? 'Whole units only.' : null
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
  const previewError = preview.error instanceof ApiError && preview.error.code === 'DISASSEMBLY_BATCH_TRACKED' ? BATCH_TRACKED_MESSAGE : null

  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setFailure(null) }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!canSubmit || !storeId || !kit) return
    setFailure(null)
    post.mutate({ store_id: storeId, kind, kit_variant_id: kit.id, quantity: normalizeQuantity(qty), notes: notes.trim() || null }, {
      onSuccess: (assembly) => {
        toast.success(`${assembling ? 'Assembly' : 'Break-down'} ${assembly.number} posted.`)
        navigate(`/inventory/assemblies/${assembly.id}`)
      },
      onError: (error) => {
        if (!(error instanceof ApiError)) return setFailure({ message: 'Please try again.' })
        const short = error.code === 'INSUFFICIENT_STOCK' ? shortComponents(error.details) : null
        if (short) return setFailure({ short })
        if (error.code === 'DISASSEMBLY_BATCH_TRACKED') return setFailure({ message: BATCH_TRACKED_MESSAGE })
        setFailure({ message: Object.values(error.fieldErrors)[0]?.[0] ?? error.message })
      },
    })
  }

  const nameOf = (variantId: string) => {
    if (kit && variantId === kit.id) return kit.label
    const row = rows.find((r) => r.component_variant_id === variantId)
    return row ? previewLabel(row) : 'A component'
  }

  return (
    <form onSubmit={submit} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Back to assemblies"><Link to="/inventory/assemblies"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">New assembly</h1>
      </div>

      <Card>
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label="Store"><StoreSelect value={storeId} onChange={change(setStoreId)} /></FormField>
          <FormField label="What to do" hint={assembling ? 'Components leave stock; finished kits come in at their cost.' : 'Kits leave stock at their average cost; the components come back.'}>
            <Select value={kind} onValueChange={(v) => change(setKind)(v as AssemblyKind)}>
              <SelectTrigger className="w-full" aria-label="What to do"><SelectValue /></SelectTrigger>
              <SelectContent>{KINDS.map((k) => <SelectItem key={k} value={k}>{ASSEMBLY_KIND[k].action}</SelectItem>)}</SelectContent>
            </Select>
          </FormField>
          <FormField label="Kit" hint="Only products with kit components are listed.">
            <VariantPicker value={kit} onChange={change(setKit)} stockedOnly filter={isKit} aria-label="Kit" />
          </FormField>
          <FormField label="Quantity" error={qtyError ?? undefined}>
            <Input inputMode="decimal" value={quantity} onChange={(e) => change(setQuantity)(e.target.value)} />
          </FormField>
          <FormField label="Notes" className="sm:col-span-2"><Textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{assembling ? 'Components needed' : 'Components that come back'}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3">
          {!ready ? (
            <p className="text-sm text-muted-foreground">Choose a store, a kit and a quantity to see the components.</p>
          ) : previewError ? (
            <p role="alert" className="text-sm text-destructive">{previewError}</p>
          ) : preview.error ? (
            <ErrorState error={preview.error} onRetry={() => preview.refetch()} />
          ) : !preview.data ? (
            <LoadingState rows={3} label="Loading components" />
          ) : (
            <>
              <div className="overflow-x-auto rounded-md border">
                <Table aria-label="Assembly preview">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Component</TableHead>
                      <TableHead className="text-right">{assembling ? 'Needed' : 'Comes back'}</TableHead>
                      <TableHead className="text-right">On hand</TableHead>
                      {assembling && <TableHead className="text-right">Short</TableHead>}
                      {showCost && <TableHead className="hidden text-right sm:table-cell">Est. cost</TableHead>}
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
                          {showCost && <TableCell className="hidden text-right font-mono sm:table-cell">{r.estimated_cost != null ? formatMoney(r.estimated_cost, currency) : '—'}</TableCell>}
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
              <div role="status" className="flex flex-col gap-1 text-sm">
                {assembling
                  ? <p className={componentsShort ? 'font-medium text-destructive' : undefined}>You can make up to {trimDecimal(preview.data.max_buildable)} {kit?.unit_code}{componentsShort ? ': not enough components for this quantity.' : '.'}</p>
                  : kitStock.quantity !== null && <p className={kitShort ? 'font-medium text-destructive' : undefined}>You can break down up to {trimDecimal(kitStock.quantity)} {kit?.unit_code}{kitShort ? ': not enough kits in this store.' : '.'}</p>}
                {preview.data.estimated_kit_unit_cost != null && <p className="text-muted-foreground">Estimated kit unit cost: <span className="font-mono">{formatMoney(preview.data.estimated_kit_unit_cost, currency, 4)}</span></p>}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {failure && (
        <div role="alert" className="rounded-md bg-destructive/15 p-3 text-sm text-destructive-soft-foreground">
          {'short' in failure ? (
            <>
              <p className="font-medium">Not enough stock — nothing was posted:</p>
              <ul className="mt-1 list-disc pl-5">
                {failure.short.map((s) => <li key={s.variant_id}>{nameOf(s.variant_id)}: need {trimDecimal(s.needed)}, have {trimDecimal(s.available)}</li>)}
              </ul>
            </>
          ) : failure.message}
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => navigate('/inventory/assemblies')}>Cancel</Button>
        <Button type="submit" disabled={!canSubmit}>
          {post.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {assembling ? 'Assemble kits' : 'Break down kits'}
        </Button>
      </div>
    </form>
  )
}

const previewLabel = (r: Pick<AssemblyPreviewRow, 'product_name' | 'variant_name'>) => (r.variant_name ? `${r.product_name} — ${r.variant_name}` : r.product_name)
