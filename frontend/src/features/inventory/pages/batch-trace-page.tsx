import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeftIcon, Loader2Icon, OctagonAlertIcon, UndoIcon } from 'lucide-react'
import { toast } from 'sonner'
import { InDesignOrder, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { useItemWords } from '@/components/common/page-part-context'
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
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import type { AdminTranslate } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'

/** `id`: what a page design calls the column (./batch-trace-page.design.ts). */
type Column<T> = { id: string; label: string; cell: (row: T) => ReactNode; numeric?: boolean }

/** One capped list of the trace; says so when more rows exist than shown. */
function TraceTable<T>({ label, list, columns, empty }: { label: string; list: TraceList<T>; columns: Column<T>[]; empty: string }) {
  const t = useT()
  const words = useItemWords()
  return (
    <section className="flex flex-col gap-2" aria-label={words('heading', label)}>
      <PageItem id="heading">{(words) => <h3 className="text-sm font-medium">{words(label)} <span className="text-muted-foreground">({list.count})</span></h3>}</PageItem>
      {list.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={words('heading', label)}>
            <TableHeader>
              <TableRow>{columns.map((c) => <TableHead key={c.label} column={c.id} className={c.numeric ? 'text-right' : undefined}>{c.label}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.map((row, i) => (
                <TableRow key={i}>{columns.map((c) => <TableCell key={c.label} column={c.id} className={c.numeric ? 'text-right font-mono' : 'text-sm'}>{c.cell(row)}</TableCell>)}</TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {list.count > list.rows.length && <p className="text-xs text-muted-foreground">{t('inventory.trace.showing', { shown: list.rows.length, count: list.count })}</p>}
    </section>
  )
}

const docLink = (t: AdminTranslate, path: string | null, number: string | null): ReactNode =>
  path ? <Link to={path} className="font-mono underline-offset-4 hover:underline">{number ?? t('inventory.trace.view')}</Link> : <span className="font-mono">{number ?? '—'}</span>
const qtyColumn = (t: AdminTranslate) => ({ id: 'quantity', label: t('inventory.col.quantity'), numeric: true, cell: (r: { quantity: string }) => trimDecimal(r.quantity) })
const storeColumn = (t: AdminTranslate) => ({ id: 'store', label: t('inventory.col.store'), cell: (r: { store: { name: string } | null }) => r.store?.name ?? '—' })

function buyerColumns(t: AdminTranslate, path: string, showCustomer: boolean, when: (iso: string | null) => string): Column<TraceSale>[] {
  return [
    { id: 'document', label: t('inventory.col.document'), cell: (r) => docLink(t, `${path}/${r.id}`, r.number) },
    { id: 'date', label: t('inventory.col.date'), cell: (r) => when(r.date) },
    storeColumn(t),
    ...(showCustomer ? [{ id: 'customer', label: t('inventory.trace.customer'), cell: (r: TraceSale) => r.customer?.name ?? '—' }, { id: 'phone', label: t('inventory.trace.phone'), cell: (r: TraceSale) => <span className="font-mono">{r.customer?.phone_masked ?? '—'}</span> }] : []),
    qtyColumn(t),
  ]
}

/** `id` names the card for tests ("on-hand"); `label` is in the current language. */
function Stat({ id, label, value, sub }: { id: string; label: string; value: string; sub?: string }) {
  return (
    <Card size="sm" data-testid={`trace-${id}`}>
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
  const t = useT()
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
  const invalid = reason.trim() === '' ? t('inventory.trace.giveReason') : null
  // Texting needs SMS switched on, and the "Batch recall" template on unless a message is typed.
  const smsProblem = !notify || !preview ? null
    : !preview.sms_ready ? t('inventory.trace.smsOff')
    : !preview.template_enabled && message.trim() === '' ? t('inventory.trace.templateOff')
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
        toast.success(queued ? `${t('inventory.trace.recalled', { batch: batch.batch_number })} ${t('inventory.trace.queued', { count: queued })}` : t('inventory.trace.recalled', { batch: batch.batch_number }))
        onOpenChange(false)
      },
      onError: (err) => {
        key.settle(err)
        setError(err instanceof ApiError ? errorMessage(err) : t('inventory.trace.recallFailed'))
      },
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('inventory.trace.recallTitle', { batch: batch.batch_number })}</DialogTitle>
            <DialogDescription>{t('inventory.trace.recallDescription', { product: variantLabel(batch.variant) })}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.reason}>{t('inventory.col.reason')}</Label>
            <Textarea id={ids.reason} rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={(touched && !!invalid) || undefined} />
            {touched && invalid && <p className="text-sm text-destructive">{invalid}</p>}
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Switch id={ids.block} checked={block} onCheckedChange={setBlock} />
              <Label htmlFor={ids.block}>{t('inventory.trace.blockSales')}</Label>
            </div>
            <p className="text-xs text-muted-foreground">{t('inventory.trace.blockHint')}</p>
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Switch id={ids.notify} checked={notify} onCheckedChange={setNotify} />
              <Label htmlFor={ids.notify}>{t('inventory.trace.textCustomers')}</Label>
            </div>
            <p className="text-xs text-muted-foreground" data-testid="recall-notify-count">
              {t('inventory.trace.recipients', { count: recipients })}
            </p>
          </div>
          {notify && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.message}>{t('inventory.trace.message')}</Label>
              <Textarea id={ids.message} rows={3} maxLength={480} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t('inventory.trace.messagePlaceholder')} />
              <p className="rounded-md bg-muted p-2 text-sm whitespace-pre-line" data-testid="recall-preview">{message.trim() || preview?.message || '—'}</p>
              {smsProblem && <p className="text-sm text-destructive">{smsProblem}</p>}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="destructive" disabled={recall.isPending || !!smsProblem}>
              {recall.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('inventory.trace.recall')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** /inventory/batches/:batchId — where a batch came from, where it is, and who bought it; recall from here. */
export function BatchTracePage() {
  const t = useT()
  const { batchId } = useParams()
  const { data, error, isPending, refetch } = useBatchTraceQuery(batchId)

  if (isPending) return <PagePart id="receipts"><LoadingState rows={6} label={t('inventory.trace.loading')} /></PagePart>
  if (error) return <PagePart id="receipts"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>
  return <BatchTraceView trace={data} />
}

function BatchTraceView({ trace }: { trace: BatchTrace }) {
  const t = useT()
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
        toast.success(t('inventory.trace.lifted'))
        setLifting(false)
      },
      onError: (err) => {
        liftKey.settle(err)
        setLiftError(err instanceof ApiError ? errorMessage(err) : t('inventory.trace.liftFailed'))
      },
    })
  }

  return (
    <PageLayout className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PageItems className="flex flex-wrap items-center gap-2">
            <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('inventory.trace.back')}><Link to="/inventory/batches"><ArrowLeftIcon /></Link></Button></PageItem>
            <div>
              <h1 className="font-heading text-2xl font-semibold tracking-tight">{t('inventory.trace.heading', { batch: batch.batch_number })}</h1>
              <PageItem id="product">
                <p className="text-sm text-muted-foreground">
                  {variantLabel(batch.variant)}{batch.variant?.sku && ` · ${batch.variant.sku}`}
                  {batch.manufactured_on && ` · ${t('inventory.trace.made', { date: batch.manufactured_on })}`}
                  {` · ${t('inventory.trace.expires', { date: batch.expires_on ?? '—' })}`}
                </p>
              </PageItem>
            </div>
            <PageItem id="state">
              {active && <Badge variant="destructive">{recall.blocks_sales ? t('inventory.trace.recalledBlocked') : t('inventory.recalls.recalled')}</Badge>}
              {recall?.state === 'lifted' && <Badge variant="outline">{t('inventory.trace.recallLifted')}</Badge>}
            </PageItem>
          </PageItems>
          {can(RECALL_PERMISSION) && (
            active
              ? <PageItem id="lift">{(words) => <Button variant="outline" onClick={() => setLifting(true)}><UndoIcon data-icon="inline-start" /> {words(t('inventory.trace.lift'))}</Button>}</PageItem>
              : <PageItem id="recall">{(words) => <Button variant="destructive" onClick={() => setRecalling(true)}><OctagonAlertIcon data-icon="inline-start" /> {words(t('inventory.trace.recall'))}</Button>}</PageItem>
          )}
        </div>
      </PagePart>

      {recall && (
        <PagePart id="recall">
          <Card size="sm" className={active ? 'border-destructive/40' : undefined}>
            <CardContent className="flex flex-col gap-1 text-sm" data-testid="recall-summary">
              <InDesignOrder>
                <PageItem id="recalled"><div>{t('inventory.trace.recalledAt', { when: when(recall.recalled_at) })}{recall.recalled_by?.name && ` ${t('inventory.byName', { name: recall.recalled_by.name })}`}: {recall.reason ?? '—'}</div></PageItem>
                <PageItem id="texted"><div className="text-muted-foreground">{t('inventory.trace.texted', { count: recall.notified })}</div></PageItem>
                {recall.state === 'lifted' && (
                  <PageItem id="lifted"><div className="text-muted-foreground">{t('inventory.trace.liftedAt', { when: when(recall.lifted_at) })}{recall.lifted_by?.name && ` ${t('inventory.byName', { name: recall.lifted_by.name })}`}{recall.lift_note && `: ${recall.lift_note}`}</div></PageItem>
                )}
              </InDesignOrder>
            </CardContent>
          </Card>
        </PagePart>
      )}

      <PagePart id="summary">
        <PageItems className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <PageItem id="received">{(words) => <Stat id="received" label={words(t('inventory.trace.received'))} value={totals.received} />}</PageItem>
          <PageItem id="sold">{(words) => <Stat id="sold" label={words(t('inventory.trace.sold'))} value={totals.sold} />}</PageItem>
          <PageItem id="returned">{(words) => <Stat id="returned" label={words(t('inventory.trace.returned'))} value={totals.returned_by_customers} sub={t('inventory.trace.returnedSub', { supplier: trimDecimal(totals.returned_to_supplier) })} />}</PageItem>
          <PageItem id="written_off">{(words) => <Stat id="written-off" label={words(t('inventory.trace.writtenOff'))} value={totals.written_off} />}</PageItem>
          <PageItem id="on_hand">{(words) => <Stat id="on-hand" label={words(t('inventory.col.onHand'))} value={totals.on_hand} />}</PageItem>
        </PageItems>
      </PagePart>

      <Tabs defaultValue="in">
        <PagePart id="tabs">
          <TabsList aria-label={t('inventory.trace.tabs')}>
            <InDesignOrder>
              <PageItem id="in">{(words) => <TabsTrigger value="in">{words(t('inventory.trace.tab.in'))}</TabsTrigger>}</PageItem>
              <PageItem id="now">{(words) => <TabsTrigger value="now">{words(t('inventory.trace.tab.now'))}</TabsTrigger>}</PageItem>
              <PageItem id="moves">{(words) => <TabsTrigger value="moves">{words(t('inventory.trace.tab.moves'))}</TabsTrigger>}</PageItem>
              <PageItem id="out">{(words) => <TabsTrigger value="out">{words(t('inventory.trace.tab.out'))}</TabsTrigger>}</PageItem>
            </InDesignOrder>
          </TabsList>
        </PagePart>
        <TabsContent value="in" className="pt-3">
          <PagePart id="receipts">
            <TraceTable label={t('inventory.trace.receipts')} list={trace.receipts} empty={t('inventory.trace.receiptsEmpty')}
              columns={[
                { id: 'document', label: t('inventory.col.document'), cell: (r) => docLink(t, `/purchasing/receipts/${r.id}`, r.number) },
                { id: 'date', label: t('inventory.col.date'), cell: (r) => when(r.date) },
                { id: 'supplier', label: t('inventory.trace.supplier'), cell: (r) => r.supplier?.name ?? '—' },
                storeColumn(t),
                { ...qtyColumn(t), id: 'accepted', label: t('inventory.trace.accepted') },
              ]} />
          </PagePart>
        </TabsContent>
        <TabsContent value="now" className="pt-3">
          <PagePart id="per_store">
            <TraceTable label={t('inventory.trace.perStore')} list={{ rows: trace.on_hand, count: trace.on_hand.length }} empty={t('inventory.trace.perStoreEmpty')} columns={[storeColumn(t), qtyColumn(t)]} />
          </PagePart>
        </TabsContent>
        <TabsContent value="moves" className="pt-3">
          <PagePart id="moves">
            <TraceTable label={t('inventory.trace.moves')} list={trace.moves} empty={t('inventory.trace.movesEmpty')}
              columns={[
                { id: 'type', label: t('inventory.col.type'), cell: (r) => enumLabel(t, 'inventory.movement', r.type, MOVEMENT_LABELS[r.type] ?? r.type) },
                { id: 'document', label: t('inventory.col.document'), cell: (r) => docLink(t, serialReferencePath(r.reference_type, r.reference_id), r.number) },
                { id: 'date', label: t('inventory.col.date'), cell: (r) => when(r.date) },
                storeColumn(t),
                { id: 'reason', label: t('inventory.trace.reasonSupplier'), cell: (r) => r.supplier?.name ?? (r.reason ? enumLabel(t, 'inventory.reason', r.reason, REASON_LABELS[r.reason as AdjustmentReason] ?? r.reason) : '—') },
                { id: 'change', label: t('inventory.col.change'), numeric: true, cell: (r) => `${r.quantity.startsWith('-') ? '−' : '+'}${trimDecimal(r.quantity.replace('-', ''))}` },
              ]} />
          </PagePart>
        </TabsContent>
        <TabsContent value="out" className="flex flex-col gap-6 pt-3">
          <PagePart id="till_sales">
            {!showCustomer && (trace.sales.rows.length > 0 || trace.web_orders.rows.length > 0) && (
              <PageItem id="note">{(words) => <p className="text-sm text-muted-foreground">{words(t('inventory.trace.noCustomerAccess'))}</p>}</PageItem>
            )}
            <TraceTable label={t('inventory.trace.tillSales')} list={trace.sales} empty={t('inventory.trace.tillSalesEmpty')} columns={buyerColumns(t, '/sales', showCustomer, when)} />
          </PagePart>
          <PagePart id="web_orders">
            <TraceTable label={t('inventory.trace.webOrders')} list={trace.web_orders} empty={t('inventory.trace.webOrdersEmpty')} columns={buyerColumns(t, '/web-orders', showCustomer, when)} />
          </PagePart>
          <PagePart id="returns">
            <TraceTable label={t('inventory.trace.returns')} list={trace.returns} empty={t('inventory.trace.returnsEmpty')}
              columns={[
                { id: 'document', label: t('inventory.col.document'), cell: (r) => docLink(t, `${r.kind === 'web_return' ? '/web-returns' : '/returns'}/${r.id}`, r.number) },
                { id: 'type', label: t('inventory.col.type'), cell: (r) => (r.kind === 'web_return' ? t('inventory.trace.webReturn') : t('inventory.movement.sale_return')) },
                { id: 'date', label: t('inventory.col.date'), cell: (r) => when(r.date) },
                storeColumn(t),
                qtyColumn(t),
              ]} />
          </PagePart>
        </TabsContent>
      </Tabs>

      {recalling && <RecallDialog trace={trace} open={recalling} onOpenChange={setRecalling} />}
      <ReasonDialog
        key={lifting ? 'lift' : 'closed'}
        open={lifting}
        onOpenChange={(open) => !open && setLifting(false)}
        title={t('inventory.trace.liftTitle', { batch: batch.batch_number })}
        description={t('inventory.trace.liftDescription')}
        confirmLabel={t('inventory.trace.lift')}
        pending={lift.isPending}
        error={liftError}
        hint={t('inventory.trace.liftHint')}
        onConfirm={onLift}
      />
    </PageLayout>
  )
}
