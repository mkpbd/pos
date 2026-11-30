import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeftIcon, Loader2Icon, OctagonAlertIcon, UndoIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { MOVEMENT_LABELS, REASON_LABELS, serialReferencePath, variantLabel, type AdjustmentReason } from '@/features/inventory/api'
import { RECALL_PERMISSION, useBatchTraceQuery, useLiftRecallMutation, useRecallBatchMutation, type BatchTrace, type TraceList, type TraceSale } from '@/features/inventory/batch-api'
import { ReasonDialog } from '@/features/procurement/components/shared'
import { useIdempotencyKey } from '@/features/returns/api'
import { formatDateTime } from '@/features/web-orders/orders'
import { ApiError } from '@/lib/api/client'
import { trimDecimal } from '@/lib/money'

type Column<T> = { label: string; cell: (row: T) => ReactNode; numeric?: boolean }

/** One capped list of the trace; says so when more rows exist than shown. */
function TraceTable<T>({ label, list, columns, empty }: { label: string; list: TraceList<T>; columns: Column<T>[]; empty: string }) {
  return (
    <section className="flex flex-col gap-2" aria-label={label}>
      <h3 className="text-sm font-medium">{label} <span className="text-muted-foreground">({list.count})</span></h3>
      {list.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={label}>
            <TableHeader>
              <TableRow>{columns.map((c) => <TableHead key={c.label} className={c.numeric ? 'text-right' : undefined}>{c.label}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.map((row, i) => (
                <TableRow key={i}>{columns.map((c) => <TableCell key={c.label} className={c.numeric ? 'text-right font-mono' : 'text-sm'}>{c.cell(row)}</TableCell>)}</TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {list.count > list.rows.length && <p className="text-xs text-muted-foreground">Showing the newest {list.rows.length} of {list.count}.</p>}
    </section>
  )
}

const docLink = (path: string | null, number: string | null): ReactNode =>
  path ? <Link to={path} className="font-mono underline-offset-4 hover:underline">{number ?? 'View'}</Link> : <span className="font-mono">{number ?? '—'}</span>
const qty = { label: 'Quantity', numeric: true, cell: (r: { quantity: string }) => trimDecimal(r.quantity) }
const store = { label: 'Store', cell: (r: { store: { name: string } | null }) => r.store?.name ?? '—' }

function buyerColumns(path: string, showCustomer: boolean, when: (iso: string | null) => string): Column<TraceSale>[] {
  return [
    { label: 'Document', cell: (r) => docLink(`${path}/${r.id}`, r.number) },
    { label: 'Date', cell: (r) => when(r.date) },
    store,
    ...(showCustomer ? [{ label: 'Customer', cell: (r: TraceSale) => r.customer?.name ?? '—' }, { label: 'Phone', cell: (r: TraceSale) => <span className="font-mono">{r.customer?.phone_masked ?? '—'}</span> }] : []),
    qty,
  ]
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card size="sm" data-testid={`trace-${label.toLowerCase().replace(/ /g, '-')}`}>
      <CardContent>
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className="font-mono text-xl font-semibold">{trimDecimal(value)}</div>
        {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
      </CardContent>
    </Card>
  )
}

/** Recall: reason, block sales, and optionally text the customers who bought from the batch. */
function RecallDialog({ trace, open, onOpenChange }: { trace: BatchTrace; open: boolean; onOpenChange: (open: boolean) => void }) {
  const ids = { reason: useId(), block: useId(), notify: useId(), message: useId() }
  const recall = useRecallBatchMutation()
  const key = useIdempotencyKey()
  const [reason, setReason] = useState('')
  const [block, setBlock] = useState(true)
  const [notify, setNotify] = useState(false)
  const [message, setMessage] = useState('')
  const [touched, setTouched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { batch } = trace
  const preview = trace.recall_preview
  const recipients = preview?.recipients ?? 0
  const invalid = reason.trim() === '' ? 'Give a reason.' : null
  // Texting needs SMS switched on, and the "Batch recall" template on unless a message is typed.
  const smsProblem = !notify || !preview ? null
    : !preview.sms_ready ? 'Text messages are not set up — switch SMS on in Settings → SMS.'
    : !preview.template_enabled && message.trim() === '' ? 'The “Batch recall” text is switched off in Settings → SMS; type a message to send instead.'
    : null

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (invalid) return
    const input = { reason: reason.trim(), block_sales: block, notify_customers: notify, ...(notify && message.trim() ? { message: message.trim() } : {}) }
    setError(null)
    recall.mutate({ id: batch.id, input, idempotencyKey: key.keyFor(input) }, {
      onSuccess: (result) => {
        key.settle()
        const queued = result.notices?.queued
        toast.success(`Batch ${batch.batch_number} recalled.${queued ? ` ${queued} ${queued === 1 ? 'text' : 'texts'} queued.` : ''}`)
        onOpenChange(false)
      },
      onError: (err) => {
        key.settle(err)
        setError(err instanceof ApiError ? err.message : 'The recall could not be saved.')
      },
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Recall batch {batch.batch_number}</DialogTitle>
            <DialogDescription>{variantLabel(batch.variant)}. The recall and every text sent are kept in the batch’s history.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.reason}>Reason</Label>
            <Textarea id={ids.reason} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={(touched && !!invalid) || undefined} />
            {touched && invalid && <p className="text-sm text-destructive">{invalid}</p>}
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Switch id={ids.block} checked={block} onCheckedChange={setBlock} />
              <Label htmlFor={ids.block}>Block sales</Label>
            </div>
            <p className="text-xs text-muted-foreground">The till and the web shop stop taking stock from this batch; other batches are used instead.</p>
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Switch id={ids.notify} checked={notify} onCheckedChange={setNotify} />
              <Label htmlFor={ids.notify}>Text customers</Label>
            </div>
            <p className="text-xs text-muted-foreground" data-testid="recall-notify-count">
              {recipients} {recipients === 1 ? 'customer' : 'customers'} will get an SMS (each phone once).
            </p>
          </div>
          {notify && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.message}>Message (optional)</Label>
              <Textarea id={ids.message} rows={3} maxLength={480} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Leave empty to send the “Batch recall” text below." />
              <p className="rounded-md bg-muted p-2 text-sm whitespace-pre-line" data-testid="recall-preview">{message.trim() || preview?.message || '—'}</p>
              {smsProblem && <p className="text-sm text-destructive">{smsProblem}</p>}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="destructive" disabled={recall.isPending || !!smsProblem}>
              {recall.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              Recall batch
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** /inventory/batches/:batchId — where a batch came from, where it is, and who bought it; recall from here. */
export function BatchTracePage() {
  const { batchId } = useParams()
  const { data, error, isPending, refetch } = useBatchTraceQuery(batchId)

  if (isPending) return <LoadingState rows={6} label="Loading batch" />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />
  return <BatchTraceView trace={data} />
}

function BatchTraceView({ trace }: { trace: BatchTrace }) {
  const me = useAuth()
  const can = useCan()
  const lift = useLiftRecallMutation()
  const liftKey = useIdempotencyKey()
  const [recalling, setRecalling] = useState(false)
  const [lifting, setLifting] = useState(false)
  const [liftError, setLiftError] = useState<string | null>(null)
  const { batch, totals } = trace
  const recall = batch.recall
  const active = recall?.state === 'active'
  const showCustomer = [...trace.sales.rows, ...trace.web_orders.rows].some((r) => r.customer !== undefined)
  const tz = me.organization?.timezone
  const when = (iso: string | null) => formatDateTime(iso, tz)

  const onLift = (note: string) => {
    const payload = { id: batch.id, note }
    setLiftError(null)
    lift.mutate({ ...payload, idempotencyKey: liftKey.keyFor(payload) }, {
      onSuccess: () => {
        liftKey.settle()
        toast.success('Recall lifted — the batch can be sold again.')
        setLifting(false)
      },
      onError: (err) => {
        liftKey.settle(err)
        setLiftError(err instanceof ApiError ? err.message : 'The recall could not be lifted.')
      },
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label="Back to batches"><Link to="/inventory/batches"><ArrowLeftIcon /></Link></Button>
          <div>
            <h1 className="font-heading text-2xl font-semibold tracking-tight">Batch {batch.batch_number}</h1>
            <p className="text-sm text-muted-foreground">
              {variantLabel(batch.variant)}{batch.variant?.sku && ` · ${batch.variant.sku}`}
              {batch.manufactured_on && ` · made ${batch.manufactured_on}`}
              {` · expires ${batch.expires_on ?? '—'}`}
            </p>
          </div>
          {active && <Badge variant="destructive">{recall.blocks_sales ? 'Recalled · sales blocked' : 'Recalled'}</Badge>}
          {recall?.state === 'lifted' && <Badge variant="outline">Recall lifted</Badge>}
        </div>
        {can(RECALL_PERMISSION) && (
          active
            ? <Button variant="outline" onClick={() => setLifting(true)}><UndoIcon data-icon="inline-start" /> Lift recall</Button>
            : <Button variant="destructive" onClick={() => setRecalling(true)}><OctagonAlertIcon data-icon="inline-start" /> Recall batch</Button>
        )}
      </div>

      {recall && (
        <Card size="sm" className={active ? 'border-destructive/40' : undefined}>
          <CardContent className="flex flex-col gap-1 text-sm" data-testid="recall-summary">
            <div>Recalled {when(recall.recalled_at)}{recall.recalled_by?.name && ` by ${recall.recalled_by.name}`}: {recall.reason ?? '—'}</div>
            <div className="text-muted-foreground">{recall.notified} {recall.notified === 1 ? 'customer' : 'customers'} texted.</div>
            {recall.state === 'lifted' && (
              <div className="text-muted-foreground">Lifted {when(recall.lifted_at)}{recall.lifted_by?.name && ` by ${recall.lifted_by.name}`}{recall.lift_note && `: ${recall.lift_note}`}</div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Received" value={totals.received} />
        <Stat label="Sold" value={totals.sold} />
        <Stat label="Returned" value={totals.returned_by_customers} sub={`by customers · ${trimDecimal(totals.returned_to_supplier)} to the supplier`} />
        <Stat label="Written off" value={totals.written_off} />
        <Stat label="On hand" value={totals.on_hand} />
      </div>

      <Tabs defaultValue="in">
        <TabsList aria-label="Batch trace">
          <TabsTrigger value="in">In</TabsTrigger>
          <TabsTrigger value="now">Now</TabsTrigger>
          <TabsTrigger value="moves">Moves</TabsTrigger>
          <TabsTrigger value="out">Sold to</TabsTrigger>
        </TabsList>
        <TabsContent value="in" className="pt-3">
          <TraceTable label="Goods receipts" list={trace.receipts} empty="Not received on a goods receipt (e.g. opening stock)."
            columns={[
              { label: 'Document', cell: (r) => docLink(`/purchasing/receipts/${r.id}`, r.number) },
              { label: 'Date', cell: (r) => when(r.date) },
              { label: 'Supplier', cell: (r) => r.supplier?.name ?? '—' },
              store,
              { ...qty, label: 'Accepted' },
            ]} />
        </TabsContent>
        <TabsContent value="now" className="pt-3">
          <TraceTable label="Stock per store" list={{ rows: trace.on_hand, count: trace.on_hand.length }} empty="None of this batch is in stock." columns={[store, qty]} />
        </TabsContent>
        <TabsContent value="moves" className="pt-3">
          <TraceTable label="Transfers, adjustments and returns to the supplier" list={trace.moves} empty="No transfers, adjustments or returns."
            columns={[
              { label: 'Type', cell: (r) => MOVEMENT_LABELS[r.type] ?? r.type },
              { label: 'Document', cell: (r) => docLink(serialReferencePath(r.reference_type, r.reference_id), r.number) },
              { label: 'Date', cell: (r) => when(r.date) },
              store,
              { label: 'Reason / supplier', cell: (r) => r.supplier?.name ?? (r.reason ? (REASON_LABELS[r.reason as AdjustmentReason] ?? r.reason) : '—') },
              { label: 'Change', numeric: true, cell: (r) => `${r.quantity.startsWith('-') ? '−' : '+'}${trimDecimal(r.quantity.replace('-', ''))}` },
            ]} />
        </TabsContent>
        <TabsContent value="out" className="flex flex-col gap-6 pt-3">
          {!showCustomer && (trace.sales.rows.length > 0 || trace.web_orders.rows.length > 0) && (
            <p className="text-sm text-muted-foreground">Customer names and phones need permission to view customers.</p>
          )}
          <TraceTable label="Till sales" list={trace.sales} empty="Not sold at the till." columns={buyerColumns('/sales', showCustomer, when)} />
          <TraceTable label="Web orders" list={trace.web_orders} empty="Not sold online." columns={buyerColumns('/web-orders', showCustomer, when)} />
          <TraceTable label="Returned by customers" list={trace.returns} empty="No returns."
            columns={[
              { label: 'Document', cell: (r) => docLink(`${r.kind === 'web_return' ? '/web-returns' : '/returns'}/${r.id}`, r.number) },
              { label: 'Type', cell: (r) => (r.kind === 'web_return' ? 'Web return' : 'Sale return') },
              { label: 'Date', cell: (r) => when(r.date) },
              store,
              qty,
            ]} />
        </TabsContent>
      </Tabs>

      {recalling && <RecallDialog trace={trace} open={recalling} onOpenChange={setRecalling} />}
      <ReasonDialog
        key={lifting ? 'lift' : 'closed'}
        open={lifting}
        onOpenChange={(open) => !open && setLifting(false)}
        title={`Lift the recall of ${batch.batch_number}`}
        description="The batch can be sold again. The recall stays in its history."
        confirmLabel="Lift recall"
        pending={lift.isPending}
        error={liftError}
        hint="Kept with the recall."
        onConfirm={onLift}
      />
    </div>
  )
}
