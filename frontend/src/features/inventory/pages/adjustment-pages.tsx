import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeftIcon, BanIcon, CheckIcon, Loader2Icon, PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { emptyLine } from '@/components/common/line-values'
import { LinesEditor } from '@/components/common/lines-editor'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import {
  ADJUSTMENT_STATUS, REASON_LABELS, useAdjustmentQuery, useAdjustmentsQuery, usePostAdjustmentMutation, variantLabel,
  type Adjustment, type AdjustmentReason, type AdjustmentStatus, type UserRef,
} from '@/features/inventory/api'
import { APPROVE_WRITE_OFF_PERMISSION, prefillLine, prefillOf, useAdjustmentDecisionMutation } from '@/features/inventory/batch-api'
import { BatchLink } from '@/features/inventory/components/batch-link'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { ReasonDialog } from '@/features/procurement/components/shared'
import { useIdempotencyKey } from '@/features/returns/api'
import { ApiError } from '@/lib/api/client'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { handleLinesError, linesSchema, toApiLine, toCountApiLine } from '@/features/inventory/lines'
import { formatMoney, trimDecimal } from '@/lib/money'

const STATUS_FILTERS = [{ value: 'all', label: 'All statuses' }, ...(Object.keys(ADJUSTMENT_STATUS) as AdjustmentStatus[]).map((s) => ({ value: s, label: ADJUSTMENT_STATUS[s].label }))]

function StatusBadge({ status }: { status: AdjustmentStatus | undefined }) {
  const s = ADJUSTMENT_STATUS[status ?? 'posted']
  return <Badge variant={s.variant}>{s.label}</Badge>
}

