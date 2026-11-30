import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeftIcon, ClipboardCheckIcon, Loader2Icon, PlusIcon, TagIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { emptyLine, packValues, withAcceptedQuantity, type LineValue } from '@/components/common/line-values'
import { LinesEditor } from '@/components/common/lines-editor'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PdfButton } from '@/components/common/pdf-button'
import { SerialsDialog } from '@/components/common/serials-dialog'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { variantLabel } from '@/features/inventory/api'
import { prefillLine, prefillOf } from '@/features/inventory/batch-api'
import { handleLinesError, linesSchema, serialErrors, toApiLine, toPurchaseApiLine } from '@/features/inventory/lines'
import { DocumentLinesTable, EFFECTIVE_COST_LABEL, LinesTotalsPreview } from '@/features/purchasing/components/document-totals'
import { SupplierSelect } from '@/features/purchasing/components/supplier-select'
import { ReceiptPaymentStatus } from '@/features/purchasing/components/receipt-payment-status'
import { InspectDialog } from '@/features/purchasing/components/inspect-dialog'
import { hasRejection, REJECTION_REASONS, rejectionErrors, rejectionReasonLabel } from '@/features/purchasing/quality'
import {
  today,
  receiptPdfPath,
  rejectionNotePdfPath,
  useDiscardReceiptMutation,
  usePostDirectReturnMutation,
  usePostReceiptMutation,
  usePostReturnMutation,
  usePurchaseOrderQuery,
  useReceiptQuery,
  useReceiptsQuery,
  useReturnsQuery,
  type GoodsReceipt,
  type PurchaseLine,
  type PurchaseOrder,
  type ReceiptWarning,
} from '@/features/purchasing/api'
import { receiptPutAwayPath } from '@/features/inventory/locations-api'
import { DEFAULT_PRICE_TOLERANCE, formatVariance, netUnitCost, overToleranceLines, previewBillDiscount, type VarianceLine } from '@/features/purchasing/receipt-pricing'
import { useApprovalSettingsQuery } from '@/features/procurement/api'
import { lineSubtotal } from '@/features/landed-cost/allocation'
import { ApiError } from '@/lib/api/client'
import { ChargesEditor } from '@/features/landed-cost/components/charges-editor'
import { ReceiptLandedPreview } from '@/features/landed-cost/components/receipt-landed-preview'
import { ReceiptCharges } from '@/features/landed-cost/components/receipt-charges'
import { chargesSchema, hasLandedCosts, toChargeInput } from '@/features/landed-cost/charges'
import { handleFormError } from '@/lib/forms'
import { addDecimal, compareDecimal, formatMoney, isZeroDecimal, subtractDecimal, trimDecimal } from '@/lib/money'
import { useIdempotencyKey } from '@/features/returns/api'
import { formatDateTime } from '@/features/web-orders/orders'

export function ReceiptsPage() {
  const can = useCan()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  // SC5: receipts waiting for the quality check, or all.
  const [status, setStatus] = useState<'' | 'awaiting_inspection'>('')
  const { data, error, isPending, refetch } = useReceiptsQuery({ page, search: search || undefined, status: status || undefined })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Purchasing"
        description="Goods received from suppliers (their invoices)."
        actions={
          <>
            <ExportMenu list="goodsReceipts" query={{ search: search || undefined, status: status || undefined }} disabled={!data?.items.length} />
            {can('purchases.receive') && <Button asChild><Link to="/purchasing/receipts/new"><PlusIcon data-icon="inline-start" /> Receive goods</Link></Button>}
          </>
        }
      />
      <SectionTabs tabs={PURCHASING_TABS} label="Purchasing sections" />
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={status || 'all'} onValueChange={(v) => { setStatus(v === 'awaiting_inspection' ? v : ''); setPage(1) }}>
          <TabsList aria-label="Which receipts">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="awaiting_inspection">Awaiting inspection</TabsTrigger>
          </TabsList>
        </Tabs>
        <Input aria-label="Search receipts" placeholder="Receipt or supplier invoice number" className="max-w-sm" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
      </div>
      {isPending ? (
        <LoadingState rows={5} label="Loading receipts" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title={status ? 'Nothing awaiting inspection' : 'No goods received yet'} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead className="hidden md:table-cell">Invoice</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="hidden sm:table-cell">Due</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link to={`/purchasing/receipts/${r.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{r.number}</Link>
                      {r.status === 'awaiting_inspection' && <Badge variant="warning" className="ml-2">Awaiting inspection</Badge>}
                    </TableCell>
                    <TableCell className="text-sm">{r.supplier?.name}</TableCell>
                    <TableCell className="hidden font-mono text-sm md:table-cell">{r.supplier_invoice_number ?? '—'}</TableCell>
                    <TableCell className="text-sm">{r.invoice_date}</TableCell>
                    <TableCell className="hidden text-sm sm:table-cell">{r.due_date ?? '—'}</TableCell>
                    <TableCell className="text-right font-mono">{formatMoney(r.total, r.currency)}</TableCell>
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

const LINE_OPTIONS = { cost: 'required', tax: true, batch: 'in', discount: true, serials: 'in', quality: true } as const
const schema = z.object({
  supplier_id: z.string().min(1, 'Choose a supplier.'),
  store_id: z.string().min(1, 'Choose the receiving store.'),
  supplier_invoice_number: z.string().max(64),
  invoice_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Required.'),
  due_date: z.string(),
  notes: z.string().max(2000),
  lines: linesSchema(LINE_OPTIONS),
  charges: chargesSchema,
  // SC4b: whole-bill discount (an amount or a % of the lines' net total).
  bill_discount: z.object({ type: z.enum(['amount', 'percent']), value: z.string().trim().regex(/^(\d{1,15}(\.\d{1,2})?)?$/, 'A number with up to 2 decimals.') }),
}).superRefine((v, ctx) => {
  // SC5: only the accepted quantity (delivered − rejected) is billed.
  const accepted = v.lines.map(withAcceptedQuantity)
  const problem = previewBillDiscount(v.bill_discount, accepted.map((l) => lineSubtotal(l.quantity, l.unit_cost ?? '', l.discount_percent ?? ''))).problem
  if (problem) ctx.addIssue({ code: 'custom', path: ['bill_discount', 'value'], message: problem })
  v.lines.forEach((l, i) => {
    const found = rejectionErrors({ quantity: l.quantity, rejected: l.rejected_quantity ?? '', reason: l.rejection_reason ?? '', note: l.rejection_note ?? '', allowDecimal: l.variant?.allow_decimal ?? true, unit: l.variant?.unit_code })
    for (const [field, message] of Object.entries(found)) ctx.addIssue({ code: 'custom', path: ['lines', i, field], message })
  })
})
type Values = z.infer<typeof schema>

/** SC4b: lines priced above the order, as the confirm dialog / refusal lists them. */
function VarianceList({ lines }: { lines: VarianceLine[] }) {
  return (
    <ul aria-label="Prices above the order" className="flex flex-col gap-1 text-sm">
      {lines.map((l) => (
        <li key={l.line}>
          <span className="font-medium">{l.product}</span>: ordered {formatMoney(l.ordered, undefined, 4)}, received {formatMoney(l.received, undefined, 4)}{' '}
          <span className="font-mono text-destructive">({formatVariance(l.variance_percent)})</span>
        </li>
      ))}
    </ul>
  )
}

/** A PRICE_VARIANCE refusal's `details.lines` (line = index in the request's lines, or the order line id) as list rows. */
function refusedVariance(error: unknown, lines: Values['lines']): VarianceLine[] | null {
  if (!(error instanceof ApiError) || error.code !== 'PRICE_VARIANCE') return null
  const rows = Array.isArray(error.details.lines) ? (error.details.lines as Record<string, unknown>[]) : []
  return rows.map((row, i) => {
    const index = typeof row.line === 'number' ? row.line : lines.findIndex((l) => l.source_line_id === row.line)
    return {
      line: index >= 0 ? index : i,
      product: lines[index]?.variant?.label ?? (typeof row.product === 'string' ? row.product : `Line ${(index >= 0 ? index : i) + 1}`),
      ordered: String(row.ordered ?? ''),
      received: String(row.received ?? ''),
      variance_percent: String(row.variance_percent ?? ''),
    }
  })
}

/** SC4b: a warning of the POST response (e.g. above the supplier's catalog price) as text. */
const warningText = (w: ReceiptWarning): string => (typeof w === 'string' ? w : typeof w.message === 'string' ? w.message : 'Check the prices of this receipt.')

function linesFromOrder(order: PurchaseOrder): LineValue[] {
  return (order.lines ?? [])
    .map((l) => ({ line: l, open: subtractDecimal(l.quantity, l.received_quantity ?? '0') }))
    .filter(({ open }) => compareDecimal(open, '0') > 0)
    .map(({ line, open }) => ({
      ...emptyLine(),
      variant: line.variant && {
        id: line.variant.id,
        label: variantLabel(line.variant),
        sku: line.variant.sku,
        unit_code: line.variant.unit_code,
        allow_decimal: line.variant.allow_decimal,
        track_stock: true,
        track_batches: line.variant.track_batches,
        track_serials: line.variant.track_serials ?? false,
        tax_rate: line.tax_rate,
      },
      quantity: trimDecimal(open),
      max_quantity: trimDecimal(open),
      unit_cost: trimDecimal(line.unit_cost),
      tax_rate: trimDecimal(line.tax_rate),
      discount_percent: trimDecimal(line.discount_percent ?? ''),
      // Free units come with the first delivery of the line; a later one starts at none.
      bonus_quantity: isZeroDecimal(line.received_quantity) ? trimDecimal(line.bonus_quantity ?? '') : '',
      source_line_id: line.id,
      // SC8: received in the order's pack (pieces when the open quantity is not whole packs).
      ...packValues(line, open),
    }))
}

export function NewReceiptPage() {
  const navigate = useNavigate()
  const me = useAuth()
  const can = useCan()
  const [params] = useSearchParams()
  const orderId = params.get('order') ?? undefined
  const order = usePurchaseOrderQuery(orderId)
  // SC4b: the price tolerance against the order (the server's default while unavailable).
  const settings = useApprovalSettingsQuery()
  const tolerance = settings.data?.price_tolerance_percent ?? DEFAULT_PRICE_TOLERANCE
  // SC5: with inspection on, the receipt waits for the quality check (rejections are entered there).
  const inspection = settings.data?.inspection_required === true
  const ordered = useMemo(
    () => Object.fromEntries((order.data?.lines ?? []).flatMap((l) => {
      const net = netUnitCost(l.unit_cost, l.discount_percent)
      return net === null ? [] : [[l.id, net]]
    })) as Record<string, string>,
    [order.data],
  )
  // Over-tolerance lines: confirmed by an approver, or refused for others (until the prices change).
  const [variance, setVariance] = useState<{ lines: VarianceLine[]; values?: Values } | null>(null)
  const mayApproveVariance = can('purchases.approve')
  const post = usePostReceiptMutation()
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { supplier_id: '', store_id: '', supplier_invoice_number: '', invoice_date: today(), due_date: '', notes: '', lines: [emptyLine()], charges: [], bill_discount: { type: 'amount', value: '' } },
  })
  const { errors } = form.formState
  const billDiscount = useWatch({ control: form.control, name: 'bill_discount' })

  // Receiving against an order: supplier, store and open lines come from the order.
  useEffect(() => {
    if (order.data) {
      form.reset({ ...form.getValues(), supplier_id: order.data.supplier?.id ?? '', store_id: order.data.store?.id ?? '', lines: linesFromOrder(order.data) })
    }
  }, [order.data, form])

  if (orderId && order.isPending) return <LoadingState rows={6} label="Loading order" />
  if (orderId && order.error) return <ErrorState error={order.error} onRetry={() => order.refetch()} />

  const send = (values: Values, approveVariance: boolean) =>
    post.mutate(
      {
        supplier_id: values.supplier_id,
        store_id: values.store_id,
        purchase_order_id: orderId ?? null,
        supplier_invoice_number: values.supplier_invoice_number.trim() || null,
        invoice_date: values.invoice_date,
        due_date: values.due_date || null,
        notes: values.notes.trim() || null,
        lines: values.lines.map((l) => toPurchaseApiLine(l, { ...LINE_OPTIONS, quality: !inspection, sourceField: 'purchase_order_line_id' })),
        ...(values.charges.length > 0 ? { charges: values.charges.map(toChargeInput) } : {}),
        ...(values.bill_discount.value.trim() ? { bill_discount: { type: values.bill_discount.type, value: values.bill_discount.value.trim() } } : {}),
        ...(approveVariance ? { approve_variance: true } : {}),
      },
      {
        onSuccess: (r) => {
          setVariance(null)
          toast.success(r.status === 'awaiting_inspection' ? `${r.number} saved — awaiting inspection.` : `${r.number} posted — stock updated.`)
          // Direct-receipt warnings (e.g. above the catalog price) show on the receipt, never block.
          navigate(`/purchasing/receipts/${r.id}`, { replace: true, state: r.warnings?.length ? { warnings: r.warnings.map(warningText) } : undefined })
        },
        onError: (error) => {
          const refused = refusedVariance(error, values.lines)
          if (refused) {
            setVariance({ lines: refused, values: mayApproveVariance && !approveVariance ? values : undefined })
            return
          }
          setVariance(null)
          handleLinesError(error, form.setError, ['supplier_id', 'store_id', 'supplier_invoice_number', 'invoice_date', 'due_date', 'notes', 'lines', 'charges', 'bill_discount'], values.lines)
        },
      },
    )

  const onSubmit = form.handleSubmit((values) => {
    const over = orderId ? overToleranceLines(values.lines.map((l) => ({ ...l, unit_cost: l.unit_cost ?? '' })), ordered, tolerance) : []
    if (over.length > 0) {
      // An approver confirms the prices first; others are told a manager must approve them.
      setVariance({ lines: over, values: mayApproveVariance ? values : undefined })
      return
    }
    setVariance(null)
    send(values, false)
  })

  return (
    <form onSubmit={onSubmit} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Back to receipts"><Link to="/purchasing/receipts"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{order.data ? `Receive ${order.data.number}` : 'Receive goods'}</h1>
      </div>
      <Card>
        <CardHeader><CardTitle>Supplier invoice</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label="Supplier" error={errors.supplier_id?.message}>
            <Controller control={form.control} name="supplier_id" render={({ field }) => <SupplierSelect value={field.value || null} onChange={field.onChange} disabled={!!orderId} invalid={!!errors.supplier_id} />} />
          </FormField>
          <FormField label="Receiving store" error={errors.store_id?.message}>
            <Controller control={form.control} name="store_id" render={({ field }) => <StoreSelect value={field.value || null} onChange={field.onChange} invalid={!!errors.store_id} />} />
          </FormField>
          <FormField label="Supplier invoice no." error={errors.supplier_invoice_number?.message}><Input {...form.register('supplier_invoice_number')} /></FormField>
          <FormField label="Invoice date" error={errors.invoice_date?.message}><Input type="date" {...form.register('invoice_date')} /></FormField>
          <FormField label="Due date" error={errors.due_date?.message} hint="Empty = invoice date + the supplier's payment terms."><Input type="date" {...form.register('due_date')} /></FormField>
          <FormField label="Notes" error={errors.notes?.message}><Textarea rows={1} {...form.register('notes')} /></FormField>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Goods received</CardTitle></CardHeader>
        {/* relative: keeps the lines table's absolutely positioned sr-only text inside the card, so phones don't widen the page. */}
        <CardContent className="relative">
          {inspection && (
            <p role="note" className="mb-3 rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">Goes to inspection — stock is added after the check.</p>
          )}
          <LinesEditor
            control={form.control}
            register={form.register}
            setValue={form.setValue}
            errors={errors}
            config={{ ...LINE_OPTIONS, quality: !inspection, rejectionReasons: REJECTION_REASONS, fixedProducts: !!orderId, currency: me.organization?.base_currency }}
          />
          <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,14rem)_minmax(0,10rem)]">
            <FormField label="Bill discount" error={errors.bill_discount?.value?.message ?? errors.bill_discount?.message} hint="On the whole invoice, spread over the lines before VAT.">
              <Input inputMode="decimal" placeholder="0" {...form.register('bill_discount.value')} />
            </FormField>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bill-discount-type">Bill discount as</Label>
              <Controller
                control={form.control}
                name="bill_discount.type"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="bill-discount-type" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="amount">Amount{me.organization?.base_currency ? ` (${me.organization.base_currency})` : ''}</SelectItem>
                      <SelectItem value="percent">Percent (%)</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>
          <LinesTotalsPreview
            control={form.control}
            currency={me.organization?.base_currency}
            effectiveCost
            billDiscount={billDiscount}
            priceCheck={orderId ? { ordered, tolerance } : undefined}
            accepted={!inspection}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Charges</CardTitle>
          <CardDescription>Freight, duty, insurance or handling on this delivery. They are spread over the lines and added to the stock cost.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ChargesEditor control={form.control} register={form.register} errors={errors} billedBy optional />
          <ReceiptLandedPreview control={form.control} currency={me.organization?.base_currency} billDiscount={billDiscount} accepted={!inspection} />
        </CardContent>
      </Card>
      {variance && !variance.values && (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <p className="font-medium">A manager must approve prices above the order (more than {trimDecimal(tolerance)} % over).</p>
          <VarianceList lines={variance.lines} />
          <p className="text-muted-foreground">Correct the prices, or ask a purchase approver to post this receipt.</p>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => navigate(-1)}>Cancel</Button>
        <Button type="submit" disabled={post.isPending}>
          {post.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {inspection ? 'Save for inspection' : 'Post receipt'}
        </Button>
      </div>
      <Dialog open={!!variance?.values} onOpenChange={(open) => !open && setVariance(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve prices above the order?</DialogTitle>
            <DialogDescription>These lines are more than {trimDecimal(tolerance)} % above the ordered price. Posting records your approval.</DialogDescription>
          </DialogHeader>
          {variance && <VarianceList lines={variance.lines} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setVariance(null)}>Cancel</Button>
            <Button type="button" disabled={post.isPending} onClick={() => variance?.values && send(variance.values, true)}>
              {post.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              Approve and post
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  )
}

const returnSchema = z.object({
  reason: z.string().trim().min(1, 'Give a reason.').max(255),
  quantities: z.record(z.string(), z.string().regex(/^(\d{1,15}(\.\d{1,3})?)?$/, 'A quantity with up to 3 decimals.')),
})

const tracksSerials = (line: PurchaseLine) => !!line.variant?.track_serials || (line.serials?.length ?? 0) > 0

function ReturnDialog({ receipt, open, onOpenChange }: { receipt: GoodsReceipt; open: boolean; onOpenChange: (open: boolean) => void }) {
  const post = usePostReturnMutation(receipt.id)
  const form = useForm<z.infer<typeof returnSchema>>({ resolver: zodResolver(returnSchema), defaultValues: { reason: '', quantities: {} } })
  const { errors } = form.formState
  const quantities = useWatch({ control: form.control, name: 'quantities' })
  // ST2d: serial-tracked lines name the serials that go back (one of those received on this receipt).
  const [serials, setSerials] = useState<Record<string, string[]>>({})
  // ST2a: free units came into stock too, so they can go back.
  const returnable = (receipt.lines ?? [])
    .map((l) => ({ line: l, max: subtractDecimal(addDecimal(l.quantity, l.bonus_quantity ?? '0'), l.returned_quantity ?? '0') }))
    .filter((r) => compareDecimal(r.max, '0') > 0)

  const onSubmit = form.handleSubmit((values) => {
    const lines = Object.entries(values.quantities)
      .filter(([, q]) => q.trim() !== '' && compareDecimal(q.trim(), '0') > 0)
      .map(([goods_receipt_line_id, quantity]) => {
        const line = returnable.find((r) => r.line.id === goods_receipt_line_id)?.line
        return { goods_receipt_line_id, quantity: quantity.trim(), ...(line && tracksSerials(line) ? { serials: serials[line.id] ?? [] } : {}) }
      })
    const tooMuch = lines.find((l) => compareDecimal(l.quantity, returnable.find((r) => r.line.id === l.goods_receipt_line_id)?.max ?? '0') > 0)
    const wrongSerials = lines.find((l) => l.serials && String(l.serials.length) !== trimDecimal(l.quantity))
    if (lines.length === 0 || tooMuch || wrongSerials) {
      form.setError('root', {
        message: lines.length === 0 ? 'Enter at least one quantity to return.' : tooMuch ? 'A quantity exceeds what can still be returned.' : 'Enter one serial number per unit returned.',
      })
      return
    }
    post.mutate({ reason: values.reason, notes: null, lines }, {
      onSuccess: (r) => {
        toast.success(`${r.number} posted — stock reduced.`)
        form.reset()
        setSerials({})
        onOpenChange(false)
      },
      onError: (error) => {
        const refused = serialErrors(error, lines)
        if (refused.length > 0) form.setError('root', { message: refused.map((r) => r.message).join(' · ') })
        else handleFormError(error, form.setError, ['reason'])
      },
    })
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Return goods from {receipt.number}</DialogTitle>
          <DialogDescription>Stock leaves {receipt.store?.name} at the original cost; the amount owed to {receipt.supplier?.name} is reduced.</DialogDescription>
        </DialogHeader>
        <form id="return-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
          {errors.root?.message && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
          {returnable.map(({ line, max }) => (
            <div key={line.id} className="grid grid-cols-[1fr_8rem] items-center gap-3">
              <div className="text-sm">
                <div className="font-medium">{variantLabel(line.variant)}</div>
                <div className="text-xs text-muted-foreground">Returnable: {trimDecimal(max)} {line.variant?.unit_code}</div>
              </div>
              <Input aria-label={`Return quantity of ${variantLabel(line.variant)}`} inputMode="decimal" placeholder="0" {...form.register(`quantities.${line.id}`)} />
              {tracksSerials(line) && (
                <div className="col-span-2 justify-self-end">
                  <SerialsDialog
                    label={variantLabel(line.variant)}
                    buttonLabel={`Returned serials of ${variantLabel(line.variant)}`}
                    quantity={trimDecimal(quantities?.[line.id]?.trim() || '0')}
                    serials={serials[line.id] ?? []}
                    onChange={(list) => setSerials((current) => ({ ...current, [line.id]: list }))}
                    available={line.serials}
                    pickFrom={line.variant ? { storeId: receipt.store?.id, variantId: line.variant.id } : undefined}
                  />
                </div>
              )}
            </div>
          ))}
          <FormField label="Reason" error={errors.reason?.message}><Input placeholder="e.g. damaged, wrong item" {...form.register('reason')} /></FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="return-form" disabled={post.isPending || returnable.length === 0}>
            {post.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            Post return
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ReceiptPage() {
  const { receiptId } = useParams()
  const can = useCan()
  const me = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [returning, setReturning] = useState(false)
  const [inspecting, setInspecting] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const discard = useDiscardReceiptMutation(receiptId ?? '')
  const { data, error, isPending, refetch } = useReceiptQuery(receiptId)
  // SC4b: warnings of the post that brought us here (e.g. above the supplier's catalog price).
  const warnings = (location.state as { warnings?: string[] } | null)?.warnings ?? []

  if (isPending) return <LoadingState rows={6} label="Loading receipt" />
  // Only without data: a failed background refetch keeps the open form (and what was typed).
  if (!data) return <ErrorState error={error} onRetry={() => refetch()} />
  const landed = hasLandedCosts(data)
  const billDiscounted = !isZeroDecimal(data.bill_discount_total)
  const discounted = billDiscounted || (data.lines ?? []).some((l) => !isZeroDecimal(l.discount_percent) || !isZeroDecimal(l.bonus_quantity))
  const priceChecked = (data.lines ?? []).some((l) => l.ordered_unit_cost)
  // SC5: awaiting = nothing posted yet (no stock, nothing owed); rejected lines get a rejection note.
  const awaiting = data.status === 'awaiting_inspection'
  const rejected = !awaiting && (data.lines ?? []).some(hasRejection)

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label="Back to receipts"><Link to="/purchasing/receipts"><ArrowLeftIcon /></Link></Button>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{data.number}</h1>
          {awaiting && <Badge variant="warning">Awaiting inspection</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          <PdfButton path={receiptPdfPath(data.id)} filename={`${data.number}.pdf`} />
          {rejected && <PdfButton path={rejectionNotePdfPath(data.id)} filename={`${data.number}-rejection-note.pdf`} label="Print rejection note" />}
          {!awaiting && <PdfButton path={receiptPutAwayPath(data.id)} filename={`${data.number}-put-away.pdf`} label="Put-away list" />}
          {awaiting ? (
            <>
              {can('purchases.receive') && <Button variant="outline" onClick={() => setDiscarding(true)}><Trash2Icon data-icon="inline-start" /> Discard</Button>}
              {can('purchases.inspect') && <Button onClick={() => setInspecting(true)}><ClipboardCheckIcon data-icon="inline-start" /> Inspect</Button>}
            </>
          ) : (
            <>
              {can('products.view') && <Button asChild variant="outline"><Link to={`/products/labels?goods_receipt_id=${data.id}`}><TagIcon data-icon="inline-start" /> Print labels</Link></Button>}
              {can('purchases.return') && <Button variant="outline" onClick={() => setReturning(true)}><Undo2Icon data-icon="inline-start" /> Return goods</Button>}
            </>
          )}
        </div>
      </div>
      {awaiting && (
        <p role="note" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          Waiting for the quality check. Nothing is in stock or owed to the supplier until it is inspected and posted.
        </p>
      )}
      <Card>
        <CardContent className="grid gap-2 pt-6 text-sm sm:grid-cols-4">
          <div><span className="text-muted-foreground">Supplier</span><div className="font-medium">{data.supplier?.name}</div></div>
          <div><span className="text-muted-foreground">Invoice</span><div className="font-medium">{data.supplier_invoice_number ?? '—'} · {data.invoice_date}</div></div>
          <div><span className="text-muted-foreground">Due</span><div className="font-medium">{data.due_date ?? '—'}</div></div>
          <div><span className="text-muted-foreground">Store</span><div className="font-medium">{data.store?.name}</div></div>
        </CardContent>
      </Card>
      {warnings.length > 0 && (
        <div role="status" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
          <p className="font-medium">Posted, with notes to check:</p>
          <ul className="list-disc pl-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}
      {data.variance_approved_at && (
        <p role="note" className="text-sm text-muted-foreground">
          Price variance approved by <span className="text-foreground">{data.variance_approved_by?.name ?? '—'}</span> on {formatDateTime(data.variance_approved_at, me.organization?.timezone)}
        </p>
      )}
      {!awaiting && <ReceiptPaymentStatus receipt={data} />}
      <DocumentLinesTable
        lines={data.lines ?? []}
        currency={data.currency}
        subtotal={data.subtotal}
        taxTotal={data.tax_total}
        total={data.total}
        discounts={discounted}
        billDiscount={billDiscounted ? {
          label: `Bill discount${data.bill_discount_type === 'percent' && data.bill_discount_value ? ` (${trimDecimal(data.bill_discount_value)} %)` : ''}`,
          amount: data.bill_discount_total ?? '0',
        } : null}
        extra={[
          ...(priceChecked
            ? [
                { header: 'Ordered price', cell: (l: PurchaseLine) => (l.ordered_unit_cost ? formatMoney(l.ordered_unit_cost, undefined, 4) : '—') },
                { header: 'Variance', cell: (l: PurchaseLine) => (l.price_variance_percent ? formatVariance(l.price_variance_percent) : '—') },
              ]
            : []),
          ...(billDiscounted ? [{ header: 'Bill discount', cell: (l: PurchaseLine) => formatMoney(l.bill_discount_amount ?? '0') }] : []),
          ...(rejected
            ? [{
                header: 'Rejected',
                cell: (l: PurchaseLine) => (hasRejection(l) ? `${trimDecimal(l.rejected_quantity ?? '0')} · ${rejectionReasonLabel(l.rejection_reason)}${l.rejection_note ? ` (${l.rejection_note})` : ''}` : '—'),
              }]
            : []),
          { header: 'Returned', cell: (l) => trimDecimal(l.returned_quantity ?? '0') },
          ...((data.lines ?? []).some((l) => l.serials?.length) ? [{ header: 'Serials', cell: (l: PurchaseLine) => l.serials?.join(', ') || '—' }] : []),
          ...(discounted
            ? [{ header: EFFECTIVE_COST_LABEL, cell: (l: PurchaseLine) => (l.effective_unit_cost ? formatMoney(l.effective_unit_cost, undefined, 4) : '—') }]
            : []),
          ...(landed
            ? [
                { header: 'Charges', cell: (l: PurchaseLine) => formatMoney(l.landed_cost ?? '0') },
                { header: 'Landed unit cost', cell: (l: PurchaseLine) => (l.landed_unit_cost ? formatMoney(l.landed_unit_cost, undefined, 4) : '—') },
              ]
            : []),
          ...((data.landed_cost_vouchers ?? []).length > 0 ? [{ header: 'Later vouchers', cell: (l: PurchaseLine) => formatMoney(l.voucher_landed_cost ?? '0') }] : []),
        ]}
      />
      <ReceiptCharges receipt={data} />
      <ReturnDialog receipt={data} open={returning} onOpenChange={setReturning} />
      {awaiting && <InspectDialog key={inspecting ? 'inspect-open' : 'inspect-closed'} receipt={data} open={inspecting} onOpenChange={setInspecting} />}
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title={`Discard ${data.number}?`}
        description="The delivery is removed without adding stock or a bill. This cannot be undone."
        confirmLabel="Discard receipt"
        pending={discard.isPending}
        onConfirm={() =>
          discard.mutate(undefined, {
            onSuccess: () => {
              toast.success(`${data.number} discarded.`)
              navigate('/purchasing/receipts', { replace: true })
            },
            onError: (e) => toast.error(e.message),
            onSettled: () => setDiscarding(false),
          })
        }
      />
    </div>
  )
}

export function ReturnsPage() {
  const can = useCan()
  const [page, setPage] = useState(1)
  const { data, error, isPending, refetch } = useReturnsQuery({ page })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Purchasing"
        description="Goods returned to suppliers. Start a return from the receipt, or without one."
        actions={
          <>
            <ExportMenu list="purchaseReturns" disabled={!data?.items.length} />
            {can('purchases.return') && <Button asChild><Link to="/purchasing/returns/new"><PlusIcon data-icon="inline-start" /> New return (without receipt)</Link></Button>}
          </>
        }
      />
      <SectionTabs tabs={PURCHASING_TABS} label="Purchasing sections" />
      {isPending ? (
        <LoadingState rows={4} label="Loading returns" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No purchase returns" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead className="hidden md:table-cell">Receipt</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell><Link to={`/purchasing/returns/${r.id}`} className="font-mono text-sm underline-offset-4 hover:underline">{r.number}</Link></TableCell>
                    <TableCell className="text-sm">{r.supplier?.name}</TableCell>
                    <TableCell className="text-sm">{r.reason}</TableCell>
                    <TableCell className="hidden md:table-cell">
                      {r.goods_receipt_id
                        ? <Link to={`/purchasing/receipts/${r.goods_receipt_id}`} className="text-sm underline-offset-4 hover:underline">View receipt</Link>
                        : <span className="text-sm text-muted-foreground">Without receipt</span>}
                    </TableCell>
                    <TableCell className="text-right font-mono">{formatMoney(r.total, r.currency)}</TableCell>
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

const DIRECT_LINE_OPTIONS = { cost: 'optional', batch: 'out', serials: 'out' } as const
const directSchema = z.object({
  supplier_id: z.string().min(1, 'Choose a supplier.'),
  store_id: z.string().min(1, 'Choose the store the goods leave.'),
  reason: z.string().trim().min(1, 'Give a reason.').max(255),
  notes: z.string().max(2000),
  lines: linesSchema(DIRECT_LINE_OPTIONS),
})
type DirectValues = z.infer<typeof directSchema>

/** ST2a: goods back to a supplier without the goods receipt (e.g. stock from before the system). */
export function NewReturnPage() {
  const navigate = useNavigate()
  const me = useAuth()
  const post = usePostDirectReturnMutation()
  const key = useIdempotencyKey()
  // SC6: "Return to supplier" from the near-expiry list arrives with the supplier, store, batch and quantity.
  const prefill = prefillOf(useLocation().state)
  const form = useForm<DirectValues>({
    resolver: zodResolver(directSchema),
    defaultValues: prefill
      ? { supplier_id: prefill.supplier_id ?? '', store_id: prefill.store_id, reason: 'Near expiry', notes: '', lines: [prefillLine(prefill, trimDecimal(prefill.quantity))] }
      : { supplier_id: '', store_id: '', reason: '', notes: '', lines: [emptyLine()] },
  })
  const { errors } = form.formState
  const storeId = useWatch({ control: form.control, name: 'store_id' })

  const onSubmit = form.handleSubmit((values) => {
    const input = {
      supplier_id: values.supplier_id,
      store_id: values.store_id,
      reason: values.reason.trim(),
      notes: values.notes.trim() || null,
      lines: values.lines.map((l) => {
        const { unit_cost, ...line } = toApiLine(l, DIRECT_LINE_OPTIONS)
        // An empty cost is left out: the server credits the current average cost.
        return unit_cost ? { ...line, unit_cost } : line
      }),
    }
    post.mutate({ input, idempotencyKey: key.keyFor(input) }, {
      onSuccess: (r) => {
        key.settle()
        toast.success(`${r.number} posted — stock reduced.`)
        navigate('/purchasing/returns', { replace: true })
      },
      onError: (error) => {
        key.settle(error)
        handleLinesError(error, form.setError, ['supplier_id', 'store_id', 'reason', 'notes', 'lines'], values.lines)
      },
    })
  })

  return (
    <form onSubmit={onSubmit} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label="Back to returns"><Link to="/purchasing/returns"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">New return (without receipt)</h1>
      </div>
      <Card>
        <CardHeader><CardTitle>Return</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label="Supplier" error={errors.supplier_id?.message}>
            <Controller control={form.control} name="supplier_id" render={({ field }) => <SupplierSelect value={field.value || null} onChange={field.onChange} invalid={!!errors.supplier_id} />} />
          </FormField>
          <FormField label="From store" error={errors.store_id?.message}>
            <Controller control={form.control} name="store_id" render={({ field }) => <StoreSelect value={field.value || null} onChange={field.onChange} aria-label="From store" invalid={!!errors.store_id} />} />
          </FormField>
          <FormField label="Reason" error={errors.reason?.message}><Input placeholder="e.g. damaged, wrong item" {...form.register('reason')} /></FormField>
          <FormField label="Notes" error={errors.notes?.message}><Textarea rows={1} {...form.register('notes')} /></FormField>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Goods returned</CardTitle>
          <CardDescription>Stock leaves at its current average cost. The cost is the credit the supplier gives; leave it empty to use the average cost.</CardDescription>
        </CardHeader>
        {/* relative: keeps the lines table's absolutely positioned sr-only text inside the card, so phones don't widen the page. */}
        <CardContent className="relative">
          <LinesEditor
            control={form.control}
            register={form.register}
            setValue={form.setValue}
            errors={errors}
            config={{ ...DIRECT_LINE_OPTIONS, storeId: storeId || null, stockedOnly: true, costPlaceholder: 'Avg. cost', currency: me.organization?.base_currency }}
          />
          <LinesTotalsPreview control={form.control} currency={me.organization?.base_currency} unpricedNote="Lines without a cost are credited at the current average cost; the server adds them to the total." />
        </CardContent>
      </Card>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => navigate('/purchasing/returns')}>Cancel</Button>
        <Button type="submit" disabled={post.isPending}>
          {post.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          Post return
        </Button>
      </div>
    </form>
  )
}