export function AdjustmentsPage() {
  const can = useCan()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('all')
  const filters = { status: status === 'all' ? undefined : status }
  const { data, error, isPending, refetch } = useAdjustmentsQuery({ page, ...filters })
  // SC6: write-offs waiting for a decision (the count only).
  const mayApprove = can(APPROVE_WRITE_OFF_PERMISSION)
  const pending = useAdjustmentsQuery({ status: 'pending_approval', per_page: 1 }, mayApprove).data?.pagination.total ?? 0

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inventory"
        description="Stock adjustments: opening stock, counts, damage and other corrections."
        actions={
          <>
            <ExportMenu list="adjustments" query={filters} disabled={!data?.items.length} />
            {can('inventory.adjust') && <Button asChild><Link to="/inventory/adjustments/new"><PlusIcon data-icon="inline-start" /> New adjustment</Link></Button>}
          </>
        }
      />
      <SectionTabs tabs={INVENTORY_TABS} label="Inventory sections" />
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-56">
          <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
            <SelectTrigger className="w-full" aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent>{STATUS_FILTERS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {mayApprove && pending > 0 && status !== 'pending_approval' && (
          <Button variant="outline" size="sm" onClick={() => { setStatus('pending_approval'); setPage(1) }}>
            {pending} {pending === 1 ? 'write-off is' : 'write-offs are'} waiting for your approval
          </Button>
        )}
      </div>
      {isPending ? (
        <LoadingState rows={5} label="Loading adjustments" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        status === 'all'
          ? <EmptyState title="No adjustments yet" description="Start by posting your opening stock." />
          : <EmptyState title="No adjustments with this status" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Store</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Lines</TableHead>
                  <TableHead className="hidden md:table-cell">Posted</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-mono text-sm">
                      <Link to={`/inventory/adjustments/${a.id}`} className="underline-offset-4 hover:underline">{a.number}</Link>
                    </TableCell>
                    <TableCell><Badge variant="outline">{REASON_LABELS[a.reason]}</Badge></TableCell>
                    <TableCell className="text-sm">{a.store?.name}</TableCell>
                    <TableCell><StatusBadge status={a.status} /></TableCell>
                    <TableCell className="text-right">{a.lines_count}</TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{new Date(a.created_at).toLocaleString()}</TableCell>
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

const PENDING_NOTICE = "Waiting for a manager's approval — stock is not changed yet."

const REASONS = Object.keys(REASON_LABELS) as AdjustmentReason[]
const LINE_OPTIONS = { signed: true, cost: 'optional', batch: 'signed', serials: 'signed' } as const
/** Reason "Stock count" (Q1 §1): lines carry the counted quantity; the server posts the difference. */
const COUNT_OPTIONS = { count: true, cost: 'optional', batch: 'out' } as const

const header = {
  store_id: z.string({ error: 'Choose a store.' }).min(1, 'Choose a store.'),
  reason: z.enum(REASONS as [AdjustmentReason, ...AdjustmentReason[]]),
  note: z.string().max(1000),
}
const schema = z.object({ ...header, lines: linesSchema(LINE_OPTIONS) })
const countSchema = z.object({ ...header, lines: linesSchema(COUNT_OPTIONS) })
type Values = z.infer<typeof schema>

const signedResolver = zodResolver(schema)
const countResolver = zodResolver(countSchema)

function reasonHint(reason: AdjustmentReason): string {
  if (reason === 'count') return 'Enter what you counted on the shelf. The system works out the difference and checks the stock again when you post.'
  if (reason === 'opening') return 'Opening stock lines must be positive.'
  if (['damage', 'expiry', 'theft'].includes(reason)) return 'This reason only removes stock: use negative quantities.'
  return 'Positive adds stock, negative removes it.'
}

/** SC6: a write-off from the near-expiry list arrives with its store, batch and quantity (reason Expiry). */
function defaultsFrom(state: unknown): Values {
  const p = prefillOf(state)
  if (!p) return { store_id: '', reason: 'opening', note: '', lines: [emptyLine()] }
  return { store_id: p.store_id, reason: 'expiry', note: '', lines: [prefillLine(p, `-${trimDecimal(p.quantity)}`)] }
}

export function NewAdjustmentPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const post = usePostAdjustmentMutation()
  const form = useForm<Values>({
    resolver: (values, context, options) => (values.reason === 'count' ? countResolver : signedResolver)(values, context, options),
    defaultValues: defaultsFrom(location.state),
  })
  const { errors } = form.formState
  const [storeId, reason] = useWatch({ control: form.control, name: ['store_id', 'reason'] })
  const counting = reason === 'count'

  const onSubmit = form.handleSubmit((values) =>
    post.mutate(
      { store_id: values.store_id, reason: values.reason, note: values.note.trim() || null, lines: values.lines.map((l) => (values.reason === 'count' ? toCountApiLine(l, COUNT_OPTIONS) : toApiLine(l, LINE_OPTIONS))) },
      {
        onSuccess: (adjustment) => {
          if (adjustment.status === 'pending_approval') {
            toast.info(`Adjustment ${adjustment.number}: ${PENDING_NOTICE}`)
            navigate(`/inventory/adjustments/${adjustment.id}`)
            return
          }
          toast.success(`Adjustment ${adjustment.number} posted.`)
          navigate(values.reason === 'count' ? `/inventory/adjustments/${adjustment.id}` : '/inventory/adjustments')
        },
        onError: (error) => handleLinesError(error, form.setError, ['store_id', 'reason', 'note', 'lines'], values.lines),
      },
    ),
  )

  return (
    <form onSubmit={onSubmit} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Back to adjustments"><Link to="/inventory/adjustments"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">New stock adjustment</h1>
      </div>

      <Card>
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label="Store" error={errors.store_id?.message}>
            <Controller control={form.control} name="store_id" render={({ field }) => <StoreSelect value={field.value || null} onChange={field.onChange} invalid={!!errors.store_id} />} />
          </FormField>
          <FormField label="Reason" error={errors.reason?.message} hint={reasonHint(reason)}>
            <Controller control={form.control} name="reason" render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger className="w-full" aria-label="Reason"><SelectValue /></SelectTrigger>
                <SelectContent>{REASONS.map((r) => <SelectItem key={r} value={r}>{REASON_LABELS[r]}</SelectItem>)}</SelectContent>
              </Select>
            )} />
          </FormField>
          <FormField label="Note" error={errors.note?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('note')} /></FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Lines</CardTitle></CardHeader>
        <CardContent>
          <LinesEditor control={form.control} register={form.register} setValue={form.setValue} errors={errors} config={{ ...(counting ? COUNT_OPTIONS : LINE_OPTIONS), storeId, stockedOnly: true }} />
          <p className="mt-2 text-xs text-muted-foreground">
            {counting
              ? 'Lines that match the stock are skipped. The unit cost is used only when the count is higher than the stock; leave it empty to use the purchase price.'
              : "Leave unit cost empty to use the product's purchase price. Removals always leave at the current average cost."}
          </p>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => navigate('/inventory/adjustments')}>Cancel</Button>
        <Button type="submit" disabled={post.isPending}>
          {post.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          Post adjustment
        </Button>
      </div>
    </form>
  )
}

/** /inventory/adjustments/:adjustmentId — the posted lines; stock counts show counted vs system. */
export function AdjustmentPage() {
  const { adjustmentId } = useParams()
  const { data, error, isPending, refetch } = useAdjustmentQuery(adjustmentId)

  if (isPending) return <LoadingState rows={5} label="Loading adjustment" />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  return <AdjustmentView adjustment={data} />
}

const personName = (ref: UserRef | undefined): string | null => (ref && typeof ref === 'object' ? ref.name : null)

/** SC6: approve (posts it now, re-checking stock) or reject a write-off waiting for approval. */
function ApprovalActions({ adjustment }: { adjustment: Adjustment }) {
  const me = useAuth()
  const decide = useAdjustmentDecisionMutation()
  const key = useIdempotencyKey()
  const [rejecting, setRejecting] = useState(false)
  const [rejectError, setRejectError] = useState<string | null>(null)
  const creator = adjustment.created_by && typeof adjustment.created_by === 'object' ? adjustment.created_by.id : adjustment.created_by
  const own = !!creator && creator === me.user.id

  const run = (action: 'approve' | 'reject', reason?: string) => {
    const payload = { id: adjustment.id, action, reason }
    setRejectError(null)
    decide.mutate({ ...payload, idempotencyKey: key.keyFor(payload) }, {
      onSuccess: () => {
        key.settle()
        toast.success(action === 'approve' ? `Adjustment ${adjustment.number} approved and posted.` : `Adjustment ${adjustment.number} rejected.`)
        setRejecting(false)
      },
      onError: (error) => {
        key.settle(error)
        const message = error instanceof ApiError ? error.message : 'Please try again.'
        if (action === 'reject') setRejectError(message)
        else toast.error(`Not approved: ${message}`)
      },
    })
  }

  return (
    <>
      {own ? (
        <p className="text-sm text-muted-foreground">You saved this write-off: another manager must approve it.</p>
      ) : (
        <div className="flex gap-2">
          <Button variant="outline" disabled={decide.isPending} onClick={() => setRejecting(true)}><BanIcon data-icon="inline-start" /> Reject</Button>
          <Button disabled={decide.isPending} onClick={() => run('approve')}>
            {decide.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <CheckIcon data-icon="inline-start" />} Approve
          </Button>
        </div>
      )}
      <ReasonDialog
        key={rejecting ? 'reject' : 'closed'}
        open={rejecting}
        onOpenChange={(open) => !open && setRejecting(false)}
        title={`Reject ${adjustment.number}`}
        description="Nothing is posted; the person who saved it sees your reason."
        confirmLabel="Reject"
        pending={decide.isPending}
        error={rejectError}
        onConfirm={(reason) => run('reject', reason)}
      />
    </>
  )
}

function AdjustmentView({ adjustment }: { adjustment: Adjustment }) {
  const can = useCan()
  const lines = adjustment.lines ?? []
  const counted = lines.some((l) => l.counted_quantity != null)
  const withCost = lines.some((l) => l.unit_cost !== null)
  const status = adjustment.status ?? 'posted'

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label="Back to adjustments"><Link to="/inventory/adjustments"><ArrowLeftIcon /></Link></Button>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Adjustment {adjustment.number}</h1>
          <Badge variant="outline">{REASON_LABELS[adjustment.reason]}</Badge>
          <StatusBadge status={adjustment.status} />
        </div>
        {status === 'pending_approval' && can(APPROVE_WRITE_OFF_PERMISSION) && <ApprovalActions adjustment={adjustment} />}
      </div>
      {status === 'pending_approval' && <p role="status" className="rounded-md bg-warning/18 p-3 text-sm text-warning-soft-foreground">{PENDING_NOTICE}</p>}
      {status === 'rejected' && (
        <p className="rounded-md bg-destructive/15 p-3 text-sm text-destructive-soft-foreground">
          Rejected{personName(adjustment.rejected_by) && ` by ${personName(adjustment.rejected_by)}`}: {adjustment.rejection_reason ?? '—'}. Nothing was posted.
        </p>
      )}
      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-muted-foreground">Store</dt><dd>{adjustment.store?.name ?? '—'}</dd></div>
            <div><dt className="text-muted-foreground">{status === 'posted' ? 'Posted' : 'Saved'}</dt><dd>{new Date(adjustment.created_at).toLocaleString()}{personName(adjustment.created_by) && ` · ${personName(adjustment.created_by)}`}</dd></div>
            {adjustment.value != null && <div><dt className="text-muted-foreground">Value at cost</dt><dd className="font-mono">{formatMoney(adjustment.value)}</dd></div>}
            {adjustment.note && <div className="sm:col-span-3"><dt className="text-muted-foreground">Note</dt><dd className="whitespace-pre-line">{adjustment.note}</dd></div>}
          </dl>
        </CardContent>
      </Card>
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label="Adjustment lines">
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="hidden sm:table-cell">Batch</TableHead>
              {counted && <TableHead className="text-right">Counted</TableHead>}
              {counted && <TableHead className="text-right">System</TableHead>}
              <TableHead className="text-right">{counted ? 'Difference' : 'Change'}</TableHead>
              {withCost && <TableHead className="hidden text-right md:table-cell">Unit cost</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l) => {
              const negative = l.quantity.trim().startsWith('-')
              return (
                <TableRow key={l.id}>
                  <TableCell>
                    <div className="font-medium">{variantLabel(l.variant)}</div>
                    <div className="font-mono text-xs text-muted-foreground">{l.variant?.sku}</div>
                  </TableCell>
                  <TableCell className="hidden text-sm sm:table-cell">{l.batch ? <><BatchLink id={l.batch.id}>{l.batch.batch_number}</BatchLink>{l.batch.expires_on ? ` · exp ${l.batch.expires_on}` : ''}</> : '—'}</TableCell>
                  {counted && <TableCell className="text-right font-mono">{l.counted_quantity != null ? trimDecimal(l.counted_quantity) : '—'}</TableCell>}
                  {counted && <TableCell className="text-right font-mono">{l.system_quantity != null ? trimDecimal(l.system_quantity) : '—'}</TableCell>}
                  <TableCell className={negative ? 'text-right font-mono text-destructive-soft-foreground' : 'text-right font-mono text-success-soft-foreground'}>
                    {negative ? '−' : '+'}{trimDecimal(l.quantity.replace('-', ''))} {l.variant?.unit_code}
                  </TableCell>
                  {withCost && <TableCell className="hidden text-right font-mono md:table-cell">{l.unit_cost !== null ? formatMoney(l.unit_cost, undefined, 4) : '—'}</TableCell>}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      {counted && <p className="text-xs text-muted-foreground">System = the stock the count was compared with when it was posted. Lines that matched the stock were skipped.</p>}
    </div>
  )
}
